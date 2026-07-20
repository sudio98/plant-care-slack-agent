import type { App } from '@slack/bolt';
import { CommandNames } from '@/slack/actionIds';
import { findPlantByNameOrId } from '@/services/plantRegistryService';
import { recordSoilObservation } from '@/services/soilObservationService';
import { soilConditionSchema } from '@/schemas/commands';
import { respondToPlantResolutionError, splitFirstToken } from '@/slack/commands/shared';

/** `/soil <plant> [dry|slightly-damp|damp|wet]` — record a soil observation. */
export function registerSoilCommand(app: App): void {
  app.command(CommandNames.soil, async ({ ack, respond, command }) => {
    await ack();
    const { first, rest } = splitFirstToken(command.text);
    const conditionParse = soilConditionSchema.safeParse(rest.toLowerCase());
    if (!first || !conditionParse.success) {
      await respond({
        text: 'Usage: `/soil <plant name> <dry|slightly-damp|damp|wet>`',
        response_type: 'ephemeral',
      });
      return;
    }

    try {
      const plant = await findPlantByNameOrId(first);
      const status = await recordSoilObservation({
        plantId: plant.id,
        condition: conditionParse.data,
        recordedBySlackId: command.user_id,
        source: 'slack_command',
      });

      await respond({
        text: `Recorded soil condition "${conditionParse.data}" for ${plant.displayName}. Current status: ${status.status}.`,
        response_type: 'in_channel',
      });
    } catch (err) {
      if (await respondToPlantResolutionError(respond, err)) return;
      throw err;
    }
  });
}
