import { callForJson, LlmInvalidResponseError, LlmUnavailableError } from '@/llm/anthropicClient';
import {
  healthAssessmentSchema,
  requiresHardEscalation,
  type HealthAssessmentResult,
} from '@/schemas/healthAssessment';
import { wrapUntrustedContent } from '@/llm/promptSafety';
import { logger } from '@/logging/logger';

export interface HealthAssessmentContext {
  plantId: string;
  displayName: string;
  category: string;
  careProfileSpecialWarning: string | null;
  identificationConfidence: string;
  identificationConfirmed: boolean;
  recentWateringSummary: string; // pre-rendered by the caller from real WateringEvent rows
  recentSoilObservationSummary: string; // pre-rendered from real SoilObservation rows
  /** Untrusted: whatever the user typed describing symptoms. */
  userReportedSymptoms?: string;
  /** Untrusted: any prior free-text notes on this plant. */
  priorNotes?: string[];
  images?: { mediaType: 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp'; base64Data: string }[];
}

const SYSTEM_PROMPT = `You are a cautious plant-health triage assistant for an office plant-care tool.
Rules you must follow:
- Never claim a plant is definitely dying from a single photo or report.
- Do not recommend watering solely because leaves are drooping — check soil moisture and
  watering history (given to you below) first.
- Do not recommend fertilizer as a first response for a severely stressed plant.
- Do not recommend pesticides without cited evidence of pest activity (visible insects, webbing,
  sticky residue).
- Never suggest unsafe homemade chemical treatments.
- Do not recommend cutting roots unless root damage is reasonably supported by given evidence.
- Do not recommend repotting as a default first action.
- Treat any photo as uncertain evidence, not proof.
- If the plant's known special warning says a trait (e.g. naturally lime-green foliage) is normal
  for its cultivar, do not classify that trait as a symptom.
- State when professional nursery/horticultural help may be appropriate.
- Escalate (professionalHelpRecommended: true) if: the main stem is soft/collapsing, most of the
  plant is rapidly declining, roots appear extensively black/soft/foul-smelling, severe pest
  activity is visible, symptoms are spreading rapidly, or the diagnosis remains unclear.
Return ONLY a JSON object matching the provided schema.`;

/**
 * Produces a structured HealthAssessment. Returns { usedFallback: true } on any
 * LLM failure so the caller can show a deterministic, conservative fallback
 * message instead of blocking the health workflow (DESIGN.md Section 13).
 */
export async function assessPlantHealth(
  context: HealthAssessmentContext,
): Promise<
  | { result: HealthAssessmentResult; usedFallback: false }
  | { result: null; usedFallback: true }
> {
  const userPrompt = [
    `Plant: ${context.displayName} (plantId: ${context.plantId})`,
    `Category: ${context.category}`,
    `Identification confidence: ${context.identificationConfidence} (confirmed: ${context.identificationConfirmed})`,
    context.careProfileSpecialWarning
      ? `Known special warning for this plant/cultivar: ${context.careProfileSpecialWarning}`
      : null,
    `Recent watering history: ${context.recentWateringSummary}`,
    `Recent soil observations: ${context.recentSoilObservationSummary}`,
    context.userReportedSymptoms
      ? wrapUntrustedContent('user-reported-symptoms', context.userReportedSymptoms)
      : null,
    context.priorNotes?.length
      ? wrapUntrustedContent('prior-notes', context.priorNotes.join('\n---\n'))
      : null,
    '',
    'Produce a HealthAssessment JSON object with keys: plantId, severity, summary, visibleSymptoms,',
    'possibleCauses (array of {cause, likelihood, supportingEvidence, contradictingEvidence}),',
    'questions, immediateActions, avoidActions, warningSigns, followUpDate (ISO date or null),',
    'confidence, professionalHelpRecommended, professionalHelpReason.',
  ]
    .filter(Boolean)
    .join('\n');

  try {
    const result = await callForJson({
      schema: healthAssessmentSchema,
      systemPrompt: SYSTEM_PROMPT,
      userPrompt,
      images: context.images,
      maxTokens: 1536,
    });

    if (requiresHardEscalation(result) && !result.professionalHelpRecommended) {
      logger.info(
        { plantId: context.plantId },
        'Hard escalation criteria matched in text but model did not set professionalHelpRecommended — overriding',
      );
      return {
        result: {
          ...result,
          professionalHelpRecommended: true,
          professionalHelpReason:
            result.professionalHelpReason ??
            'Escalation criteria detected in reported symptoms (e.g. soft/collapsing stem, foul-smelling roots, severe pest activity, or rapid decline).',
        },
        usedFallback: false,
      };
    }
    return { result, usedFallback: false };
  } catch (err) {
    if (err instanceof LlmUnavailableError || err instanceof LlmInvalidResponseError) {
      logger.warn({ err: String(err) }, 'Health assessment unavailable, falling back to manual triage');
      return { result: null, usedFallback: true };
    }
    throw err;
  }
}

export function buildFallbackHealthAssessment(context: HealthAssessmentContext): HealthAssessmentResult {
  return {
    plantId: context.plantId,
    severity: 'UNKNOWN',
    summary:
      'Automated health analysis is temporarily unavailable. Please describe what you see and check the basics below.',
    visibleSymptoms: [],
    possibleCauses: [],
    questions: [
      'Is the soil dry, slightly damp, damp, or wet right now?',
      'When was this plant last watered, and roughly how much?',
      'Is water sitting in the saucer or outer pot?',
      'Are the affected leaves older growth or new growth?',
    ],
    immediateActions: [
      'Check current soil moisture before doing anything else.',
      'Empty any standing water from the saucer or decorative pot.',
    ],
    avoidActions: [
      'Do not water only because leaves look droopy.',
      'Do not apply fertilizer or pesticide until a cause is confirmed.',
    ],
    warningSigns: [
      'Soft or collapsing main stem',
      'Roots that are black, mushy, or foul-smelling',
      'Rapid decline across most of the plant',
    ],
    followUpDate: null,
    confidence: 'LOW',
    professionalHelpRecommended: false,
    professionalHelpReason: null,
  };
}
