import type { KnownBlock } from '@slack/types';
import { ActionIds } from '@/slack/actionIds';
import { sectionWithThumbnail } from '@/slack/blockKit/shared';
import type { PhotoBlockElement } from '@/services/photoStorageService';
import type { PlantStatusResult } from '@/domain/types';

const NOTIFICATION_HEADLINES: Record<string, (name: string) => string> = {
  SOIL_CHECK: (name) => `🪴 *${name} — Please check the soil today*`,
  WATERING_GUIDANCE: (name) => `🪴 *${name} — Soil looks ready, here's how to water*`,
  WET_SOIL_WARNING: (name) => `⚠️ *${name} — Soil has stayed wet longer than expected*`,
  HEALTH_WARNING: (name) => `🩺 *${name} — Health check in progress*`,
  HEALTH_FOLLOW_UP: (name) => `🩺 *${name} — Following up on the last health check*`,
  MISSING_INFORMATION: (name) => `❔ *${name} — Missing information is blocking safe care advice*`,
  URGENT_REVIEW: (name) => `🚨 *${name} — Needs urgent attention*`,
};

export interface BuildStatusMessageInput {
  plantId: string;
  displayName: string;
  location: string;
  result: PlantStatusResult;
  explanation: string;
  photo: PhotoBlockElement | null;
}

/**
 * Builds the Block Kit message for a status-driven notification. Button set
 * matches spec Section 10; which buttons appear depends on notificationType so
 * a wet-soil warning doesn't offer "Mark as watered" as a first action, etc.
 */
export function buildStatusMessageBlocks(input: BuildStatusMessageInput): KnownBlock[] {
  const { result, displayName, location, explanation } = input;
  const notificationType = result.notificationType ?? 'SOIL_CHECK';
  // NOTIFICATION_HEADLINES.SOIL_CHECK is a guaranteed literal key on the map
  // above; the non-null assertion only covers the fallback, not a lookup miss.
  const headlineBuilder = NOTIFICATION_HEADLINES[notificationType] ?? NOTIFICATION_HEADLINES.SOIL_CHECK!;
  const headline = headlineBuilder(displayName);

  const blocks: KnownBlock[] = [];

  // Headline card: text + a small thumbnail of the plant's most recent photo
  // beside it (accessory), rather than a full-width image block.
  blocks.push(sectionWithThumbnail(`${headline}\n_${location}_\n${explanation}`, input.photo));

  const bodyLines: string[] = [];
  if (notificationType === 'SOIL_CHECK' || notificationType === 'WATERING_GUIDANCE') {
    bodyLines.push('*Before watering*');
    bodyLines.push(`Check: ${result.soilCheckDepth}`);
    bodyLines.push(`• Water only if: ${result.requiredSoilCondition}`);
    if (result.recommendedWaterAmount) {
      bodyLines.push(
        `• Estimated amount: ${result.recommendedWaterAmount.minMl}–${result.recommendedWaterAmount.maxMl} mL (estimate — adjust based on drainage)`,
      );
    }
    bodyLines.push('• Apply slowly and let excess water drain.');
    bodyLines.push('• Empty any standing water from the saucer or decorative pot.');
  }
  if (result.warnings.length > 0) {
    bodyLines.push('', '*Warnings*');
    for (const w of result.warnings) bodyLines.push(`• ${w}`);
  }
  if (result.missingInformation.length > 0) {
    bodyLines.push('', `_Confidence: ${result.confidence} — missing: ${result.missingInformation.join(', ')}_`);
  } else {
    bodyLines.push('', `_Confidence: ${result.confidence}_`);
  }

  blocks.push({
    type: 'section',
    text: { type: 'mrkdwn', text: bodyLines.join('\n') },
  });

  blocks.push({
    type: 'actions',
    block_id: `status_actions_${input.plantId}`,
    elements: primaryButtons(notificationType, input.plantId),
  });

  blocks.push({
    type: 'actions',
    block_id: `secondary_actions_${input.plantId}`,
    elements: [
      { type: 'button', text: { type: 'plain_text', text: '📜 View plant history' }, action_id: ActionIds.viewHistory, value: input.plantId },
      { type: 'button', text: { type: 'plain_text', text: '🪪 View plant profile' }, action_id: ActionIds.viewProfile, value: input.plantId },
    ],
  });

  return blocks;
}

function primaryButtons(notificationType: string, plantId: string) {
  const base = [
    { type: 'button' as const, text: { type: 'plain_text' as const, text: '✅ Mark as watered' }, action_id: ActionIds.openWaterModal, value: plantId },
    { type: 'button' as const, text: { type: 'plain_text' as const, text: '🌱 Soil is still damp' }, action_id: ActionIds.soilDamp, value: plantId },
    { type: 'button' as const, text: { type: 'plain_text' as const, text: '🏜️ Soil is dry' }, action_id: ActionIds.soilDry, value: plantId },
    { type: 'button' as const, text: { type: 'plain_text' as const, text: '⏰ Check again tomorrow' }, action_id: ActionIds.remindTomorrow, value: plantId },
    { type: 'button' as const, text: { type: 'plain_text' as const, text: '⚠️ Something looks wrong', style: 'danger' as const }, action_id: ActionIds.somethingWrong, value: plantId },
  ];

  if (notificationType === 'WET_SOIL_WARNING' || notificationType === 'URGENT_REVIEW') {
    // Withholding "Mark as watered" as the first button when soil is already
    // reported wet/overwatered — the spec forbids treating a date/trigger as a
    // watering instruction, so we shouldn't lead with the watering CTA here.
    return base.filter((b) => b.action_id !== ActionIds.openWaterModal);
  }
  return base;
}
