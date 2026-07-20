import Anthropic from '@anthropic-ai/sdk';
import type { z } from 'zod';
import { getEnv } from '@/config/env';
import { logger } from '@/logging/logger';
import { SYSTEM_SAFETY_PREAMBLE } from '@/llm/promptSafety';

export class LlmUnavailableError extends Error {}
export class LlmInvalidResponseError extends Error {}

type ImageMediaType = 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp';

let client: Anthropic | null = null;
function getClient(): Anthropic {
  if (!client) {
    client = new Anthropic({ apiKey: getEnv().ANTHROPIC_API_KEY });
  }
  return client;
}

export interface CallForJsonOptions<T> {
  schema: z.ZodType<T>;
  systemPrompt?: string;
  userPrompt: string;
  images?: { mediaType: ImageMediaType; base64Data: string }[];
  maxTokens?: number;
  maxRetries?: number;
  timeoutMs?: number;
}

/**
 * Calls Anthropic and returns a schema-validated JSON object, or throws
 * LlmUnavailableError/LlmInvalidResponseError after retries are exhausted.
 * Callers MUST catch these and fall back to a non-LLM template — the decision
 * engine and notification pipeline never block on this call succeeding
 * (DESIGN.md Section 13).
 */
export async function callForJson<T>(options: CallForJsonOptions<T>): Promise<T> {
  const env = getEnv();
  const maxRetries = options.maxRetries ?? 1;
  const timeoutMs = options.timeoutMs ?? 15_000;
  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const content: Array<Anthropic.TextBlockParam | Anthropic.ImageBlockParam> = [];
      for (const img of options.images ?? []) {
        content.push({
          type: 'image',
          source: { type: 'base64', media_type: img.mediaType, data: img.base64Data },
        });
      }
      const retrySuffix =
        attempt > 0 ? '\n\nReturn ONLY a valid JSON object matching the schema. No other text, no markdown fences.' : '';
      content.push({ type: 'text', text: options.userPrompt + retrySuffix });

      const response = await withTimeout(
        getClient().messages.create({
          model: env.ANTHROPIC_MODEL,
          max_tokens: options.maxTokens ?? 1024,
          system: `${SYSTEM_SAFETY_PREAMBLE}\n\n${options.systemPrompt ?? ''}`,
          messages: [{ role: 'user', content }],
        }),
        timeoutMs,
      );

      const textBlock = response.content.find(
        (b): b is Anthropic.TextBlock => b.type === 'text',
      );
      if (!textBlock) throw new LlmInvalidResponseError('No text block in Anthropic response');

      const jsonText = extractJson(textBlock.text);
      let parsed: unknown;
      try {
        parsed = JSON.parse(jsonText);
      } catch (parseErr) {
        throw new LlmInvalidResponseError(`Response was not valid JSON: ${String(parseErr)}`);
      }
      const validated = options.schema.safeParse(parsed);
      if (!validated.success) {
        throw new LlmInvalidResponseError(`Schema validation failed: ${validated.error.message}`);
      }
      return validated.data;
    } catch (err) {
      lastError = err;
      logger.warn({ err: String(err), attempt }, 'Anthropic call failed');
    }
  }
  throw new LlmUnavailableError(
    `Anthropic call failed after ${maxRetries + 1} attempt(s): ${String(lastError)}`,
  );
}

function extractJson(text: string): string {
  const fencedMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fencedMatch?.[1]) return fencedMatch[1].trim();
  const firstBrace = text.indexOf('{');
  const lastBrace = text.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
    return text.slice(firstBrace, lastBrace + 1);
  }
  return text.trim();
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timeoutHandle: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timeoutHandle = setTimeout(
      () => reject(new LlmUnavailableError(`Anthropic call timed out after ${ms}ms`)),
      ms,
    );
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timeoutHandle!);
  }
}
