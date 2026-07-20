import type { App } from '@slack/bolt';
import { CommandNames } from '@/slack/actionIds';
import { findPlantByNameOrId } from '@/services/plantRegistryService';
import { respondToPlantResolutionError } from '@/slack/commands/shared';
import { prisma } from '@/db/client';

const HISTORY_ITEM_LIMIT = 8;

/** `/plant-history <plant>` — recent watering, soil checks, notifications, and health observations. */
export function registerPlantHistoryCommand(app: App): void {
  app.command(CommandNames.plantHistory, async ({ ack, respond, command }) => {
    await ack();
    const name = command.text.trim();
    if (!name) {
      await respond({ text: 'Usage: `/plant-history <plant name>`', response_type: 'ephemeral' });
      return;
    }

    try {
      const plant = await findPlantByNameOrId(name);
      const [watering, soil, notifications, healthObservations] = await Promise.all([
        prisma.wateringEvent.findMany({ where: { plantId: plant.id }, orderBy: { wateredAt: 'desc' }, take: HISTORY_ITEM_LIMIT }),
        prisma.soilObservation.findMany({ where: { plantId: plant.id }, orderBy: { observedAt: 'desc' }, take: HISTORY_ITEM_LIMIT }),
        prisma.notification.findMany({ where: { plantId: plant.id }, orderBy: { createdAt: 'desc' }, take: HISTORY_ITEM_LIMIT }),
        prisma.healthObservation.findMany({ where: { plantId: plant.id }, orderBy: { observedAt: 'desc' }, take: HISTORY_ITEM_LIMIT }),
      ]);

      const section = (title: string, lines: string[]) =>
        `*${title}*\n${lines.length > 0 ? lines.join('\n') : '_none recorded_'}`;

      const text = [
        `*${plant.displayName} — recent history*`,
        section(
          'Watering',
          watering.map((w) => `${w.wateredAt.toISOString().slice(0, 10)} — ${w.amountMl ? `${w.amountMl}mL` : w.amountApprox ?? (w.wateredUntilDrainage ? 'until drainage' : 'amount unknown')}`),
        ),
        section('Soil checks', soil.map((s) => `${s.observedAt.toISOString().slice(0, 10)} — ${s.condition}`)),
        section(
          'Notifications',
          notifications.map((n) => `${n.createdAt.toISOString().slice(0, 10)} — ${n.notificationType} (${n.status})`),
        ),
        section('Health observations', healthObservations.map((h) => `${h.observedAt.toISOString().slice(0, 10)} — ${h.observation}`)),
      ].join('\n\n');

      await respond({ text, response_type: 'ephemeral' });
    } catch (err) {
      if (await respondToPlantResolutionError(respond, err)) return;
      throw err;
    }
  });
}
