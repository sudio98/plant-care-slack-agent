import type { App, BlockAction, ButtonAction } from '@slack/bolt';
import { ActionIds } from '@/slack/actionIds';
import { recordSoilObservation } from '@/services/soilObservationService';
import { explainPlantStatus } from '@/llm/explainStatus';
import { resolvePhotoBlockElement } from '@/services/photoStorageService';
import { buildStatusMessageBlocks } from '@/slack/blockKit/statusMessage';
import { getPlantIdFromAction, replyInThread } from '@/slack/actions/shared';
import { prisma } from '@/db/client';
import type { SoilConditionInput } from '@/schemas/commands';

const ACTION_TO_CONDITION: Record<string, SoilConditionInput> = {
  [ActionIds.soilDry]: 'dry',
  [ActionIds.soilSlightlyDamp]: 'slightly-damp',
  [ActionIds.soilDamp]: 'damp',
  [ActionIds.soilWet]: 'wet',
};

/** Handles the "Soil is dry / slightly damp / damp / wet" buttons — recalculates status and replies with the next action. */
export function registerSoilConditionActions(app: App): void {
  for (const actionId of Object.keys(ACTION_TO_CONDITION)) {
    app.action<BlockAction<ButtonAction>>(actionId, async ({ ack, body, client, action }) => {
      await ack();
      const plantId = getPlantIdFromAction(action);
      const condition = ACTION_TO_CONDITION[action.action_id];
      if (!plantId || !condition) return;

      const plant = await prisma.plant.findUnique({ where: { id: plantId } });
      if (!plant) return;

      const result = await recordSoilObservation({
        plantId,
        condition,
        recordedBySlackId: body.user.id,
        source: 'slack_action',
      });

      if (!result.notificationRequired) {
        await replyInThread(
          client,
          body,
          [{ type: 'section', text: { type: 'mrkdwn', text: `Got it — soil reported as *${condition}* for ${plant.displayName}. ${result.status === 'DO_NOT_WATER' ? "Holding off on watering for now; I'll check back." : 'No further action needed right now.'}` } }],
          `Soil observation recorded for ${plant.displayName}`,
        );
        return;
      }

      const explanation = await explainPlantStatus(plant.displayName, result);
      const photo = await resolvePhotoBlockElement(plantId, plant.displayName);
      const blocks = buildStatusMessageBlocks({
        plantId,
        displayName: plant.displayName,
        location: plant.location,
        result,
        explanation,
        photo,
      });
      await replyInThread(client, body, blocks, `Update for ${plant.displayName}`);
    });
  }
}
