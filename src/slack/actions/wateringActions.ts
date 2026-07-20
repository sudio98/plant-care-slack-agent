import type { App, BlockAction, ButtonAction } from '@slack/bolt';
import { ActionIds } from '@/slack/actionIds';
import { buildWaterModalView } from '@/slack/modals/waterModal';
import { createSnooze } from '@/services/snoozeService';
import { getPlantIdFromAction, replyInThread } from '@/slack/actions/shared';
import { prisma } from '@/db/client';

export function registerWateringActions(app: App): void {
  app.action<BlockAction<ButtonAction>>(ActionIds.openWaterModal, async ({ ack, body, client, action }) => {
    await ack();
    const plantId = getPlantIdFromAction(action);
    const plant = await prisma.plant.findUnique({ where: { id: plantId } });
    if (!plant || !body.trigger_id) return;

    await client.views.open({
      trigger_id: body.trigger_id,
      view: buildWaterModalView(plant.id, plant.displayName),
    });
  });

  app.action<BlockAction<ButtonAction>>(ActionIds.remindTomorrow, async ({ ack, body, client, action }) => {
    await ack();
    const plantId = getPlantIdFromAction(action);
    const plant = await prisma.plant.findUnique({ where: { id: plantId } });
    if (!plant) return;

    await createSnooze(plantId, 1, body.user.id, 'remind_tomorrow_button');

    await replyInThread(
      client,
      body,
      [{ type: 'section', text: { type: 'mrkdwn', text: `⏰ Okay — I'll check back on *${plant.displayName}* tomorrow.` } }],
      `Reminder postponed for ${plant.displayName}`,
    );
  });
}
