import type { KnownBlock } from '@slack/types';

export interface WateringConfirmationInput {
  displayName: string;
  amountMl: number | null;
  amountApprox: string | null;
  wateredUntilDrainage: boolean;
  recordedByDisplayName: string;
  recordedAt: Date;
  nextEstimatedCheckDate: string | null; // ISO date
  waterLeftInSaucer: boolean;
}

/**
 * Matches the confirmation style from spec Section 8. Amount is shown only if
 * known (exact mL or the free-text approximation, or "until drainage") — never
 * fabricated when the user didn't provide one.
 */
export function buildWateringConfirmationBlocks(input: WateringConfirmationInput): KnownBlock[] {
  const amountLine = input.wateredUntilDrainage
    ? 'Watered until drainage'
    : input.amountMl != null
      ? `${input.amountMl} mL`
      : (input.amountApprox ?? 'Not recorded');

  const lines = [
    `✅ *Watering recorded for ${input.displayName}*`,
    '',
    `Amount: ${amountLine}`,
    `Recorded by: ${input.recordedByDisplayName}`,
    `Recorded at: ${input.recordedAt.toLocaleString('en-US')}`,
    input.nextEstimatedCheckDate ? `Next estimated soil check: ${input.nextEstimatedCheckDate}` : null,
  ].filter((l): l is string => l !== null);

  if (input.waterLeftInSaucer) {
    lines.push('', '⚠️ Water was left in the saucer — consider emptying it to avoid root stress.');
  }

  lines.push('', '_No notification will be sent until the next care trigger._');

  return [{ type: 'section', text: { type: 'mrkdwn', text: lines.join('\n') } }];
}
