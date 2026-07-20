import type { View } from '@slack/types';
import type { Plant, PlantIdentification, PotProfile } from '@prisma/client';
import { ViewIds } from '@/slack/actionIds';

export const AdminModalBlockIds = {
  confirmedCommonName: 'confirmed_common_name_block',
  confirmedScientificName: 'confirmed_scientific_name_block',
  confirmedCultivar: 'confirmed_cultivar_block',
  potDiameter: 'pot_diameter_block',
  hasDrainageHole: 'has_drainage_hole_block',
  hiddenNurseryPot: 'hidden_nursery_pot_block',
} as const;

export const AdminModalActionIds = {
  confirmedCommonNameInput: 'confirmed_common_name_input',
  confirmedScientificNameInput: 'confirmed_scientific_name_input',
  confirmedCultivarInput: 'confirmed_cultivar_input',
  potDiameterInput: 'pot_diameter_input',
  hasDrainageHoleInput: 'has_drainage_hole_input',
  hiddenNurseryPotInput: 'hidden_nursery_pot_input',
} as const;

const TRI_STATE_OPTIONS = [
  { text: { type: 'plain_text' as const, text: 'Unknown' }, value: 'UNKNOWN' },
  { text: { type: 'plain_text' as const, text: 'Yes' }, value: 'YES' },
  { text: { type: 'plain_text' as const, text: 'No' }, value: 'NO' },
];

function triStateInitialOption(value: boolean | null | undefined) {
  if (value === true) return TRI_STATE_OPTIONS[1]!;
  if (value === false) return TRI_STATE_OPTIONS[2]!;
  return TRI_STATE_OPTIONS[0]!;
}

/**
 * Pre-filled admin correction modal for one specific plant (resolved by
 * `/plant-admin <name>` before opening). This is the ONLY UI path that can set
 * PlantIdentification.userConfirmed=true (spec Section 3/4) — the submit
 * handler additionally re-checks authorization server-side.
 */
export function buildAdminModalView(
  plant: Plant,
  identification: PlantIdentification | null,
  potProfile: PotProfile | null,
): View {
  return {
    type: 'modal',
    callback_id: ViewIds.adminModal,
    private_metadata: JSON.stringify({ plantId: plant.id }),
    title: { type: 'plain_text', text: 'Correct plant profile' },
    submit: { type: 'plain_text', text: 'Save' },
    close: { type: 'plain_text', text: 'Cancel' },
    blocks: [
      {
        type: 'section',
        text: {
          type: 'mrkdwn',
          text: `*${plant.displayName}*\nProposed: ${identification?.proposedScientificName ?? 'unknown'} ${identification?.proposedCultivar ?? ''} (${identification?.identificationConfidence ?? 'unknown'} confidence)`,
        },
      },
      {
        type: 'input',
        block_id: AdminModalBlockIds.confirmedCommonName,
        optional: true,
        label: { type: 'plain_text', text: 'Confirmed common name' },
        element: {
          type: 'plain_text_input',
          action_id: AdminModalActionIds.confirmedCommonNameInput,
          initial_value: identification?.confirmedCommonName ?? identification?.proposedCommonName ?? '',
        },
      },
      {
        type: 'input',
        block_id: AdminModalBlockIds.confirmedScientificName,
        optional: true,
        label: { type: 'plain_text', text: 'Confirmed scientific name' },
        element: {
          type: 'plain_text_input',
          action_id: AdminModalActionIds.confirmedScientificNameInput,
          initial_value: identification?.confirmedScientificName ?? identification?.proposedScientificName ?? '',
        },
      },
      {
        type: 'input',
        block_id: AdminModalBlockIds.confirmedCultivar,
        optional: true,
        label: { type: 'plain_text', text: 'Confirmed cultivar' },
        element: {
          type: 'plain_text_input',
          action_id: AdminModalActionIds.confirmedCultivarInput,
          initial_value: identification?.confirmedCultivar ?? identification?.proposedCultivar ?? '',
        },
      },
      {
        type: 'input',
        block_id: AdminModalBlockIds.potDiameter,
        optional: true,
        label: { type: 'plain_text', text: 'Pot diameter (cm)' },
        element: {
          type: 'number_input',
          action_id: AdminModalActionIds.potDiameterInput,
          is_decimal_allowed: true,
          initial_value: potProfile?.diameterCm != null ? String(potProfile.diameterCm) : undefined,
        },
      },
      {
        type: 'input',
        block_id: AdminModalBlockIds.hasDrainageHole,
        label: { type: 'plain_text', text: 'Drainage hole?' },
        element: {
          type: 'static_select',
          action_id: AdminModalActionIds.hasDrainageHoleInput,
          initial_option: triStateInitialOption(potProfile?.hasDrainageHole),
          options: TRI_STATE_OPTIONS,
        },
      },
      {
        type: 'input',
        block_id: AdminModalBlockIds.hiddenNurseryPot,
        label: { type: 'plain_text', text: 'Hidden nursery pot inside decorative pot?' },
        element: {
          type: 'static_select',
          action_id: AdminModalActionIds.hiddenNurseryPotInput,
          initial_option: triStateInitialOption(potProfile?.hiddenNurseryPot),
          options: TRI_STATE_OPTIONS,
        },
      },
    ],
  };
}
