import type { App } from '@slack/bolt';
import { CommandNames } from '@/slack/actionIds';
import { findPlantByNameOrId } from '@/services/plantRegistryService';
import { createSnooze } from '@/services/snoozeService';
import { snoozeCommandSchema } from '@/schemas/commands';
import { respondToPlantResolutionError, splitFirstToken } from '@/slack/commands/shared';

/** `/snooze <plant> <days>` — postpone non-urgent reminders. Never suppresses urgent health warnings. */
export function registerSnoozeCommand(app: App): void {
  app.command(CommandNames.snooze, async ({ ack, respond, command }) => {
    await ack();
    const { first, rest } = splitFirstToken(command.text);
    const parsed = snoozeCommandSchema.safeParse({ plantName: first, days: rest });
    if (!parsed.success) {
      await respond({ text: 'Usage: `/snooze <plant name> <number of days>`', response_type: 'ephemeral' });
      return;
    }

    try {
      const plant = await findPlantByNameOrId(parsed.data.plantName);
      const { snoozedUntil } = await createSnooze(plant.id, parsed.data.days, command.user_id);
      await respond({
        text: `Snoozed ordinary reminders for ${plant.displayName} until ${snoozedUntil.toDateString()}. Urgent health warnings will still come through.`,
        response_type: 'ephemeral',
      });
    } catch (err) {
      if (await respondToPlantResolutionError(respond, err)) return;
      throw err;
    }
  });
}
