import { describe, it, expect } from 'vitest';
import { calculatePlantStatus } from '@/domain/decisionEngine';
import type { PlantProfileInput } from '@/domain/types';

const OFFICE_TZ = 'America/Los_Angeles';
const FIXED_NOW = new Date('2026-04-15T19:00:00.000Z'); // shoulder season, avoids dormant-window edge cases

function makePlant(overrides: Partial<PlantProfileInput> = {}): PlantProfileInput {
  return {
    id: 'P01',
    displayName: 'Tropic Snow',
    category: 'Tropical foliage',
    identificationConfidence: 'HIGH',
    identificationConfirmed: false,
    careProfile: {
      soilCheckWindowMinDays: 7,
      soilCheckWindowMaxDays: 7,
      soilCheckDepth: 'Insert a finger 3-5cm',
      waterOnlyIfCondition: 'The upper soil is dry',
      specialWarning: 'Avoid consistently wet soil and standing water',
      overwateringRisk: false,
    },
    potProfile: {
      diameterCm: 20,
      depthCm: 18,
      potMaterial: 'ceramic',
      potType: 'decorative',
      hasDrainageHole: true,
      hiddenNurseryPot: false,
      hasSaucerOrCachepot: true,
      soilType: 'potting mix',
      estimatedLightLevel: 'bright-indirect',
      heatingOrAcExposure: false,
      directSunExposure: false,
    },
    seasonalAdjustmentMode: 'standard',
    snoozeUntil: null,
    hasOpenUrgentHealthCase: false,
    lastNotificationDuplicateKey: null,
    lastNotificationStatus: null,
    ...overrides,
  };
}

function daysAgo(n: number): Date {
  return new Date(FIXED_NOW.getTime() - n * 24 * 60 * 60 * 1000);
}

describe('calculatePlantStatus', () => {
  // Case 1: no plant requires attention -> no Slack message
  it('returns NO_ACTION with notificationRequired=false when well within the window', () => {
    const result = calculatePlantStatus({
      plant: makePlant(),
      wateringHistory: [{ wateredAt: daysAgo(1), amountMl: 300 }],
      soilObservations: [],
      healthObservations: [],
      environmentalData: [],
      currentDate: FIXED_NOW,
      officeTimezone: OFFICE_TZ,
    });
    expect(result.status).toBe('NO_ACTION');
    expect(result.notificationRequired).toBe(false);
  });

  // Case 2: soil-check window reached
  it('returns CHECK_SOIL with notificationRequired=true when the window is reached with no soil report', () => {
    const result = calculatePlantStatus({
      plant: makePlant(),
      wateringHistory: [{ wateredAt: daysAgo(7), amountMl: 300 }],
      soilObservations: [],
      healthObservations: [],
      environmentalData: [],
      currentDate: FIXED_NOW,
      officeTimezone: OFFICE_TZ,
    });
    expect(result.status).toBe('CHECK_SOIL');
    expect(result.notificationType).toBe('SOIL_CHECK');
    expect(result.notificationRequired).toBe(true);
  });

  // Case 3: soil reported damp -> watering rejected
  it('returns DO_NOT_WATER when soil is reported damp within the window', () => {
    const result = calculatePlantStatus({
      plant: makePlant(),
      wateringHistory: [{ wateredAt: daysAgo(7), amountMl: 300 }],
      soilObservations: [{ observedAt: daysAgo(0), condition: 'damp' }],
      healthObservations: [],
      environmentalData: [],
      currentDate: FIXED_NOW,
      officeTimezone: OFFICE_TZ,
    });
    expect(result.status).toBe('DO_NOT_WATER');
    expect(result.notificationRequired).toBe(false);
  });

  // Case 4: soil reported dry -> watering guidance generated
  it('returns WATER_IF_DRY with a watering amount estimate when soil is reported dry', () => {
    const result = calculatePlantStatus({
      plant: makePlant(),
      wateringHistory: [{ wateredAt: daysAgo(7), amountMl: 300 }],
      soilObservations: [{ observedAt: daysAgo(0), condition: 'dry' }],
      healthObservations: [],
      environmentalData: [],
      currentDate: FIXED_NOW,
      officeTimezone: OFFICE_TZ,
    });
    expect(result.status).toBe('WATER_IF_DRY');
    expect(result.notificationType).toBe('WATERING_GUIDANCE');
    expect(result.recommendedWaterAmount).not.toBeNull();
    expect(result.recommendedWaterAmount?.isEstimate).toBe(true);
  });

  // Case 5: cactus reaches date threshold but soil is still damp
  it('does not recommend watering for a cactus past its window if soil is still damp', () => {
    const cactus = makePlant({
      category: 'Cactus',
      careProfile: {
        soilCheckWindowMinDays: 18,
        soilCheckWindowMaxDays: 21,
        soilCheckDepth: 'Confirm complete soil dryness',
        waterOnlyIfCondition: 'The entire potting medium is dry',
        specialWarning: 'Reduce watering substantially during low-light or dormant periods',
        overwateringRisk: false,
      },
    });
    const result = calculatePlantStatus({
      plant: cactus,
      wateringHistory: [{ wateredAt: daysAgo(22), amountMl: 50 }],
      soilObservations: [{ observedAt: daysAgo(0), condition: 'damp' }],
      healthObservations: [],
      environmentalData: [],
      currentDate: FIXED_NOW,
      officeTimezone: OFFICE_TZ,
    });
    expect(result.status).not.toMatch(/WATER_IF_DRY|WATER_NOW_CONFIRMED|WATER_SOON/);
  });

  // Case 6: watered recently -> suppress recommendation
  it('suppresses any watering recommendation when watered very recently', () => {
    const result = calculatePlantStatus({
      plant: makePlant(),
      wateringHistory: [{ wateredAt: daysAgo(1), amountMl: 300 }],
      soilObservations: [{ observedAt: daysAgo(0), condition: 'dry' }],
      healthObservations: [],
      environmentalData: [],
      currentDate: FIXED_NOW,
      officeTimezone: OFFICE_TZ,
    });
    expect(result.status).toBe('NO_ACTION');
    expect(result.notificationRequired).toBe(false);
  });

  // Case 7: last watering date missing
  it('returns INSUFFICIENT_DATA when there is no watering history at all', () => {
    const result = calculatePlantStatus({
      plant: makePlant(),
      wateringHistory: [],
      soilObservations: [],
      healthObservations: [],
      environmentalData: [],
      currentDate: FIXED_NOW,
      officeTimezone: OFFICE_TZ,
    });
    expect(result.status).toBe('INSUFFICIENT_DATA');
    expect(result.notificationType).toBe('MISSING_INFORMATION');
    expect(result.missingInformation).toContain('lastWateringDate');
  });

  // Case 8: pot drainage status unknown -> reduces confidence
  it('downgrades confidence when drainage hole status is unknown', () => {
    const plantWithKnownDrainage = makePlant();
    const plantWithUnknownDrainage = makePlant({
      potProfile: { ...plantWithKnownDrainage.potProfile, hasDrainageHole: null },
    });
    const known = calculatePlantStatus({
      plant: plantWithKnownDrainage,
      wateringHistory: [{ wateredAt: daysAgo(7), amountMl: 300 }],
      soilObservations: [],
      healthObservations: [],
      environmentalData: [],
      currentDate: FIXED_NOW,
      officeTimezone: OFFICE_TZ,
    });
    const unknown = calculatePlantStatus({
      plant: plantWithUnknownDrainage,
      wateringHistory: [{ wateredAt: daysAgo(7), amountMl: 300 }],
      soilObservations: [],
      healthObservations: [],
      environmentalData: [],
      currentDate: FIXED_NOW,
      officeTimezone: OFFICE_TZ,
    });
    expect(unknown.missingInformation).toContain('potProfile.hasDrainageHole');
    const confidenceOrder = { LOW: 0, MEDIUM: 1, HIGH: 2 };
    expect(confidenceOrder[unknown.confidence]).toBeLessThanOrEqual(confidenceOrder[known.confidence]);
  });

  // Case 9: plant is snoozed
  it('suppresses ordinary reminders while snoozed', () => {
    const result = calculatePlantStatus({
      plant: makePlant({ snoozeUntil: new Date(FIXED_NOW.getTime() + 3 * 24 * 60 * 60 * 1000) }),
      wateringHistory: [{ wateredAt: daysAgo(10), amountMl: 300 }],
      soilObservations: [],
      healthObservations: [],
      environmentalData: [],
      currentDate: FIXED_NOW,
      officeTimezone: OFFICE_TZ,
    });
    expect(result.status).toBe('NO_ACTION');
    expect(result.notificationRequired).toBe(false);
  });

  // Case 10: urgent health warning bypasses a normal snooze
  it('still notifies for an open urgent health case even while snoozed', () => {
    const result = calculatePlantStatus({
      plant: makePlant({
        snoozeUntil: new Date(FIXED_NOW.getTime() + 3 * 24 * 60 * 60 * 1000),
        hasOpenUrgentHealthCase: true,
      }),
      wateringHistory: [{ wateredAt: daysAgo(10), amountMl: 300 }],
      soilObservations: [],
      healthObservations: [],
      environmentalData: [],
      currentDate: FIXED_NOW,
      officeTimezone: OFFICE_TZ,
    });
    expect(result.notificationType).toBe('URGENT_REVIEW');
    expect(result.notificationRequired).toBe(true);
    expect(result.priority).toBe('URGENT');
  });

  // Case 11: wet soil persists for too long
  it('flags SOIL_STILL_WET when soil has been reported damp/wet for longer than expected', () => {
    const result = calculatePlantStatus({
      plant: makePlant(),
      wateringHistory: [{ wateredAt: daysAgo(5), amountMl: 300 }],
      soilObservations: [
        { observedAt: daysAgo(5), condition: 'wet' },
        { observedAt: daysAgo(0), condition: 'wet' },
      ],
      healthObservations: [],
      environmentalData: [],
      currentDate: FIXED_NOW,
      officeTimezone: OFFICE_TZ,
    });
    expect(['SOIL_STILL_WET', 'POSSIBLE_OVERWATERING']).toContain(result.status);
    expect(result.notificationType).toBe('WET_SOIL_WARNING');
  });

  it('escalates prolonged wet soil to POSSIBLE_OVERWATERING when the plant has overwatering risk', () => {
    const result = calculatePlantStatus({
      plant: makePlant({ careProfile: { ...makePlant().careProfile, overwateringRisk: true } }),
      wateringHistory: [{ wateredAt: daysAgo(5), amountMl: 300 }],
      soilObservations: [
        { observedAt: daysAgo(5), condition: 'wet' },
        { observedAt: daysAgo(0), condition: 'wet' },
      ],
      healthObservations: [],
      environmentalData: [],
      currentDate: FIXED_NOW,
      officeTimezone: OFFICE_TZ,
    });
    expect(result.status).toBe('POSSIBLE_OVERWATERING');
    expect(result.priority).toBe('HIGH');
  });

  // Case 12 (engine-level half): duplicate notification prevention
  it('does not require a second notification for the same unresolved trigger state', () => {
    const plant = makePlant();
    const first = calculatePlantStatus({
      plant,
      wateringHistory: [{ wateredAt: daysAgo(7), amountMl: 300 }],
      soilObservations: [],
      healthObservations: [],
      environmentalData: [],
      currentDate: FIXED_NOW,
      officeTimezone: OFFICE_TZ,
    });
    expect(first.notificationRequired).toBe(true);

    const second = calculatePlantStatus({
      plant: makePlant({
        lastNotificationDuplicateKey: first.duplicateKey,
        lastNotificationStatus: 'DELIVERED',
      }),
      wateringHistory: [{ wateredAt: daysAgo(7), amountMl: 300 }],
      soilObservations: [],
      healthObservations: [],
      environmentalData: [],
      currentDate: FIXED_NOW,
      officeTimezone: OFFICE_TZ,
    });
    expect(second.status).toBe('CHECK_SOIL');
    expect(second.notificationRequired).toBe(false);
  });

  it('allows a new notification once a new soil observation changes the trigger state version', () => {
    const plant = makePlant();
    const first = calculatePlantStatus({
      plant,
      wateringHistory: [{ wateredAt: daysAgo(7), amountMl: 300 }],
      soilObservations: [],
      healthObservations: [],
      environmentalData: [],
      currentDate: FIXED_NOW,
      officeTimezone: OFFICE_TZ,
    });

    // A new soil observation changes soilObservations.length, which changes
    // triggerStateVersion, so the old duplicateKey no longer matches.
    const afterNewObservation = calculatePlantStatus({
      plant: makePlant({ lastNotificationDuplicateKey: first.duplicateKey, lastNotificationStatus: 'DELIVERED' }),
      wateringHistory: [{ wateredAt: daysAgo(7), amountMl: 300 }],
      soilObservations: [{ observedAt: daysAgo(0), condition: 'damp' }],
      healthObservations: [],
      environmentalData: [],
      currentDate: FIXED_NOW,
      officeTimezone: OFFICE_TZ,
    });
    expect(afterNewObservation.duplicateKey).not.toBe(first.duplicateKey);
  });

  it('uses conservative (capped) confidence for a LOW-confidence, unconfirmed identification', () => {
    const result = calculatePlantStatus({
      plant: makePlant({ identificationConfidence: 'LOW', identificationConfirmed: false }),
      wateringHistory: [{ wateredAt: daysAgo(7), amountMl: 300 }],
      soilObservations: [],
      healthObservations: [],
      environmentalData: [],
      currentDate: FIXED_NOW,
      officeTimezone: OFFICE_TZ,
    });
    expect(result.confidence).toBe('LOW');
  });
});
