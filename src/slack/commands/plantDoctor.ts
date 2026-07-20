import type { App } from '@slack/bolt';
import { CommandNames } from '@/slack/actionIds';
import { findPlantByNameOrId } from '@/services/plantRegistryService';
import { openOrReuseHealthCase, runHealthAssessment, buildHealthAssessmentContext } from '@/services/healthCaseService';
import { resolvePhotoBlockElement } from '@/services/photoStorageService';
import { buildHealthAssessmentBlocks } from '@/slack/blockKit/healthMessages';
import { respondToPlantResolutionError, splitFirstToken } from '@/slack/commands/shared';

/** `/plant-doctor <plant> [symptoms]` — start (or continue) a cautious health assessment. */
export function registerPlantDoctorCommand(app: App): void {
  app.command(CommandNames.plantDoctor, async ({ ack, respond, command }) => {
    await ack();
    const { first, rest } = splitFirstToken(command.text);
    if (!first) {
      await respond({ text: 'Usage: `/plant-doctor <plant name> [symptoms]`', response_type: 'ephemeral' });
      return;
    }

    try {
      const plant = await findPlantByNameOrId(first);
      const { healthCase, reused } = await openOrReuseHealthCase({
        plantId: plant.id,
        openedBySlackId: command.user_id,
        entryPoint: 'slash_command',
        slackChannelId: command.channel_id,
      });

      const context = await buildHealthAssessmentContext(plant.id, {
        userReportedSymptoms: rest || undefined,
      });
      const { result, usedFallback } = await runHealthAssessment({
        healthCaseId: healthCase.id,
        context,
        actorSlackId: command.user_id,
      });
      const photo = await resolvePhotoBlockElement(plant.id, plant.displayName);

      await respond({
        blocks: buildHealthAssessmentBlocks({ plantId: plant.id, displayName: plant.displayName, assessment: result, usedFallback, photo }),
        text: `Health check for ${plant.displayName}${reused ? ' (continuing existing case)' : ''}`,
      });
    } catch (err) {
      if (await respondToPlantResolutionError(respond, err)) return;
      throw err;
    }
  });
}
