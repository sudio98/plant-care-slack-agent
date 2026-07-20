import { prisma } from '@/db/client';
import type {
  CareProfile,
  IdentificationConfidence,
  PlantCategory,
  PlantProfileInput,
  PotProfileInput,
  SeasonalMode,
} from '@/domain/types';
import { recordAuditLog } from '@/services/auditLogService';

export class PlantNotFoundError extends Error {
  constructor(nameOrId: string) {
    super(`No plant found matching "${nameOrId}"`);
  }
}

export class AmbiguousPlantNameError extends Error {
  constructor(
    public readonly nameOrId: string,
    public readonly matches: { id: string; displayName: string }[],
  ) {
    super(`Multiple plants match "${nameOrId}": ${matches.map((m) => m.displayName).join(', ')}`);
  }
}

/**
 * Resolves a user-typed plant name (from a slash command or mention) to a
 * single plant, tolerating case and partial matches. Throws a typed error on
 * zero or multiple matches so callers can prompt the user rather than guess.
 */
export async function findPlantByNameOrId(nameOrId: string) {
  const trimmed = nameOrId.trim();
  const byId = await prisma.plant.findUnique({ where: { id: trimmed } });
  if (byId) return byId;

  const candidates = await prisma.plant.findMany({
    where: { isActive: true, displayName: { contains: trimmed } },
  });

  if (candidates.length === 0) throw new PlantNotFoundError(nameOrId);
  if (candidates.length === 1) return candidates[0]!;

  const exact = candidates.find((c) => c.displayName.toLowerCase() === trimmed.toLowerCase());
  if (exact) return exact;

  throw new AmbiguousPlantNameError(
    nameOrId,
    candidates.map((c) => ({ id: c.id, displayName: c.displayName })),
  );
}

export async function findPlantByLocation(locationQuery: string) {
  const trimmed = locationQuery.trim();
  const candidates = await prisma.plant.findMany({
    where: { isActive: true, location: { contains: trimmed } },
  });
  if (candidates.length === 0) throw new PlantNotFoundError(locationQuery);
  if (candidates.length > 1) {
    throw new AmbiguousPlantNameError(
      locationQuery,
      candidates.map((c) => ({ id: c.id, displayName: c.displayName })),
    );
  }
  return candidates[0]!;
}

export async function listActivePlants() {
  return prisma.plant.findMany({ where: { isActive: true }, orderBy: { displayName: 'asc' } });
}

/**
 * Assembles the pure-domain PlantProfileInput the decision engine needs, from
 * the plant's Prisma rows. This is the ONLY place that bridges DB shape to
 * domain shape, so the engine itself stays fully DB-agnostic and unit-testable.
 */
export async function toPlantProfileInput(plantId: string): Promise<PlantProfileInput> {
  const plant = await prisma.plant.findUniqueOrThrow({
    where: { id: plantId },
    include: { identification: true, potProfile: true },
  });

  const openHealthCases = await prisma.healthCase.findMany({
    where: { plantId, status: { notIn: ['RESOLVED'] } },
    include: { assessments: { orderBy: { createdAt: 'desc' }, take: 1 } },
  });
  const hasOpenUrgentHealthCase = openHealthCases.some((hc) => {
    if (hc.status === 'ESCALATED') return true;
    const latest = hc.assessments[0];
    return latest?.severity === 'HIGH' || latest?.professionalHelpRecommended === true;
  });

  const activeSnooze = await prisma.snooze.findFirst({
    where: { plantId, snoozedUntil: { gt: new Date() } },
    orderBy: { snoozedUntil: 'desc' },
  });

  const lastNotification = await prisma.notification.findFirst({
    where: { plantId, status: { in: ['PENDING', 'DELIVERED'] } },
    orderBy: { createdAt: 'desc' },
  });

  const careProfile: CareProfile = {
    soilCheckWindowMinDays: plant.soilCheckWindowMinDays,
    soilCheckWindowMaxDays: plant.soilCheckWindowMaxDays,
    soilCheckDepth: plant.soilCheckDepth,
    waterOnlyIfCondition: plant.waterOnlyIfCondition,
    specialWarning: plant.specialWarning,
    overwateringRisk: plant.overwateringRisk,
  };

  const potProfile: PotProfileInput = {
    diameterCm: plant.potProfile?.diameterCm ?? null,
    depthCm: plant.potProfile?.depthCm ?? null,
    potMaterial: plant.potProfile?.potMaterial ?? null,
    potType: plant.potProfile?.potType ?? null,
    hasDrainageHole: plant.potProfile?.hasDrainageHole ?? null,
    hiddenNurseryPot: plant.potProfile?.hiddenNurseryPot ?? null,
    hasSaucerOrCachepot: plant.potProfile?.hasSaucerOrCachepot ?? null,
    soilType: plant.potProfile?.soilType ?? null,
    estimatedLightLevel: plant.potProfile?.estimatedLightLevel ?? null,
    heatingOrAcExposure: plant.potProfile?.heatingOrAcExposure ?? null,
    directSunExposure: plant.potProfile?.directSunExposure ?? null,
  };

  return {
    id: plant.id,
    displayName: plant.displayName,
    category: plant.category as PlantCategory,
    identificationConfidence: (plant.identification?.identificationConfidence ??
      'LOW') as IdentificationConfidence,
    identificationConfirmed: plant.identification?.userConfirmed ?? false,
    careProfile,
    potProfile,
    seasonalAdjustmentMode: plant.seasonalAdjustmentMode as SeasonalMode,
    snoozeUntil: activeSnooze?.snoozedUntil ?? null,
    hasOpenUrgentHealthCase,
    lastNotificationDuplicateKey: lastNotification?.duplicateKey ?? null,
    lastNotificationStatus: (lastNotification?.status as PlantProfileInput['lastNotificationStatus']) ?? null,
  };
}

export interface IdentificationCorrectionInput {
  confirmedCommonName?: string;
  confirmedScientificName?: string;
  confirmedCultivar?: string | null;
}

/**
 * The ONLY code path allowed to set userConfirmed=true. Always requires an
 * explicit admin actor and writes an audit log — the LLM has no access to this
 * function (DESIGN.md Section 3: "Never treat a proposed identification as
 * confirmed unless a user confirms it").
 */
export async function confirmPlantIdentification(
  plantId: string,
  adminSlackId: string,
  correction: IdentificationCorrectionInput,
) {
  const before = await prisma.plantIdentification.findUnique({ where: { plantId } });
  const updated = await prisma.plantIdentification.update({
    where: { plantId },
    data: {
      confirmedCommonName: correction.confirmedCommonName ?? before?.proposedCommonName,
      confirmedScientificName: correction.confirmedScientificName ?? before?.proposedScientificName,
      confirmedCultivar:
        correction.confirmedCultivar !== undefined ? correction.confirmedCultivar : before?.proposedCultivar,
      userConfirmed: true,
      confirmedBy: adminSlackId,
      confirmedAt: new Date(),
    },
  });

  await recordAuditLog({
    plantId,
    actor: adminSlackId,
    action: 'identification_corrected',
    source: 'admin',
    beforeValue: before,
    afterValue: updated,
  });

  return updated;
}
