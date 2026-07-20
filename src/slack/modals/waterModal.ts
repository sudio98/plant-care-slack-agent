import type { View } from '@slack/types';
import { ViewIds, WATER_MODAL_METADATA_PLANT_ID } from '@/slack/actionIds';

export const WaterModalBlockIds = {
  wateredAt: 'watered_at_block',
  amount: 'amount_block',
  untilDrainage: 'until_drainage_block',
  drainageObserved: 'drainage_observed_block',
  waterLeftInSaucer: 'water_left_in_saucer_block',
  note: 'note_block',
} as const;

export const WaterModalActionIds = {
  wateredAtInput: 'watered_at_input',
  amountInput: 'amount_input',
  untilDrainageInput: 'until_drainage_input',
  drainageObservedInput: 'drainage_observed_input',
  waterLeftInSaucerInput: 'water_left_in_saucer_input',
  noteInput: 'note_input',
} as const;

export function buildWaterModalView(plantId: string, displayName: string): View {
  const now = new Date();
  return {
    type: 'modal',
    callback_id: ViewIds.waterModal,
    private_metadata: JSON.stringify({ [WATER_MODAL_METADATA_PLANT_ID]: plantId }),
    title: { type: 'plain_text', text: 'Record watering' },
    submit: { type: 'plain_text', text: 'Submit' },
    close: { type: 'plain_text', text: 'Cancel' },
    blocks: [
      { type: 'section', text: { type: 'mrkdwn', text: `*Plant:* ${displayName}` } },
      {
        type: 'input',
        block_id: WaterModalBlockIds.wateredAt,
        label: { type: 'plain_text', text: 'Watering date and time' },
        element: {
          type: 'datetimepicker',
          action_id: WaterModalActionIds.wateredAtInput,
          initial_date_time: Math.floor(now.getTime() / 1000),
        },
      },
      {
        type: 'input',
        block_id: WaterModalBlockIds.amount,
        optional: true,
        label: { type: 'plain_text', text: 'Amount (mL) — leave blank if unknown' },
        element: {
          type: 'number_input',
          action_id: WaterModalActionIds.amountInput,
          is_decimal_allowed: false,
        },
      },
      {
        type: 'input',
        block_id: WaterModalBlockIds.untilDrainage,
        optional: true,
        label: { type: 'plain_text', text: 'Watered until drainage?' },
        element: {
          type: 'checkboxes',
          action_id: WaterModalActionIds.untilDrainageInput,
          options: [
            {
              text: { type: 'plain_text', text: 'Watered until drainage appeared' },
              value: 'true',
            },
          ],
        },
      },
      {
        type: 'input',
        block_id: WaterModalBlockIds.drainageObserved,
        label: { type: 'plain_text', text: 'Drainage observed' },
        element: {
          type: 'static_select',
          action_id: WaterModalActionIds.drainageObservedInput,
          initial_option: { text: { type: 'plain_text', text: 'Unknown' }, value: 'UNKNOWN' },
          options: [
            { text: { type: 'plain_text', text: 'No drainage appeared' }, value: 'NONE' },
            { text: { type: 'plain_text', text: 'Some drainage' }, value: 'SOME' },
            { text: { type: 'plain_text', text: 'Full drainage' }, value: 'FULL' },
            { text: { type: 'plain_text', text: 'Unknown' }, value: 'UNKNOWN' },
          ],
        },
      },
      {
        type: 'input',
        block_id: WaterModalBlockIds.waterLeftInSaucer,
        optional: true,
        label: { type: 'plain_text', text: 'Water left in saucer?' },
        element: {
          type: 'checkboxes',
          action_id: WaterModalActionIds.waterLeftInSaucerInput,
          options: [{ text: { type: 'plain_text', text: 'Water remained in the saucer/outer pot' }, value: 'true' }],
        },
      },
      {
        type: 'input',
        block_id: WaterModalBlockIds.note,
        optional: true,
        label: { type: 'plain_text', text: 'Note (optional)' },
        element: { type: 'plain_text_input', action_id: WaterModalActionIds.noteInput, multiline: true },
      },
    ],
  };
}
