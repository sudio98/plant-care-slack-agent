import { computeEffectiveWindow } from '@/domain/seasonalAdjustment';
import { estimateWaterAmount } from '@/domain/wateringAmount';
import type {
  Confidence,
  EnvironmentalReadingInput,
  HealthObservationInput,
  NotificationType,
  PlantProfileInput,
  PlantStatusResult,
  Priority,
  SoilObservationInput,
  WateringEventInput,
} from '@/domain/types';

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const SOIL_OBSERVATION_FRESHNESS_DAYS = 3;
const CONFIDENCE_ORDER: Confidence[] = ['LOW', 'MEDIUM', 'HIGH'];

function daysBetween(from: Date, to: Date): number {
  return Math.floor((to.getTime() - from.getTime()) / MS_PER_DAY);
}

function isoDate(d: Date): string {
  const iso = d.toISOString();
  const part = iso.split('T')[0];
  return part ?? iso;
}

function addDays(d: Date, days: number): Date {
  return new Date(d.getTime() + days * MS_PER_DAY);
}

function downgradeConfidence(base: Confidence, steps: number): Confidence {
  const idx = Math.max(0, CONFIDENCE_ORDER.indexOf(base) - steps);
  return CONFIDENCE_ORDER[idx] ?? 'LOW';
}

function latestSoilObservation(
  observations: SoilObservationInput[],
  currentDate: Date,
): SoilObservationInput | null {
  const fresh = observations
    .filter((o) => daysBetween(o.observedAt, currentDate) <= SOIL_OBSERVATION_FRESHNESS_DAYS)
    .sort((a, b) => b.observedAt.getTime() - a.observedAt.getTime());
  return fresh[0] ?? null;
}

function isDryReading(condition: string): boolean {
  return condition === 'dry';
}

function isWetOrDamp(condition: string): boolean {
  return condition === 'damp' || condition === 'wet';
}

/**
 * True when soil has been reported damp/wet for longer than the plant's
 * expected dry-down window would predict — the trigger for SOIL_STILL_WET /
 * POSSIBLE_OVERWATERING. We look at observations since the last watering.
 */
function wetSoilPersistsTooLong(
  observationsSinceWatering: SoilObservationInput[],
  effectiveWindowStartDays: number,
  currentDate: Date,
): boolean {
  const wetReadings = observationsSinceWatering
    .filter((o) => isWetOrDamp(o.condition))
    .sort((a, b) => a.observedAt.getTime() - b.observedAt.getTime());
  if (wetReadings.length < 2) return false;
  const earliest = wetReadings[0];
  if (!earliest) return false;
  const spanDays = daysBetween(earliest.observedAt, currentDate);
  // This is only ever called while daysSinceWatering < effectiveWindowStartDays
  // (see step 7 below), so spanDays is always bounded by daysSinceWatering and
  // can never exceed effectiveWindowStartDays itself — comparing against the
  // full window would make this branch unreachable. Instead we compare against
  // half the window (minimum 2 days): staying wet past the halfway point of
  // the plant's own expected dry-down time is the "unusually long" signal.
  const unusualWetThresholdDays = Math.max(2, Math.floor(effectiveWindowStartDays / 2));
  return spanDays > unusualWetThresholdDays;
}

export interface CalculatePlantStatusInput {
  plant: PlantProfileInput;
  wateringHistory: WateringEventInput[];
  soilObservations: SoilObservationInput[];
  healthObservations: HealthObservationInput[];
  environmentalData: EnvironmentalReadingInput[];
  currentDate: Date;
  officeTimezone: string;
}

/**
 * Deterministic watering/inspection decision. This function is the single
 * source of truth for `status` and `notificationRequired` — the LLM is never
 * consulted here and never overrides its output (DESIGN.md Section 6).
 */
export function calculatePlantStatus(input: CalculatePlantStatusInput): PlantStatusResult {
  const { plant, wateringHistory, soilObservations, currentDate, officeTimezone } = input;

  const reasons: string[] = [];
  const warnings: string[] = [];

  const sortedWatering = [...wateringHistory].sort(
    (a, b) => b.wateredAt.getTime() - a.wateredAt.getTime(),
  );
  const lastWatering = sortedWatering[0] ?? null;

  const baseResult = (overrides: Partial<PlantStatusResult>): PlantStatusResult => ({
    plantId: plant.id,
    status: 'NO_ACTION',
    priority: 'LOW',
    daysSinceWatering: null,
    wateringWindowStart: null,
    wateringWindowEnd: null,
    estimatedNextCheckDate: null,
    recommendedWaterAmount: null,
    soilCheckDepth: plant.careProfile.soilCheckDepth,
    requiredSoilCondition: plant.careProfile.waterOnlyIfCondition,
    reasons,
    warnings,
    missingInformation: [],
    confidence: 'HIGH',
    notificationRequired: false,
    notificationType: null,
    duplicateKey: null,
    followUpDate: null,
    ...overrides,
  });

  // Trigger-state version changes whenever a new watering event or soil
  // observation is recorded, or the urgent-health flag flips — this is what
  // lets a genuinely new condition re-notify without counting as a duplicate
  // of an already-delivered trigger. See DESIGN.md Section 6.2 step 11.
  const triggerStateVersion = `w${wateringHistory.length}s${soilObservations.length}h${
    plant.hasOpenUrgentHealthCase ? 'urgent' : 'none'
  }`;
  const buildDuplicateKey = (type: NotificationType) => `${plant.id}:${type}:${triggerStateVersion}`;

  const alreadyOpenForType = (type: NotificationType) =>
    plant.lastNotificationDuplicateKey === buildDuplicateKey(type) &&
    (plant.lastNotificationStatus === 'PENDING' || plant.lastNotificationStatus === 'DELIVERED');

  // Step 10 (checked first, independent of the watering timeline): an open,
  // urgent health case always wins and always bypasses snooze.
  if (plant.hasOpenUrgentHealthCase) {
    const notificationType: NotificationType = 'URGENT_REVIEW';
    const duplicateKey = buildDuplicateKey(notificationType);
    reasons.push('Open urgent health case takes priority over the watering timeline');
    return baseResult({
      status: 'MANUAL_REVIEW',
      priority: 'URGENT',
      confidence: 'HIGH',
      notificationRequired: !alreadyOpenForType(notificationType),
      notificationType,
      duplicateKey,
    });
  }

  // Step 3: no watering history at all.
  if (!lastWatering) {
    const notificationType: NotificationType = 'MISSING_INFORMATION';
    reasons.push('No watering history on file — cannot compute a soil-check window');
    return baseResult({
      status: 'INSUFFICIENT_DATA',
      priority: 'MEDIUM',
      confidence: 'LOW',
      missingInformation: ['lastWateringDate'],
      notificationRequired: !alreadyOpenForType(notificationType),
      notificationType,
      duplicateKey: buildDuplicateKey(notificationType),
    });
  }

  const daysSinceWatering = daysBetween(lastWatering.wateredAt, currentDate);

  // Step 5: snooze suppresses ordinary reminders (urgent health already handled above).
  if (plant.snoozeUntil && plant.snoozeUntil.getTime() > currentDate.getTime()) {
    reasons.push(`Snoozed until ${isoDate(plant.snoozeUntil)}`);
    return baseResult({
      status: 'NO_ACTION',
      daysSinceWatering,
      notificationRequired: false,
    });
  }

  const effectiveWindow = computeEffectiveWindow(
    plant.careProfile,
    plant.category,
    plant.seasonalAdjustmentMode,
    plant.potProfile,
    currentDate,
    officeTimezone,
  );
  reasons.push(...effectiveWindow.reasons);

  const windowStartDate = addDays(lastWatering.wateredAt, effectiveWindow.startDays);
  const windowEndDate = addDays(lastWatering.wateredAt, effectiveWindow.endDays);

  const observationsSinceWatering = soilObservations.filter(
    (o) => o.observedAt.getTime() >= lastWatering.wateredAt.getTime(),
  );
  const soilNow = latestSoilObservation(observationsSinceWatering, currentDate);

  let confidence = downgradeConfidence('HIGH', effectiveWindow.confidencePenalty);
  const missingInformation = [...effectiveWindow.missingInformation];

  if (plant.identificationConfidence === 'MEDIUM' || plant.identificationConfidence === 'MEDIUM_LOW') {
    confidence = downgradeConfidence(confidence, 1);
    reasons.push('Identification is unconfirmed at MEDIUM or lower confidence — using conservative guidance');
  } else if (plant.identificationConfidence === 'LOW') {
    confidence = 'LOW';
    reasons.push('Identification confidence is LOW and unconfirmed — treating care profile as provisional');
  }
  if (!plant.identificationConfirmed && plant.identificationConfidence !== 'HIGH') {
    reasons.push('Proposed identification has not been confirmed by an administrator');
  }

  // Step 7: before the window opens.
  if (daysSinceWatering < effectiveWindow.startDays) {
    if (wetSoilPersistsTooLong(observationsSinceWatering, effectiveWindow.startDays, currentDate)) {
      const overwatering = plant.careProfile.overwateringRisk;
      const status = overwatering ? 'POSSIBLE_OVERWATERING' : 'SOIL_STILL_WET';
      const notificationType: NotificationType = 'WET_SOIL_WARNING';
      warnings.push('Soil has been reported damp/wet for longer than expected before the next check window');
      return baseResult({
        status,
        priority: overwatering ? 'HIGH' : 'MEDIUM',
        daysSinceWatering,
        wateringWindowStart: isoDate(windowStartDate),
        wateringWindowEnd: isoDate(windowEndDate),
        confidence,
        missingInformation,
        notificationRequired: !alreadyOpenForType(notificationType),
        notificationType,
        duplicateKey: buildDuplicateKey(notificationType),
        followUpDate: isoDate(addDays(currentDate, 3)),
      });
    }
    return baseResult({
      status: 'NO_ACTION',
      daysSinceWatering,
      wateringWindowStart: isoDate(windowStartDate),
      wateringWindowEnd: isoDate(windowEndDate),
      estimatedNextCheckDate: isoDate(windowStartDate),
      confidence,
      missingInformation,
    });
  }

  const withinWindow = daysSinceWatering >= effectiveWindow.startDays && daysSinceWatering <= effectiveWindow.endDays;
  const overdue = daysSinceWatering > effectiveWindow.endDays;

  if (withinWindow || overdue) {
    if (!soilNow) {
      const notificationType: NotificationType = 'SOIL_CHECK';
      reasons.push('Soil-check window reached with no recent soil observation on file');
      return baseResult({
        status: 'CHECK_SOIL',
        priority: overdue ? 'HIGH' : 'MEDIUM',
        daysSinceWatering,
        wateringWindowStart: isoDate(windowStartDate),
        wateringWindowEnd: isoDate(windowEndDate),
        confidence,
        missingInformation,
        notificationRequired: !alreadyOpenForType(notificationType),
        notificationType,
        duplicateKey: buildDuplicateKey(notificationType),
      });
    }

    if (isDryReading(soilNow.condition)) {
      const notificationType: NotificationType = 'WATERING_GUIDANCE';
      const recommendedWaterAmount = estimateWaterAmount(
        plant.category,
        plant.potProfile,
        sortedWatering.slice(0, 5),
      );
      const status = overdue ? 'WATER_SOON' : 'WATER_IF_DRY';
      reasons.push('Most recent soil observation confirms dryness matching this plant\'s watering condition');
      return baseResult({
        status,
        priority: overdue ? 'HIGH' : 'MEDIUM',
        daysSinceWatering,
        wateringWindowStart: isoDate(windowStartDate),
        wateringWindowEnd: isoDate(windowEndDate),
        recommendedWaterAmount,
        confidence,
        missingInformation,
        notificationRequired: !alreadyOpenForType(notificationType),
        notificationType,
        duplicateKey: buildDuplicateKey(notificationType),
      });
    }

    // Soil reported damp/wet within or past the window — do not water yet.
    const overwatering = overdue && plant.careProfile.overwateringRisk;
    reasons.push('Most recent soil observation reports damp/wet soil — watering withheld');
    const shortenedFollowUp = addDays(currentDate, Math.max(2, Math.floor(effectiveWindow.startDays / 3)));
    return baseResult({
      status: overwatering ? 'POSSIBLE_OVERWATERING' : 'DO_NOT_WATER',
      priority: overwatering ? 'HIGH' : 'LOW',
      daysSinceWatering,
      wateringWindowStart: isoDate(windowStartDate),
      wateringWindowEnd: isoDate(windowEndDate),
      estimatedNextCheckDate: isoDate(shortenedFollowUp),
      confidence,
      missingInformation,
      notificationRequired: overwatering && !alreadyOpenForType('WET_SOIL_WARNING'),
      notificationType: overwatering ? 'WET_SOIL_WARNING' : null,
      duplicateKey: overwatering ? buildDuplicateKey('WET_SOIL_WARNING') : null,
      followUpDate: isoDate(shortenedFollowUp),
    });
  }

  // Unreachable in practice (covers the three branches above exhaustively),
  // kept as a safe fallback rather than an unhandled case.
  return baseResult({
    status: 'NO_ACTION',
    daysSinceWatering,
    wateringWindowStart: isoDate(windowStartDate),
    wateringWindowEnd: isoDate(windowEndDate),
    confidence,
    missingInformation,
  });
}

export function priorityRank(priority: Priority): number {
  return { LOW: 0, MEDIUM: 1, HIGH: 2, URGENT: 3 }[priority];
}
