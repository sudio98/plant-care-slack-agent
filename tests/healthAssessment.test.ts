import { describe, it, expect } from 'vitest';
import { healthAssessmentSchema, requiresHardEscalation, type HealthAssessmentResult } from '@/schemas/healthAssessment';

function makeAssessment(overrides: Partial<HealthAssessmentResult> = {}): HealthAssessmentResult {
  return {
    plantId: 'P05',
    severity: 'LOW',
    summary: 'A few leaf tips look dry.',
    visibleSymptoms: ['brown leaf tips'],
    possibleCauses: [
      { cause: 'Low humidity / heater proximity', likelihood: 'MEDIUM', supportingEvidence: ['near a heater'], contradictingEvidence: [] },
    ],
    questions: ['Is the soil dry, slightly damp, damp, or wet right now?'],
    immediateActions: ['Check current soil moisture before doing anything else.'],
    avoidActions: ['Do not fertilize until a cause is confirmed.'],
    warningSigns: ['Soft or collapsing main stem'],
    followUpDate: null,
    confidence: 'MEDIUM',
    professionalHelpRecommended: false,
    professionalHelpReason: null,
    ...overrides,
  };
}

describe('healthAssessmentSchema', () => {
  it('accepts a well-formed assessment', () => {
    expect(healthAssessmentSchema.safeParse(makeAssessment()).success).toBe(true);
  });

  // Case 21: LLM returns invalid JSON / an out-of-schema shape is rejected
  it('rejects a response missing required fields', () => {
    const missingPlantId: Partial<HealthAssessmentResult> = makeAssessment();
    delete missingPlantId.plantId;
    expect(healthAssessmentSchema.safeParse(missingPlantId).success).toBe(false);
  });

  it('rejects an invalid severity value', () => {
    const invalid = { ...makeAssessment(), severity: 'CRITICAL' };
    expect(healthAssessmentSchema.safeParse(invalid).success).toBe(false);
  });
});

describe('requiresHardEscalation', () => {
  // Case 16 / 17: a user reports serious symptoms ("is my plant dying?") —
  // hard escalation criteria are enforced in code, not left to model discretion.
  it('flags escalation when a collapsing stem is mentioned in the summary', () => {
    const assessment = makeAssessment({ summary: 'The main stem looks soft and collapsing at the base.' });
    expect(requiresHardEscalation(assessment)).toBe(true);
  });

  it('flags escalation when foul-smelling roots are cited as supporting evidence', () => {
    const assessment = makeAssessment({
      possibleCauses: [
        { cause: 'Root rot', likelihood: 'HIGH', supportingEvidence: ['foul-smelling roots visible at the base'], contradictingEvidence: [] },
      ],
    });
    expect(requiresHardEscalation(assessment)).toBe(true);
  });

  it('does not flag escalation for routine low-severity symptoms', () => {
    const assessment = makeAssessment();
    expect(requiresHardEscalation(assessment)).toBe(false);
  });
});
