import type { WebClient } from '@slack/web-api';
import { logger } from '@/logging/logger';
import type { Plant } from '@prisma/client';
import type { PlantStatusResult } from '@/domain/types';
import { reserveNotification, markDelivered, markFailed } from '@/services/notificationDedupService';
import { explainPlantStatus } from '@/llm/explainStatus';
import { resolvePhotoBlockElement } from '@/services/photoStorageService';
import { buildStatusMessageBlocks } from '@/slack/blockKit/statusMessage';
import { buildFollowUpPromptBlocks } from '@/slack/blockKit/healthMessages';

/**
 * Delivers exactly one Slack message for a plant's computed status, guarded by
 * the notification-dedup reservation (DESIGN.md Section 16). If the
 * reservation is denied (another process already sent this exact trigger), no
 * message is sent — this is the enforcement point for "no duplicate
 * notifications for the same unresolved trigger".
 */
export async function sendStatusNotification(
  client: WebClient,
  channelId: string,
  plant: Pick<Plant, 'id' | 'displayName' | 'location'>,
  result: PlantStatusResult,
): Promise<boolean> {
  if (!result.notificationRequired || !result.notificationType || !result.duplicateKey) return false;

  const reservation = await reserveNotification(plant.id, result.notificationType, result.duplicateKey);
  if (!reservation) return false;

  try {
    const explanation = await explainPlantStatus(plant.displayName, result);
    const photo = await resolvePhotoBlockElement(plant.id, plant.displayName);
    const blocks = buildStatusMessageBlocks({
      plantId: plant.id,
      displayName: plant.displayName,
      location: plant.location,
      result,
      explanation,
      photo,
    });

    const message = await client.chat.postMessage({
      channel: channelId,
      blocks,
      text: `${plant.displayName}: ${result.status}`,
    });

    if (!message.ts) throw new Error('Slack did not return a message timestamp');
    await markDelivered(reservation.id, { channelId, messageTs: message.ts });
    return true;
  } catch (err) {
    logger.error({ err: String(err), plantId: plant.id }, 'Failed to deliver status notification');
    await markFailed(reservation.id, String(err));
    return false;
  }
}

/**
 * Delivers a HEALTH_FOLLOW_UP check-in for an open health case whose
 * followUpDate has arrived. Uses the same duplicateKey-based reservation
 * mechanism keyed off the health case ID (stable per case, so re-running the
 * scheduler before the case advances never double-sends).
 */
export async function sendHealthFollowUpNotification(
  client: WebClient,
  channelId: string,
  plant: Pick<Plant, 'id' | 'displayName'>,
  healthCaseId: string,
): Promise<boolean> {
  const duplicateKey = `${plant.id}:HEALTH_FOLLOW_UP:${healthCaseId}`;
  const reservation = await reserveNotification(plant.id, 'HEALTH_FOLLOW_UP', duplicateKey);
  if (!reservation) return false;

  try {
    const message = await client.chat.postMessage({
      channel: channelId,
      blocks: buildFollowUpPromptBlocks(plant.id, plant.displayName),
      text: `Follow-up check-in for ${plant.displayName}`,
    });
    if (!message.ts) throw new Error('Slack did not return a message timestamp');
    await markDelivered(reservation.id, { channelId, messageTs: message.ts });
    return true;
  } catch (err) {
    logger.error({ err: String(err), plantId: plant.id }, 'Failed to deliver health follow-up notification');
    await markFailed(reservation.id, String(err));
    return false;
  }
}
