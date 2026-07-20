import type { App, BlockAction, ButtonAction } from '@slack/bolt';
import { ActionIds } from '@/slack/actionIds';
import { evaluatePlantStatus } from '@/services/statusService';
import { resolvePhotoBlockElement } from '@/services/photoStorageService';
import { buildPlantProfileBlocks } from '@/slack/blockKit/plantProfileMessage';
import { getPlantIdFromAction } from '@/slack/actions/shared';
import { prisma } from '@/db/client';

const HISTORY_ITEM_LIMIT = 8;

export function registerViewActions(app: App): void {
  app.action<BlockAction<ButtonAction>>(ActionIds.viewProfile, async ({ ack, body, client, action }) => {
    await ack();
    const plantId = getPlantIdFromAction(action);
    const [plant, identification, potProfile, status, photo] = await Promise.all([
      prisma.plant.findUnique({ where: { id: plantId } }),
      prisma.plantIdentification.findUnique({ where: { plantId } }),
      prisma.potProfile.findUnique({ where: { plantId } }),
      evaluatePlantStatus(plantId, new Date()),
      resolvePhotoBlockElement(plantId, ''),
    ]);
    if (!plant) return;

    await client.chat.postEphemeral({
      channel: body.channel?.id ?? body.user.id,
      user: body.user.id,
      blocks: buildPlantProfileBlocks({ plant, identification, potProfile, status, photo }),
      text: `${plant.displayName} profile`,
    });
  });

  app.action<BlockAction<ButtonAction>>(ActionIds.viewHistory, async ({ ack, body, client, action }) => {
    await ack();
    const plantId = getPlantIdFromAction(action);
    const plant = await prisma.plant.findUnique({ where: { id: plantId } });
    if (!plant) return;

    const [watering, soil] = await Promise.all([
      prisma.wateringEvent.findMany({ where: { plantId }, orderBy: { wateredAt: 'desc' }, take: HISTORY_ITEM_LIMIT }),
      prisma.soilObservation.findMany({ where: { plantId }, orderBy: { observedAt: 'desc' }, take: HISTORY_ITEM_LIMIT }),
    ]);

    const text = [
      `*${plant.displayName} — recent history*`,
      `*Watering*\n${watering.map((w) => `${w.wateredAt.toISOString().slice(0, 10)} — ${w.amountMl ? `${w.amountMl}mL` : w.amountApprox ?? 'amount unknown'}`).join('\n') || '_none_'}`,
      `*Soil checks*\n${soil.map((s) => `${s.observedAt.toISOString().slice(0, 10)} — ${s.condition}`).join('\n') || '_none_'}`,
    ].join('\n\n');

    await client.chat.postEphemeral({ channel: body.channel?.id ?? body.user.id, user: body.user.id, text });
  });

  app.action<BlockAction<ButtonAction>>(ActionIds.uploadPhoto, async ({ ack, body, client, action }) => {
    await ack();
    const plantId = getPlantIdFromAction(action);
    const plant = await prisma.plant.findUnique({ where: { id: plantId } });
    if (!plant) return;

    await client.chat.postEphemeral({
      channel: body.channel?.id ?? body.user.id,
      user: body.user.id,
      text: `Upload the photo in this channel (or DM me) and mention me with "@PlantAgent photo of ${plant.displayName}" so I can attach it.`,
    });
  });
}
