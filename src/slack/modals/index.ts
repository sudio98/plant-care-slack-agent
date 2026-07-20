import type { App } from '@slack/bolt';
import { ViewIds, WATER_MODAL_METADATA_PLANT_ID } from '@/slack/actionIds';
import { WaterModalActionIds } from '@/slack/modals/waterModal';
import { AdminModalActionIds } from '@/slack/modals/adminModal';
import { wateringModalSubmissionSchema } from '@/schemas/commands';
import { recordWatering } from '@/services/wateringService';
import { confirmPlantIdentification } from '@/services/plantRegistryService';
import { requireAdmin } from '@/services/authorizationService';
import { buildWateringConfirmationBlocks } from '@/slack/blockKit/wateringConfirmation';
import { prisma } from '@/db/client';
import { logger } from '@/logging/logger';

export function registerModals(app: App): void {
  app.view(ViewIds.waterModal, async ({ ack, view, body, client }) => {
    await ack();

    const metadata = JSON.parse(view.private_metadata || '{}') as Record<string, string>;
    const plantId = metadata[WATER_MODAL_METADATA_PLANT_ID];
    if (!plantId) return;

    const values = view.state.values;
    const wateredAtRaw =
      values.watered_at_block?.[WaterModalActionIds.wateredAtInput]?.selected_date_time;
    const amountRaw = values.amount_block?.[WaterModalActionIds.amountInput]?.value;
    const untilDrainageSelected =
      values.until_drainage_block?.[WaterModalActionIds.untilDrainageInput]?.selected_options ?? [];
    const drainageObservedRaw =
      values.drainage_observed_block?.[WaterModalActionIds.drainageObservedInput]?.selected_option?.value ??
      'UNKNOWN';
    const waterLeftInSaucerSelected =
      values.water_left_in_saucer_block?.[WaterModalActionIds.waterLeftInSaucerInput]?.selected_options ?? [];
    const noteRaw = values.note_block?.[WaterModalActionIds.noteInput]?.value ?? null;

    const parsed = wateringModalSubmissionSchema.safeParse({
      plantId,
      wateredAt: wateredAtRaw ? new Date(wateredAtRaw * 1000).toISOString() : new Date().toISOString(),
      amountMl: amountRaw ? Number(amountRaw) : null,
      wateredUntilDrainage: untilDrainageSelected.length > 0,
      drainageObserved: drainageObservedRaw,
      waterLeftInSaucer: waterLeftInSaucerSelected.length > 0,
      note: noteRaw,
    });

    if (!parsed.success) {
      logger.warn({ error: parsed.error.message }, 'Invalid water modal submission');
      return;
    }

    const slackUserId = body.user.id;
    const plant = await prisma.plant.findUnique({ where: { id: plantId } });
    if (!plant) return;

    const { statusResult } = await recordWatering({
      plantId,
      wateredAt: new Date(parsed.data.wateredAt),
      amountMl: parsed.data.amountMl,
      amountApprox: null,
      wateredUntilDrainage: parsed.data.wateredUntilDrainage,
      drainageObserved: parsed.data.drainageObserved,
      waterLeftInSaucer: parsed.data.waterLeftInSaucer,
      note: parsed.data.note,
      recordedBySlackId: slackUserId,
      source: 'slack_modal',
    });

    const userInfo = await client.users.info({ user: slackUserId });

    const blocks = buildWateringConfirmationBlocks({
      displayName: plant.displayName,
      amountMl: parsed.data.amountMl,
      amountApprox: null,
      wateredUntilDrainage: parsed.data.wateredUntilDrainage,
      recordedByDisplayName: userInfo.user?.real_name ?? slackUserId,
      recordedAt: new Date(parsed.data.wateredAt),
      nextEstimatedCheckDate: statusResult.estimatedNextCheckDate,
      waterLeftInSaucer: parsed.data.waterLeftInSaucer,
    });

    await client.chat.postMessage({
      channel: body.user.id,
      blocks,
      text: `Watering recorded for ${plant.displayName}`,
    });
  });

  app.view(ViewIds.adminModal, async ({ ack, view, body, client }) => {
    const slackUserId = body.user.id;

    try {
      await requireAdmin(slackUserId, 'plant_admin_correction');
    } catch {
      await ack({
        response_action: 'errors',
        errors: { confirmed_common_name_block: 'You are not authorized to make this change.' },
      });
      return;
    }

    await ack();

    const metadata = JSON.parse(view.private_metadata || '{}') as { plantId?: string };
    const plantId = metadata.plantId;
    if (!plantId) return;

    const values = view.state.values;
    const confirmedCommonName = values.confirmed_common_name_block?.[AdminModalActionIds.confirmedCommonNameInput]?.value || undefined;
    const confirmedScientificName = values.confirmed_scientific_name_block?.[AdminModalActionIds.confirmedScientificNameInput]?.value || undefined;
    const confirmedCultivar = values.confirmed_cultivar_block?.[AdminModalActionIds.confirmedCultivarInput]?.value || null;
    const potDiameterRaw = values.pot_diameter_block?.[AdminModalActionIds.potDiameterInput]?.value;
    const hasDrainageHoleRaw = values.has_drainage_hole_block?.[AdminModalActionIds.hasDrainageHoleInput]?.selected_option?.value;
    const hiddenNurseryPotRaw = values.hidden_nursery_pot_block?.[AdminModalActionIds.hiddenNurseryPotInput]?.selected_option?.value;

    await confirmPlantIdentification(plantId, slackUserId, {
      confirmedCommonName,
      confirmedScientificName,
      confirmedCultivar,
    });

    await prisma.potProfile.upsert({
      where: { plantId },
      create: {
        plantId,
        diameterCm: potDiameterRaw ? Number(potDiameterRaw) : null,
        hasDrainageHole: triStateToBoolean(hasDrainageHoleRaw),
        hiddenNurseryPot: triStateToBoolean(hiddenNurseryPotRaw),
      },
      update: {
        diameterCm: potDiameterRaw ? Number(potDiameterRaw) : undefined,
        hasDrainageHole: triStateToBoolean(hasDrainageHoleRaw),
        hiddenNurseryPot: triStateToBoolean(hiddenNurseryPotRaw),
      },
    });

    await client.chat.postMessage({
      channel: slackUserId,
      text: `✅ Updated profile for plant ${plantId}.`,
    });
  });
}

function triStateToBoolean(value: string | undefined): boolean | null {
  if (value === 'YES') return true;
  if (value === 'NO') return false;
  return null;
}
