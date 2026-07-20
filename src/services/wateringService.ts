import { prisma } from '@/db/client';
import { recordAuditLog } from '@/services/auditLogService';
import { resolveOpenNotifications } from '@/services/notificationDedupService';
import { evaluatePlantStatus } from '@/services/statusService';
import type { PlantStatusResult } from '@/domain/types';

export interface RecordWateringInput {
  plantId: string;
  wateredAt: Date;
  amountMl: number | null;
  amountApprox: string | null;
  wateredUntilDrainage: boolean;
  drainageObserved: 'NONE' | 'SOME' | 'FULL' | 'UNKNOWN';
  waterLeftInSaucer: boolean;
  note: string | null;
  recordedBySlackId: string;
  source: 'slack_command' | 'slack_modal' | 'admin' | 'seed';
  /** Slack retries interaction delivery; this prevents a retried request from double-recording. */
  idempotencyKey?: string;
}

export interface RecordWateringResult {
  statusResult: PlantStatusResult;
  wasIdempotentReplay: boolean;
}

export async function recordWatering(input: RecordWateringInput): Promise<RecordWateringResult> {
  if (input.idempotencyKey) {
    const existing = await prisma.wateringEvent.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
    });
    if (existing) {
      return { statusResult: await evaluatePlantStatus(input.plantId, new Date()), wasIdempotentReplay: true };
    }
  }

  const created = await prisma.wateringEvent.create({
    data: {
      plantId: input.plantId,
      wateredAt: input.wateredAt,
      amountMl: input.amountMl,
      amountApprox: input.amountApprox,
      wateredUntilDrainage: input.wateredUntilDrainage,
      drainageObserved: input.drainageObserved,
      waterLeftInSaucer: input.waterLeftInSaucer,
      note: input.note,
      recordedBySlackId: input.recordedBySlackId,
      source: input.source,
      idempotencyKey: input.idempotencyKey,
    },
  });

  // The watering event itself answers any open soil/watering/wet-soil trigger.
  await resolveOpenNotifications(input.plantId, ['SOIL_CHECK', 'WATERING_GUIDANCE', 'WET_SOIL_WARNING']);

  await recordAuditLog({
    plantId: input.plantId,
    actor: input.recordedBySlackId,
    action: 'watering_recorded',
    source: input.source === 'seed' ? 'admin' : input.source,
    afterValue: created,
  });

  const statusResult = await evaluatePlantStatus(input.plantId, new Date());
  return { statusResult, wasIdempotentReplay: false };
}

export interface CorrectWateringEventInput {
  wateringEventId: string;
  amountMl?: number | null;
  amountApprox?: string | null;
  wateredAt?: Date;
  note?: string | null;
  correctedBySlackId: string;
}

/**
 * Corrects a previously-recorded watering event (e.g. the wrong amount was
 * typed in). This updates the existing row in place rather than creating a
 * second event, and writes a before/after audit entry so the correction
 * itself is traceable — matching "user corrects an incorrect watering record"
 * (spec Section 19 test 15) without silently duplicating history.
 */
export async function correctWateringEvent(input: CorrectWateringEventInput): Promise<PlantStatusResult> {
  const before = await prisma.wateringEvent.findUniqueOrThrow({ where: { id: input.wateringEventId } });

  const updated = await prisma.wateringEvent.update({
    where: { id: input.wateringEventId },
    data: {
      amountMl: input.amountMl !== undefined ? input.amountMl : undefined,
      amountApprox: input.amountApprox !== undefined ? input.amountApprox : undefined,
      wateredAt: input.wateredAt ?? undefined,
      note: input.note !== undefined ? input.note : undefined,
    },
  });

  await recordAuditLog({
    plantId: before.plantId,
    actor: input.correctedBySlackId,
    action: 'watering_record_corrected',
    source: 'admin',
    beforeValue: before,
    afterValue: updated,
  });

  return evaluatePlantStatus(before.plantId, new Date());
}
