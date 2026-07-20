import type { KnownBlock } from '@slack/types';
import { ActionIds } from '@/slack/actionIds';
import { sectionWithThumbnail } from '@/slack/blockKit/shared';
import type { HealthAssessmentResult } from '@/schemas/healthAssessment';
import type { PhotoBlockElement } from '@/services/photoStorageService';

export interface BuildHealthAssessmentInput {
  plantId: string;
  displayName: string;
  assessment: HealthAssessmentResult;
  usedFallback: boolean;
  photo: PhotoBlockElement | null;
}

/**
 * Renders a HealthAssessment as a cautious, scannable Slack message — never
 * asserting a certain diagnosis, always showing confidence, and separating
 * "do this" from "avoid this" per spec Section 11.
 */
export function buildHealthAssessmentBlocks(input: BuildHealthAssessmentInput): KnownBlock[] {
  const { assessment } = input;
  const blocks: KnownBlock[] = [];

  const severityEmoji = { LOW: '🟢', MODERATE: '🟡', HIGH: '🔴', UNKNOWN: '⚪️' }[assessment.severity];
  blocks.push(
    sectionWithThumbnail(
      `🩺 *${input.displayName} — Health check*\n${severityEmoji} Severity: ${assessment.severity} · Confidence: ${assessment.confidence}${input.usedFallback ? ' _(automated analysis unavailable — showing general guidance)_' : ''}\n${assessment.summary}`,
      input.photo,
    ),
  );

  if (assessment.questions.length > 0) {
    blocks.push({
      type: 'section',
      text: { type: 'mrkdwn', text: `*A few questions to narrow this down:*\n${bulletList(assessment.questions)}` },
    });
  }

  if (assessment.immediateActions.length > 0) {
    blocks.push({
      type: 'section',
      text: { type: 'mrkdwn', text: `*Low-risk things to try now:*\n${bulletList(assessment.immediateActions)}` },
    });
  }

  if (assessment.avoidActions.length > 0) {
    blocks.push({
      type: 'section',
      text: { type: 'mrkdwn', text: `*Avoid for now:*\n${bulletList(assessment.avoidActions)}` },
    });
  }

  if (assessment.professionalHelpRecommended) {
    blocks.push({
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: `🚨 *This may warrant professional nursery/horticultural help.*${assessment.professionalHelpReason ? `\n${assessment.professionalHelpReason}` : ''}`,
      },
    });
  }

  blocks.push({
    type: 'actions',
    block_id: `health_actions_${input.plantId}`,
    elements: [
      { type: 'button', text: { type: 'plain_text', text: '📅 Schedule follow-up' }, action_id: ActionIds.scheduleFollowUp, value: input.plantId },
      { type: 'button', text: { type: 'plain_text', text: '🪪 View plant profile' }, action_id: ActionIds.viewProfile, value: input.plantId },
    ],
  });

  return blocks;
}

export function buildFollowUpPromptBlocks(plantId: string, displayName: string): KnownBlock[] {
  return [
    {
      type: 'section',
      text: { type: 'mrkdwn', text: `🩺 *${displayName} — checking in on the last health concern*\nHow does it look now?` },
    },
    {
      type: 'actions',
      block_id: `health_followup_${plantId}`,
      elements: [
        { type: 'button', text: { type: 'plain_text', text: '📈 Symptoms improving' }, action_id: ActionIds.symptomsImproving, value: plantId, style: 'primary' },
        { type: 'button', text: { type: 'plain_text', text: '📉 Symptoms getting worse' }, action_id: ActionIds.symptomsWorsening, value: plantId, style: 'danger' },
      ],
    },
  ];
}

function bulletList(items: string[]): string {
  return items.map((i) => `• ${i}`).join('\n');
}
