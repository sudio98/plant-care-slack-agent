import { describe, it, expect, vi } from 'vitest';

// Force every LLM call to fail so tests exercise the deterministic fallback
// path instead of making real network calls to Anthropic (spec Section 19
// test 20: "LLM API failure" — the app must keep working).
vi.mock('@/llm/anthropicClient', async () => {
  const actual = await vi.importActual<typeof import('@/llm/anthropicClient')>('@/llm/anthropicClient');
  return {
    ...actual,
    callForJson: vi.fn().mockRejectedValue(new actual.LlmUnavailableError('mocked unavailable')),
  };
});

const { openOrReuseHealthCase, runHealthAssessment, buildHealthAssessmentContext, recordFollowUpOutcome } = await import(
  '@/services/healthCaseService'
);
const { prisma } = await import('@/db/client');
const { createTestPlant } = await import('./helpers/createTestPlant');

describe('healthCaseService', () => {
  it('opens a new health case and falls back to the deterministic template when the LLM is unavailable', async () => {
    const plant = await createTestPlant();
    const { healthCase, reused } = await openOrReuseHealthCase({
      plantId: plant.id,
      openedBySlackId: 'U_TEST',
      entryPoint: 'slash_command',
    });
    expect(reused).toBe(false);

    const context = await buildHealthAssessmentContext(plant.id, { userReportedSymptoms: 'leaves are yellow' });
    const { result, usedFallback } = await runHealthAssessment({ healthCaseId: healthCase.id, context, actorSlackId: 'U_TEST' });

    expect(usedFallback).toBe(true);
    expect(result.confidence).toBe('LOW');
    expect(result.professionalHelpRecommended).toBe(false);
  });

  it('reuses an already-open case instead of opening a duplicate', async () => {
    const plant = await createTestPlant();
    const { healthCase: first } = await openOrReuseHealthCase({ plantId: plant.id, openedBySlackId: 'U_TEST', entryPoint: 'slash_command' });
    const { healthCase: second, reused } = await openOrReuseHealthCase({ plantId: plant.id, openedBySlackId: 'U_TEST', entryPoint: 'button' });

    expect(reused).toBe(true);
    expect(second.id).toBe(first.id);
  });

  // Case 27: a resolved health case is not repeatedly reopened for the same recurring condition
  it('does not reopen a resolved case — a fresh openOrReuse call creates a new one instead', async () => {
    const plant = await createTestPlant();
    const { healthCase } = await openOrReuseHealthCase({ plantId: plant.id, openedBySlackId: 'U_TEST', entryPoint: 'slash_command' });
    await recordFollowUpOutcome(healthCase.id, 'improving', 'U_TEST');

    const resolved = await prisma.healthCase.findUniqueOrThrow({ where: { id: healthCase.id } });
    expect(resolved.status).toBe('RESOLVED');

    const { healthCase: next, reused } = await openOrReuseHealthCase({ plantId: plant.id, openedBySlackId: 'U_TEST', entryPoint: 'slash_command' });
    expect(reused).toBe(false);
    expect(next.id).not.toBe(healthCase.id);
  });

  it('escalates on a worsening follow-up outcome', async () => {
    const plant = await createTestPlant();
    const { healthCase } = await openOrReuseHealthCase({ plantId: plant.id, openedBySlackId: 'U_TEST', entryPoint: 'slash_command' });
    await recordFollowUpOutcome(healthCase.id, 'worsening', 'U_TEST');

    const updated = await prisma.healthCase.findUniqueOrThrow({ where: { id: healthCase.id } });
    expect(updated.status).toBe('ESCALATED');
  });
});
