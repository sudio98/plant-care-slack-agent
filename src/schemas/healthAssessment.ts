import { z } from 'zod';

const likelihoodSchema = z.enum(['LOW', 'MEDIUM', 'HIGH']);

const possibleCauseSchema = z.object({
  cause: z.string().min(1),
  likelihood: likelihoodSchema,
  supportingEvidence: z.array(z.string()).max(6),
  contradictingEvidence: z.array(z.string()).max(6),
});

/**
 * Mirrors the HealthAssessment JSON contract from DESIGN.md Section 7 / the
 * original spec Section 11. Every LLM health-triage response is validated
 * against this before being shown in Slack or written to HealthAssessment.
 */
export const healthAssessmentSchema = z.object({
  plantId: z.string().min(1),
  severity: z.enum(['LOW', 'MODERATE', 'HIGH', 'UNKNOWN']),
  summary: z.string().min(1).max(600),
  visibleSymptoms: z.array(z.string()).max(10),
  possibleCauses: z.array(possibleCauseSchema).max(6),
  questions: z.array(z.string()).max(6),
  immediateActions: z.array(z.string()).max(8),
  avoidActions: z.array(z.string()).max(8),
  warningSigns: z.array(z.string()).max(8),
  followUpDate: z.string().nullable(),
  confidence: z.enum(['LOW', 'MEDIUM', 'HIGH']),
  professionalHelpRecommended: z.boolean(),
  professionalHelpReason: z.string().nullable(),
});

export type HealthAssessmentResult = z.infer<typeof healthAssessmentSchema>;

/**
 * Escalation criteria (spec Section 11) checked in code, not left to the LLM's
 * discretion alone — if any of these patterns match symptoms/causes, the
 * caller forces professionalHelpRecommended and an URGENT_REVIEW notification
 * regardless of what the model returned for that field. Patterns allow a
 * short word gap (".{0,20}") so natural phrasing like "stem looks soft and
 * collapsing" matches without requiring the exact phrase "soft stem".
 */
export const HARD_ESCALATION_PATTERNS: RegExp[] = [
  /\bstem\b.{0,20}\b(soft|mushy|collaps\w*)\b/i,
  /\b(soft|mushy|collaps\w*)\b.{0,20}\bstem\b/i,
  /\broots?\b.{0,30}\b(black|mushy|foul)\b/i,
  /\b(black|mushy|foul)\b.{0,30}\broots?\b/i,
  /foul[- ]smelling/i,
  /severe(ly)?\b.{0,20}\bpest/i,
  /rapid(ly)?\b.{0,20}\bdeclin\w*/i,
];

export function requiresHardEscalation(assessment: HealthAssessmentResult): boolean {
  const haystack = [
    assessment.summary,
    ...assessment.visibleSymptoms,
    ...assessment.possibleCauses.flatMap((c) => [c.cause, ...c.supportingEvidence]),
  ].join(' ');
  return HARD_ESCALATION_PATTERNS.some((pattern) => pattern.test(haystack));
}
