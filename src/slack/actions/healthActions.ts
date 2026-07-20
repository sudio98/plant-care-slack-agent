import type { App, BlockAction, ButtonAction } from '@slack/bolt';
import { ActionIds } from '@/slack/actionIds';
import {
  openOrReuseHealthCase,
  runHealthAssessment,
  buildHealthAssessmentContext,
  recordFollowUpOutcome,
} from '@/services/healthCaseService';
import { buildHealthAssessmentBlocks } from '@/slack/blockKit/healthMessages';
import { resolvePhotoBlockElement } from '@/services/photoStorageService';
import { requireAdmin, UnauthorizedError } from '@/services/authorizationService';
import { buildAdminModalView } from '@/slack/modals/adminModal';
import { recordAuditLog } from '@/services/auditLogService';
import { getPlantIdFromAction, replyInThread } from '@/slack/actions/shared';
import { prisma } from '@/db/client';

export function registerHealthActions(app: App): void {
  app.action<BlockAction<ButtonAction>>(ActionIds.somethingWrong, async ({ ack, body, client, action }) => {
    await ack();
    const plantId = getPlantIdFromAction(action);
    const plant = await prisma.plant.findUnique({ where: { id: plantId } });
    if (!plant) return;

    const { healthCase } = await openOrReuseHealthCase({
      plantId,
      openedBySlackId: body.user.id,
      entryPoint: 'button',
      slackChannelId: body.channel?.id,
      slackThreadTs: body.message?.ts,
    });
    const context = await buildHealthAssessmentContext(plantId);
    const { result, usedFallback } = await runHealthAssessment({
      healthCaseId: healthCase.id,
      context,
      actorSlackId: body.user.id,
    });
    const photo = await resolvePhotoBlockElement(plantId, plant.displayName);

    await replyInThread(
      client,
      body,
      buildHealthAssessmentBlocks({ plantId, displayName: plant.displayName, assessment: result, usedFallback, photo }),
      `Health check started for ${plant.displayName}`,
    );
  });

  app.action<BlockAction<ButtonAction>>(ActionIds.scheduleFollowUp, async ({ ack, body, client, action }) => {
    await ack();
    const plantId = getPlantIdFromAction(action);
    const plant = await prisma.plant.findUnique({ where: { id: plantId } });
    const openCase = await prisma.healthCase.findFirst({
      where: { plantId, status: { notIn: ['RESOLVED'] } },
      orderBy: { createdAt: 'desc' },
    });
    if (!plant || !openCase) return;

    const followUpDate = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);
    await prisma.healthCase.update({ where: { id: openCase.id }, data: { followUpDate } });
    await prisma.plant.update({ where: { id: plantId }, data: { followUpDate } });
    await recordAuditLog({
      plantId,
      actor: body.user.id,
      action: 'health_followup_scheduled',
      source: 'slack_action',
      afterValue: { followUpDate },
    });

    await replyInThread(
      client,
      body,
      [{ type: 'section', text: { type: 'mrkdwn', text: `📅 Follow-up scheduled for *${plant.displayName}* on ${followUpDate.toDateString()}.` } }],
      `Follow-up scheduled for ${plant.displayName}`,
    );
  });

  const followUpOutcomes = [
    { actionId: ActionIds.symptomsImproving, outcome: 'improving' as const, replyText: (n: string) => `📈 Great — marking the health case for *${n}* as resolved.` },
    { actionId: ActionIds.symptomsWorsening, outcome: 'worsening' as const, replyText: (n: string) => `📉 Escalating *${n}*'s health case for urgent review.` },
  ];

  for (const { actionId, outcome, replyText } of followUpOutcomes) {
    app.action<BlockAction<ButtonAction>>(actionId, async ({ ack, body, client, action }) => {
      await ack();
      const plantId = getPlantIdFromAction(action);
      const plant = await prisma.plant.findUnique({ where: { id: plantId } });
      const openCase = await prisma.healthCase.findFirst({
        where: { plantId, status: { notIn: ['RESOLVED'] } },
        orderBy: { createdAt: 'desc' },
      });
      if (!plant || !openCase) return;

      await recordFollowUpOutcome(openCase.id, outcome, body.user.id);
      await replyInThread(
        client,
        body,
        [{ type: 'section', text: { type: 'mrkdwn', text: replyText(plant.displayName) } }],
        `Follow-up recorded for ${plant.displayName}`,
      );
    });
  }

  app.action<BlockAction<ButtonAction>>(ActionIds.correctIdentification, async ({ ack, body, client, action }) => {
    await ack();
    const plantId = getPlantIdFromAction(action);

    try {
      await requireAdmin(body.user.id, 'correct_identification_button');
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        await replyInThread(
          client,
          body,
          [{ type: 'section', text: { type: 'mrkdwn', text: 'Only plant admins can correct identification.' } }],
          'Not authorized',
        );
        return;
      }
      throw err;
    }

    const [plant, identification, potProfile] = await Promise.all([
      prisma.plant.findUnique({ where: { id: plantId } }),
      prisma.plantIdentification.findUnique({ where: { plantId } }),
      prisma.potProfile.findUnique({ where: { plantId } }),
    ]);
    if (!plant || !body.trigger_id) return;

    await client.views.open({ trigger_id: body.trigger_id, view: buildAdminModalView(plant, identification, potProfile) });
  });
}
