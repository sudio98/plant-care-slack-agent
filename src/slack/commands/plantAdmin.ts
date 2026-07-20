import type { App } from '@slack/bolt';
import { CommandNames } from '@/slack/actionIds';
import { findPlantByNameOrId } from '@/services/plantRegistryService';
import { requireAdmin, UnauthorizedError } from '@/services/authorizationService';
import { buildAdminModalView } from '@/slack/modals/adminModal';
import { respondToPlantResolutionError } from '@/slack/commands/shared';
import { prisma } from '@/db/client';

/** `/plant-admin <plant>` — authorized users can correct identification and pot profile fields. */
export function registerPlantAdminCommand(app: App): void {
  app.command(CommandNames.plantAdmin, async ({ ack, respond, command, client }) => {
    await ack();

    try {
      await requireAdmin(command.user_id, 'plant_admin_command');
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        await respond({ text: 'You are not authorized to use `/plant-admin`.', response_type: 'ephemeral' });
        return;
      }
      throw err;
    }

    const name = command.text.trim();
    if (!name) {
      await respond({ text: 'Usage: `/plant-admin <plant name>`', response_type: 'ephemeral' });
      return;
    }

    try {
      const plant = await findPlantByNameOrId(name);
      const [identification, potProfile] = await Promise.all([
        prisma.plantIdentification.findUnique({ where: { plantId: plant.id } }),
        prisma.potProfile.findUnique({ where: { plantId: plant.id } }),
      ]);

      await client.views.open({
        trigger_id: command.trigger_id,
        view: buildAdminModalView(plant, identification, potProfile),
      });
    } catch (err) {
      if (await respondToPlantResolutionError(respond, err)) return;
      throw err;
    }
  });
}
