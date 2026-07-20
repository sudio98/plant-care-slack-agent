import { z } from 'zod';
import { callForJson, LlmInvalidResponseError, LlmUnavailableError } from '@/llm/anthropicClient';
import { logger } from '@/logging/logger';
import type { PlantStatusResult } from '@/domain/types';

const explanationSchema = z.object({ explanation: z.string().min(1).max(400) });

const SYSTEM_PROMPT = `You write short, cautious, friendly Slack messages for an office plant-care bot.
You are given an ALREADY-COMPUTED status decision — you explain it, you do not change it or add
new recommendations beyond what the given reasons/warnings support. Style: concise, scannable,
one to three sentences, no alarmism, no excessive emoji, no certainty about things marked uncertain.
Return ONLY a JSON object: {"explanation": "..."}`;

/**
 * Turns an already-computed PlantStatusResult into one to three sentences of
 * Slack-ready prose. The LLM explains; it never recomputes or overrides
 * `status`/`notificationType`, which are fixed inputs here (DESIGN.md Section 6).
 */
export async function explainPlantStatus(
  displayName: string,
  result: PlantStatusResult,
): Promise<string> {
  const userPrompt = [
    `Plant: ${displayName}`,
    `Computed status: ${result.status}`,
    `Confidence: ${result.confidence}`,
    `Reasons: ${result.reasons.join('; ') || 'none'}`,
    `Warnings: ${result.warnings.join('; ') || 'none'}`,
    `Required soil condition before watering: ${result.requiredSoilCondition}`,
    'Write a short explanation of why this plant needs attention right now, for the Slack message body.',
  ].join('\n');

  try {
    const { explanation } = await callForJson({
      schema: explanationSchema,
      systemPrompt: SYSTEM_PROMPT,
      userPrompt,
      maxTokens: 200,
      maxRetries: 1,
      timeoutMs: 8_000,
    });
    return explanation;
  } catch (err) {
    if (err instanceof LlmUnavailableError || err instanceof LlmInvalidResponseError) {
      logger.warn({ err: String(err) }, 'Explanation generation unavailable, using fallback template');
      return buildFallbackExplanation(displayName, result);
    }
    throw err;
  }
}

/**
 * Deterministic, non-LLM explanation built directly from the decision engine's
 * own output fields. Used whenever the LLM is unavailable, times out, or
 * returns invalid JSON — the app never fails to deliver a notification just
 * because Anthropic is down (DESIGN.md Section 13).
 */
export function buildFallbackExplanation(displayName: string, result: PlantStatusResult): string {
  const parts: string[] = [];
  if (result.reasons.length > 0) {
    parts.push(result.reasons[0] as string);
  } else {
    parts.push(`${displayName} has reached its estimated soil-check window.`);
  }
  if (result.warnings.length > 0) {
    parts.push(result.warnings[0] as string);
  }
  return parts.join(' ');
}
