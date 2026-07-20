import type { App } from '@slack/bolt';
import { CommandNames } from '@/slack/actionIds';
import { findPlantByNameOrId } from '@/services/plantRegistryService';
import { respondToPlantResolutionError } from '@/slack/commands/shared';

/**
 * `/plant-photo <plant>` — Slack slash commands cannot carry file attachments,
 * so this explains how to associate a photo instead: upload it in the channel
 * (or DM the bot) and mention the plant name in the same message; the file-
 * share event handler (src/slack/mention/appMentionHandler.ts) picks it up.
 */
export function registerPlantPhotoCommand(app: App): void {
  app.command(CommandNames.plantPhoto, async ({ ack, respond, command }) => {
    await ack();
    const name = command.text.trim();
    if (!name) {
      await respond({ text: 'Usage: `/plant-photo <plant name>`', response_type: 'ephemeral' });
      return;
    }

    try {
      const plant = await findPlantByNameOrId(name);
      await respond({
        text: [
          `To add a new photo for *${plant.displayName}*:`,
          `1. Upload the photo in this channel (or DM me directly).`,
          `2. In the same message, mention me and include the plant name, e.g. "@PlantAgent photo of ${plant.displayName}".`,
          `I'll attach it to this plant's record and use it as the latest reference photo in future notifications.`,
        ].join('\n'),
        response_type: 'ephemeral',
      });
    } catch (err) {
      if (await respondToPlantResolutionError(respond, err)) return;
      throw err;
    }
  });
}
