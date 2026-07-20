import { callForJson, LlmInvalidResponseError, LlmUnavailableError } from '@/llm/anthropicClient';
import { photoIdentificationSchema, type PhotoIdentificationResult } from '@/schemas/identification';
import { wrapUntrustedContent } from '@/llm/promptSafety';
import { logger } from '@/logging/logger';

export interface IdentifyPlantInput {
  imageBase64: string;
  imageMediaType: 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp';
  /** Untrusted free text a user typed alongside the photo, if any (e.g. a caption). */
  userProvidedCaption?: string;
  /** Known context we DO trust because it comes from our own records, not the user's text. */
  knownDisplayName?: string;
  knownLocation?: string;
}

const SYSTEM_PROMPT = `You identify houseplants from a single photo for an office plant-care tool.
Photo identification is inherently probabilistic. You must:
- Never claim certainty beyond what the image supports.
- Use confidence HIGH only when the plant is unambiguous from common visual traits.
- Prefer MEDIUM or LOW when cultivar-level detail can't be confirmed from a photo.
- List concrete things that cannot be determined from a photo alone (pot drainage, soil type, etc).
- Distinguish cultivar-normal coloration (e.g. variegation, naturally lime/chartreuse foliage) from
  a health problem — do not report normal cultivar traits as visibleWarningSigns.
Return ONLY a JSON object matching the provided schema.`;

/**
 * Produces a PROPOSED identification only. The caller must store this under
 * PlantIdentification.proposed* and must never write it to confirmed* fields —
 * that only happens via an explicit /plant-admin action (DESIGN.md Section 5).
 */
export async function identifyPlantFromPhoto(
  input: IdentifyPlantInput,
): Promise<{ result: PhotoIdentificationResult; usedFallback: false } | { result: null; usedFallback: true }> {
  const contextLines = [
    input.knownDisplayName ? `This plant is registered in our system as: ${input.knownDisplayName}` : null,
    input.knownLocation ? `Its recorded office location is: ${input.knownLocation}` : null,
  ].filter(Boolean);

  const userPrompt = [
    'Analyze the attached plant photo and identify it.',
    ...contextLines,
    input.userProvidedCaption
      ? wrapUntrustedContent('photo-caption', input.userProvidedCaption)
      : null,
    '',
    'Respond with a JSON object with exactly these keys: proposedCommonName, proposedScientificName,',
    'proposedCultivar (string or null), category, identificationConfidence, alternativeIdentifications',
    '(array), visibleHealthObservations (array), visibleWarningSigns (array),',
    'cannotDetermineFromImage (array), recommendedConfirmationQuestions (array).',
  ]
    .filter(Boolean)
    .join('\n');

  try {
    const result = await callForJson({
      schema: photoIdentificationSchema,
      systemPrompt: SYSTEM_PROMPT,
      userPrompt,
      images: [{ mediaType: input.imageMediaType, base64Data: input.imageBase64 }],
      maxTokens: 1024,
    });
    return { result, usedFallback: false };
  } catch (err) {
    if (err instanceof LlmUnavailableError || err instanceof LlmInvalidResponseError) {
      logger.warn({ err: String(err) }, 'Photo identification unavailable, falling back to manual review');
      return { result: null, usedFallback: true };
    }
    throw err;
  }
}
