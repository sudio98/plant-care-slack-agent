import { prisma } from '@/db/client';
import { recordAuditLog } from '@/services/auditLogService';
import { resolveOpenNotifications } from '@/services/notificationDedupService';
import { evaluatePlantStatus } from '@/services/statusService';
import type { PlantStatusResult } from '@/domain/types';
import type { SoilConditionInput } from '@/schemas/commands';

export interface RecordSoilObservationInput {
  plantId: string;
  condition: SoilConditionInput;
  recordedBySlackId: string;
  source: 'slack_command' | 'slack_action' | 'admin';
}

/**
 * Records a soil-condition report. This is the ONLY thing that can turn a
 * `CHECK_SOIL` trigger into a watering recommendation or a "not yet" — the
 * decision engine never infers dryness from elapsed time alone (spec Section 6:
 * "A date alone must not prove that a plant needs water").
 */
export async function recordSoilObservation(input: RecordSoilObservationInput): Promise<PlantStatusResult> {
  const created = await prisma.soilObservation.create({
    data: {
      plantId: input.plantId,
      condition: input.condition,
      recordedBySlackId: input.recordedBySlackId,
      source: input.source,
    },
  });

  // Closes the open SOIL_CHECK trigger this observation answers. WATERING_GUIDANCE
  // is also cleared if one happened to be open, since the ground truth just changed.
  await resolveOpenNotifications(input.plantId, ['SOIL_CHECK', 'WATERING_GUIDANCE']);

  await recordAuditLog({
    plantId: input.plantId,
    actor: input.recordedBySlackId,
    action: 'soil_observation_recorded',
    source: input.source,
    afterValue: created,
  });

  return evaluatePlantStatus(input.plantId, new Date());
}
