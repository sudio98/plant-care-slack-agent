import type { App } from '@slack/bolt';
import { CommandNames } from '@/slack/actionIds';
import { findPlantByNameOrId } from '@/services/plantRegistryService';
import { recordWatering } from '@/services/wateringService';
import { parseWateringAmount } from '@/schemas/commands';
import { buildWateringConfirmationBlocks } from '@/slack/blockKit/wateringConfirmation';
import { respondToPlantResolutionError, splitFirstToken } from '@/slack/commands/shared';

/**
 * `/watered <plant> [amount]` — record a watering event.
 * Examples: `/watered Tropic Snow`, `/watered Tropic Snow 400ml`,
 * `/watered Tropic Snow until drainage`.
 */
export function registerWateredCommand(app: App): void {
  app.command(CommandNames.watered, async ({ ack, respond, command, client }) => {
    await ack();
    const { first, rest } = splitFirstToken(command.text);
    if (!first) {
      await respond({ text: 'Usage: `/watered <plant name> [amount]`', response_type: 'ephemeral' });
      return;
    }

    try {
      const plant = await findPlantByNameOrId(first);
      const parsedAmount = parseWateringAmount(rest || undefined);
      const wateredAt = new Date();

      const { statusResult } = await recordWatering({
        plantId: plant.id,
        wateredAt,
        amountMl: parsedAmount.amountMl,
        amountApprox: parsedAmount.amountApprox,
        wateredUntilDrainage: parsedAmount.wateredUntilDrainage,
        drainageObserved: parsedAmount.wateredUntilDrainage ? 'FULL' : 'UNKNOWN',
        waterLeftInSaucer: false,
        note: null,
        recordedBySlackId: command.user_id,
        source: 'slack_command',
      });

      const userInfo = await client.users.info({ user: command.user_id });

      const blocks = buildWateringConfirmationBlocks({
        displayName: plant.displayName,
        amountMl: parsedAmount.amountMl,
        amountApprox: parsedAmount.amountApprox,
        wateredUntilDrainage: parsedAmount.wateredUntilDrainage,
        recordedByDisplayName: userInfo.user?.real_name ?? command.user_id,
        recordedAt: wateredAt,
        nextEstimatedCheckDate: statusResult.estimatedNextCheckDate,
        waterLeftInSaucer: false,
      });

      await respond({ blocks, text: `Watering recorded for ${plant.displayName}` });
    } catch (err) {
      if (await respondToPlantResolutionError(respond, err)) return;
      throw err;
    }
  });
}
