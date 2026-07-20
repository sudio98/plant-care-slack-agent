import { prisma } from '@/db/client';
import { calculatePlantStatus } from '@/domain/decisionEngine';
import { toPlantProfileInput } from '@/services/plantRegistryService';
import { getAppSettings } from '@/config/settings';
import type {
  EnvironmentalReadingInput,
  HealthObservationInput,
  PlantStatusResult,
  SoilObservationInput,
  WateringEventInput,
} from '@/domain/types';

const HISTORY_LOOKBACK_DAYS = 120;

/**
 * Loads a plant's full care history from the DB, converts it to the pure
 * domain shapes, and calls the deterministic decision engine. This is the only
 * place that wires the DB to `calculatePlantStatus` — the engine itself never
 * touches Prisma (DESIGN.md Section 6/8).
 */
export async function evaluatePlantStatus(plantId: string, currentDate: Date): Promise<PlantStatusResult> {
  const settings = await getAppSettings();
  const sinceDate = new Date(currentDate.getTime() - HISTORY_LOOKBACK_DAYS * 24 * 60 * 60 * 1000);

  const [plant, wateringRows, soilRows, healthRows, envRows] = await Promise.all([
    toPlantProfileInput(plantId),
    prisma.wateringEvent.findMany({ where: { plantId, wateredAt: { gte: sinceDate } } }),
    prisma.soilObservation.findMany({ where: { plantId, observedAt: { gte: sinceDate } } }),
    prisma.healthObservation.findMany({ where: { plantId, observedAt: { gte: sinceDate } } }),
    prisma.environmentalReading.findMany({ where: { plantId, recordedAt: { gte: sinceDate } } }),
  ]);

  const wateringHistory: WateringEventInput[] = wateringRows.map((w) => ({
    wateredAt: w.wateredAt,
    amountMl: w.amountMl,
  }));
  const soilObservations: SoilObservationInput[] = soilRows.map((s) => ({
    observedAt: s.observedAt,
    condition: s.condition as SoilObservationInput['condition'],
  }));
  const healthObservations: HealthObservationInput[] = healthRows.map((h) => ({
    observedAt: h.observedAt,
    severity: h.severity as HealthObservationInput['severity'],
  }));
  const environmentalData: EnvironmentalReadingInput[] = envRows.map((e) => ({
    recordedAt: e.recordedAt,
    readingType: e.readingType,
    value: e.value,
    unit: e.unit,
  }));

  const result = calculatePlantStatus({
    plant,
    wateringHistory,
    soilObservations,
    healthObservations,
    environmentalData,
    currentDate,
    officeTimezone: settings.officeTimezone,
  });

  await prisma.plant.update({
    where: { id: plantId },
    data: {
      currentStatus: result.status,
      currentConfidence: result.confidence,
      currentWarning: result.warnings[0] ?? null,
      followUpDate: result.followUpDate ? new Date(result.followUpDate) : null,
    },
  });

  return result;
}

export async function evaluateAllActivePlants(currentDate: Date): Promise<Map<string, PlantStatusResult | Error>> {
  const plants = await prisma.plant.findMany({ where: { isActive: true }, select: { id: true } });
  const results = new Map<string, PlantStatusResult | Error>();

  // Each plant is evaluated independently and failures are caught per-plant so
  // one throwing plant never blocks the rest of the tick (spec Section 19 test 30).
  await Promise.all(
    plants.map(async (p) => {
      try {
        results.set(p.id, await evaluatePlantStatus(p.id, currentDate));
      } catch (err) {
        results.set(p.id, err instanceof Error ? err : new Error(String(err)));
      }
    }),
  );

  return results;
}
