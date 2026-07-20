import type { App } from '@slack/bolt';
import { CommandNames } from '@/slack/actionIds';
import { findPlantByNameOrId } from '@/services/plantRegistryService';
import { plantNoteCommandSchema } from '@/schemas/commands';
import { respondToPlantResolutionError, splitFirstToken } from '@/slack/commands/shared';
import { recordAuditLog } from '@/services/auditLogService';
import { prisma } from '@/db/client';

/** `/plant-note <plant> <observation>` — store a free-text observation (treated as untrusted content downstream). */
export function registerPlantNoteCommand(app: App): void {
  app.command(CommandNames.plantNote, async ({ ack, respond, command }) => {
    await ack();
    const { first, rest } = splitFirstToken(command.text);
    const parsed = plantNoteCommandSchema.safeParse({ plantName: first, note: rest });
    if (!parsed.success) {
      await respond({ text: 'Usage: `/plant-note <plant name> <observation>`', response_type: 'ephemeral' });
      return;
    }

    try {
      const plant = await findPlantByNameOrId(parsed.data.plantName);
      const created = await prisma.healthObservation.create({
        data: {
          plantId: plant.id,
          observation: parsed.data.note,
          severity: 'NONE',
          source: 'user_report',
        },
      });
      await recordAuditLog({
        plantId: plant.id,
        actor: command.user_id,
        action: 'plant_note_recorded',
        source: 'slack_command',
        afterValue: created,
      });
      await respond({ text: `Noted for ${plant.displayName}.`, response_type: 'ephemeral' });
    } catch (err) {
      if (await respondToPlantResolutionError(respond, err)) return;
      throw err;
    }
  });
}
