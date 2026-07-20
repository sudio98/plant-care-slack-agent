import type { App } from '@slack/bolt';
import { CommandNames } from '@/slack/actionIds';
import { listActivePlants } from '@/services/plantRegistryService';
import { resolvePhotoBlockElement } from '@/services/photoStorageService';
import { buildPlantsListBlocks, type PlantListRow } from '@/slack/blockKit/plantsListMessage';

/** `/plants` — show all registered plants and their current status. Pull, not push. */
export function registerPlantsCommand(app: App): void {
  app.command(CommandNames.plants, async ({ ack, respond }) => {
    await ack();
    const plants = await listActivePlants();
    const rows: PlantListRow[] = await Promise.all(
      plants.map(async (plant) => ({ plant, photo: await resolvePhotoBlockElement(plant.id, plant.displayName) })),
    );
    await respond({ blocks: buildPlantsListBlocks(rows), text: `${plants.length} registered plants` });
  });
}
