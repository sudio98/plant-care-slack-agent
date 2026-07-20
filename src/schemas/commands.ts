import { z } from 'zod';

export const soilConditionSchema = z.enum(['dry', 'slightly-damp', 'damp', 'wet']);
export type SoilConditionInput = z.infer<typeof soilConditionSchema>;

export interface ParsedWateringAmount {
  amountMl: number | null;
  amountApprox: string | null;
  wateredUntilDrainage: boolean;
}

/**
 * Parses the free-text tail of `/watered <plant> [amount]`. Accepts an exact
 * "400ml"/"400 ml" figure, the phrase "until drainage", or nothing at all —
 * never invents a number when the user didn't give one (spec Section 7).
 */
export function parseWateringAmount(raw: string | undefined): ParsedWateringAmount {
  const text = (raw ?? '').trim().toLowerCase();
  if (!text) {
    return { amountMl: null, amountApprox: null, wateredUntilDrainage: false };
  }
  if (text.includes('until drainage') || text.includes('until it drains')) {
    return { amountMl: null, amountApprox: raw?.trim() ?? null, wateredUntilDrainage: true };
  }
  const exactMatch = text.match(/(\d+(?:\.\d+)?)\s*(ml|milliliters?|millilitres?)\b/);
  if (exactMatch?.[1]) {
    return { amountMl: Math.round(Number(exactMatch[1])), amountApprox: null, wateredUntilDrainage: false };
  }
  const bareNumberMatch = text.match(/^(\d+(?:\.\d+)?)$/);
  if (bareNumberMatch?.[1]) {
    return { amountMl: Math.round(Number(bareNumberMatch[1])), amountApprox: null, wateredUntilDrainage: false };
  }
  // Free-form approximate description (e.g. "a mugful", "small amount") — kept
  // verbatim as amountApprox rather than coerced into a fabricated number.
  return { amountMl: null, amountApprox: raw?.trim() ?? null, wateredUntilDrainage: false };
}

export const snoozeCommandSchema = z.object({
  plantName: z.string().min(1, 'Plant name is required'),
  days: z.coerce.number().int().min(1).max(90),
});

export const soilCommandSchema = z.object({
  plantName: z.string().min(1, 'Plant name is required'),
  condition: soilConditionSchema,
});

export const plantNoteCommandSchema = z.object({
  plantName: z.string().min(1, 'Plant name is required'),
  note: z.string().min(1).max(2000),
});

export const wateringModalSubmissionSchema = z.object({
  plantId: z.string().min(1),
  wateredAt: z.string().datetime().or(z.string().min(1)),
  amountMl: z.coerce.number().int().positive().nullable(),
  wateredUntilDrainage: z.boolean(),
  drainageObserved: z.enum(['NONE', 'SOME', 'FULL', 'UNKNOWN']),
  waterLeftInSaucer: z.boolean(),
  note: z.string().max(2000).nullable(),
});
export type WateringModalSubmission = z.infer<typeof wateringModalSubmissionSchema>;
