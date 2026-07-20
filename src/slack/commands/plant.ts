import type { App } from '@slack/bolt';
import { CommandNames } from '@/slack/actionIds';
import { findPlantByNameOrId } from '@/services/plantRegistryService';
import { evaluatePlantStatus } from '@/services/statusService';
import { resolvePhotoBlockElement } from '@/services/photoStorageService';
import { buildPlantProfileBlocks } from '@/slack/blockKit/plantProfileMessage';
import { respondToPlantResolutionError } from '@/slack/commands/shared';
import { prisma } from '@/db/client';

/** `/plant <name>` — one plant's profile, current status, care history, and location. */
export function registerPlantCommand(app: App): void {
  app.command(CommandNames.plant, async ({ ack, respond, command }) => {
    await ack();
    const name = command.text.trim();
    if (!name) {
      await respond({ text: 'Usage: `/plant <plant name>`', response_type: 'ephemeral' });
      return;
    }

    try {
      const plant = await findPlantByNameOrId(name);
      const [identification, potProfile, status, photo] = await Promise.all([
        prisma.plantIdentification.findUnique({ where: { plantId: plant.id } }),
        prisma.potProfile.findUnique({ where: { plantId: plant.id } }),
        evaluatePlantStatus(plant.id, new Date()),
        resolvePhotoBlockElement(plant.id, plant.displayName),
      ]);

      await respond({
        blocks: buildPlantProfileBlocks({ plant, identification, potProfile, status, photo }),
        text: `${plant.displayName} profile`,
      });
    } catch (err) {
      if (await respondToPlantResolutionError(respond, err)) return;
      throw err;
    }
  });
}
