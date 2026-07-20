import type { WebClient } from '@slack/web-api';
import { prisma } from '@/db/client';
import { logger } from '@/logging/logger';
import { getAppSettings } from '@/config/settings';
import { evaluateAllActivePlants } from '@/services/statusService';
import { findDueFollowUps } from '@/services/healthCaseService';
import { isWithinNotificationWindow } from '@/scheduler/timeWindow';
import { sendStatusNotification, sendHealthFollowUpNotification } from '@/scheduler/notificationSender';

/**
 * Runs one evaluation tick: computes status for every active plant and sends
 * at most one notification per plant per open trigger. Silent by design —
 * plants with notificationRequired=false produce no Slack activity at all
 * (spec Section 2: "The agent must be silent by default").
 */
export async function runEvaluationTick(currentDate: Date, client: WebClient): Promise<void> {
  const settings = await getAppSettings();

  if (!settings.slackNotificationChannel) {
    logger.warn('No Slack notification channel configured yet — skipping this evaluation tick');
    return;
  }
  const channelId = settings.slackNotificationChannel;

  const results = await evaluateAllActivePlants(currentDate);
  const plants = await prisma.plant.findMany({ where: { isActive: true } });
  const plantById = new Map(plants.map((p) => [p.id, p]));

  let sentCount = 0;
  for (const [plantId, resultOrError] of results) {
    const plant = plantById.get(plantId);
    if (!plant) continue;

    if (resultOrError instanceof Error) {
      // One plant's evaluation failing must never stop the others (spec Section 19 test 30).
      logger.error({ err: String(resultOrError), plantId }, 'Plant evaluation failed, skipping this plant this tick');
      continue;
    }

    if (!resultOrError.notificationRequired) continue;
    if (!isWithinNotificationWindow(currentDate, settings, resultOrError.notificationType)) continue;

    const sent = await sendStatusNotification(client, channelId, plant, resultOrError);
    if (sent) sentCount++;
  }

  const dueFollowUps = await findDueFollowUps(currentDate);
  for (const healthCase of dueFollowUps) {
    const plant = plantById.get(healthCase.plantId);
    if (!plant) continue;
    if (!isWithinNotificationWindow(currentDate, settings, 'HEALTH_FOLLOW_UP')) continue;

    const sent = await sendHealthFollowUpNotification(client, channelId, plant, healthCase.id);
    if (sent) sentCount++;
  }

  logger.info({ sentCount, plantCount: plants.length }, 'Evaluation tick complete');
}
