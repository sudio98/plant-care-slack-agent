import { prisma } from '@/db/client';
import { recordAuditLog } from '@/services/auditLogService';
import {
  assessPlantHealth,
  buildFallbackHealthAssessment,
  type HealthAssessmentContext,
} from '@/llm/healthAssessment';
import type { HealthAssessmentResult } from '@/schemas/healthAssessment';

/**
 * Assembles a HealthAssessmentContext from real DB rows only — watering and
 * soil summaries are rendered from actual WateringEvent/SoilObservation rows,
 * never fabricated, per "the LLM must not invent watering events / history".
 */
export async function buildHealthAssessmentContext(
  plantId: string,
  options: {
    userReportedSymptoms?: string;
    images?: { mediaType: 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp'; base64Data: string }[];
  } = {},
): Promise<HealthAssessmentContext> {
  const plant = await prisma.plant.findUniqueOrThrow({
    where: { id: plantId },
    include: { identification: true },
  });
  const recentWatering = await prisma.wateringEvent.findMany({
    where: { plantId },
    orderBy: { wateredAt: 'desc' },
    take: 3,
  });
  const recentSoil = await prisma.soilObservation.findMany({
    where: { plantId },
    orderBy: { observedAt: 'desc' },
    take: 3,
  });
  const priorNotes = await prisma.healthObservation.findMany({
    where: { plantId, source: 'user_report' },
    orderBy: { observedAt: 'desc' },
    take: 5,
  });

  return {
    plantId,
    displayName: plant.displayName,
    category: plant.category,
    careProfileSpecialWarning: plant.specialWarning,
    identificationConfidence: plant.identification?.identificationConfidence ?? 'LOW',
    identificationConfirmed: plant.identification?.userConfirmed ?? false,
    recentWateringSummary:
      recentWatering.length === 0
        ? 'No watering events on file.'
        : recentWatering
            .map((w) => `${w.wateredAt.toISOString().slice(0, 10)}: ${w.amountMl ? `${w.amountMl}mL` : w.amountApprox ?? 'amount unknown'}`)
            .join('; '),
    recentSoilObservationSummary:
      recentSoil.length === 0
        ? 'No soil observations on file.'
        : recentSoil.map((s) => `${s.observedAt.toISOString().slice(0, 10)}: ${s.condition}`).join('; '),
    userReportedSymptoms: options.userReportedSymptoms,
    priorNotes: priorNotes.map((n) => n.observation),
    images: options.images,
  };
}

export interface OpenHealthCaseInput {
  plantId: string;
  openedBySlackId: string;
  entryPoint: 'slash_command' | 'button' | 'mention' | 'photo_upload';
  slackChannelId?: string;
  slackThreadTs?: string;
}

/**
 * Opens a new HealthCase, UNLESS one is already open for this plant — health
 * cases follow the same "don't reopen for a recurring condition" rule as
 * notification dedup (DESIGN.md Section 7). Returns the existing open case if
 * found, with `reused: true`, so callers can route the user into the existing
 * conversation instead of starting a duplicate.
 */
export async function openOrReuseHealthCase(
  input: OpenHealthCaseInput,
): Promise<{ healthCase: Awaited<ReturnType<typeof createCase>>; reused: boolean }> {
  const existing = await prisma.healthCase.findFirst({
    where: { plantId: input.plantId, status: { notIn: ['RESOLVED'] } },
    orderBy: { createdAt: 'desc' },
  });
  if (existing) return { healthCase: existing, reused: true };

  const created = await createCase(input);
  return { healthCase: created, reused: false };
}

async function createCase(input: OpenHealthCaseInput) {
  const created = await prisma.healthCase.create({
    data: {
      plantId: input.plantId,
      openedBySlackId: input.openedBySlackId,
      entryPoint: input.entryPoint,
      slackChannelId: input.slackChannelId,
      slackThreadTs: input.slackThreadTs,
      status: 'INFO_GATHERING',
    },
  });
  await recordAuditLog({
    plantId: input.plantId,
    actor: input.openedBySlackId,
    action: 'health_case_opened',
    source: input.entryPoint === 'button' ? 'slack_action' : input.entryPoint === 'slash_command' ? 'slack_command' : 'slack_event',
    afterValue: created,
  });
  return created;
}

export interface RunAssessmentInput {
  healthCaseId: string;
  context: HealthAssessmentContext;
  actorSlackId: string;
}

/**
 * Runs (or falls back on) the LLM health assessment, persists a HealthAssessment
 * row, and advances the case to ASSESSED. Escalation criteria detected by
 * requiresHardEscalation (checked inside assessPlantHealth) move the case to
 * ESCALATED instead, which is what lets the notification layer bypass snooze.
 */
export async function runHealthAssessment(input: RunAssessmentInput) {
  const outcome = await assessPlantHealth(input.context);
  const result: HealthAssessmentResult = outcome.usedFallback
    ? buildFallbackHealthAssessment(input.context)
    : outcome.result;

  const created = await prisma.healthAssessment.create({
    data: {
      healthCaseId: input.healthCaseId,
      severity: result.severity,
      summary: result.summary,
      visibleSymptoms: JSON.stringify(result.visibleSymptoms),
      possibleCauses: JSON.stringify(result.possibleCauses),
      questions: JSON.stringify(result.questions),
      immediateActions: JSON.stringify(result.immediateActions),
      avoidActions: JSON.stringify(result.avoidActions),
      warningSigns: JSON.stringify(result.warningSigns),
      followUpDate: result.followUpDate ? new Date(result.followUpDate) : null,
      confidence: result.confidence,
      professionalHelpRecommended: result.professionalHelpRecommended,
      professionalHelpReason: result.professionalHelpReason,
      producedBy: outcome.usedFallback ? 'fallback_template' : 'llm',
    },
  });

  const nextStatus = result.professionalHelpRecommended ? 'ESCALATED' : 'ASSESSED';
  await prisma.healthCase.update({
    where: { id: input.healthCaseId },
    data: {
      status: nextStatus,
      followUpDate: result.followUpDate ? new Date(result.followUpDate) : null,
    },
  });

  if (result.followUpDate) {
    const healthCase = await prisma.healthCase.findUniqueOrThrow({ where: { id: input.healthCaseId } });
    await prisma.plant.update({
      where: { id: healthCase.plantId },
      data: { followUpDate: new Date(result.followUpDate) },
    });
  }

  await recordAuditLog({
    plantId: (await prisma.healthCase.findUniqueOrThrow({ where: { id: input.healthCaseId } })).plantId,
    actor: input.actorSlackId,
    action: 'health_assessment_recorded',
    source: 'slack_command',
    afterValue: created,
  });

  return { assessment: created, result, usedFallback: outcome.usedFallback, status: nextStatus };
}

export type FollowUpOutcome = 'improving' | 'worsening' | 'no_change';

export async function recordFollowUpOutcome(
  healthCaseId: string,
  outcome: FollowUpOutcome,
  actorSlackId: string,
) {
  const healthCase = await prisma.healthCase.findUniqueOrThrow({ where: { id: healthCaseId } });

  if (outcome === 'improving') {
    const updated = await prisma.healthCase.update({
      where: { id: healthCaseId },
      data: { status: 'RESOLVED', resolvedAt: new Date() },
    });
    await recordAuditLog({
      plantId: healthCase.plantId,
      actor: actorSlackId,
      action: 'health_case_resolved',
      source: 'slack_action',
      afterValue: updated,
    });
    return updated;
  }

  if (outcome === 'worsening') {
    const updated = await prisma.healthCase.update({
      where: { id: healthCaseId },
      data: { status: 'ESCALATED' },
    });
    await recordAuditLog({
      plantId: healthCase.plantId,
      actor: actorSlackId,
      action: 'health_case_escalated',
      source: 'slack_action',
      afterValue: updated,
    });
    return updated;
  }

  // no_change: stays open, back to gathering more info with a fresh follow-up date.
  const nextFollowUp = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);
  const updated = await prisma.healthCase.update({
    where: { id: healthCaseId },
    data: { status: 'INFO_GATHERING', followUpDate: nextFollowUp },
  });
  await recordAuditLog({
    plantId: healthCase.plantId,
    actor: actorSlackId,
    action: 'health_case_followup_extended',
    source: 'slack_action',
    afterValue: updated,
  });
  return updated;
}

export async function findDueFollowUps(currentDate: Date) {
  return prisma.healthCase.findMany({
    where: {
      status: { notIn: ['RESOLVED'] },
      followUpDate: { lte: currentDate },
    },
  });
}
