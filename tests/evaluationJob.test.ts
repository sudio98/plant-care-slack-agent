import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createTestPlant } from './helpers/createTestPlant';

const mockSendStatusNotification = vi.fn().mockResolvedValue(true);
vi.mock('@/scheduler/notificationSender', () => ({
  sendStatusNotification: (...args: unknown[]) => mockSendStatusNotification(...args),
  sendHealthFollowUpNotification: vi.fn().mockResolvedValue(false),
}));

vi.mock('@/config/settings', async () => {
  const actual = await vi.importActual<typeof import('@/config/settings')>('@/config/settings');
  return {
    ...actual,
    getAppSettings: vi.fn().mockResolvedValue({
      officeTimezone: 'America/Los_Angeles',
      notificationHour: 12,
      weekendNotificationsAllowed: false,
      slackNotificationChannel: 'C_TEST_CHANNEL',
      adminSlackIds: ['U_ADMIN'],
    }),
  };
});

vi.mock('@/services/healthCaseService', async () => {
  const actual = await vi.importActual<typeof import('@/services/healthCaseService')>('@/services/healthCaseService');
  return { ...actual, findDueFollowUps: vi.fn().mockResolvedValue([]) };
});

const { evaluateAllActivePlants } = await import('@/services/statusService');
vi.mock('@/services/statusService', async () => {
  const actual = await vi.importActual<typeof import('@/services/statusService')>('@/services/statusService');
  return { ...actual, evaluateAllActivePlants: vi.fn() };
});

const { runEvaluationTick } = await import('@/scheduler/evaluationJob');

// A weekday at noon in America/Los_Angeles, expressed in UTC, so
// isWithinNotificationWindow's real (non-mocked) logic lets the tick send.
const WEEKDAY_NOON_PT_UTC = new Date('2026-04-15T19:00:00.000Z'); // Wednesday

describe('runEvaluationTick', () => {
  beforeEach(() => {
    mockSendStatusNotification.mockClear();
  });

  // Case 30: one plant job fails without stopping the other plant evaluations
  it('continues evaluating and notifying for other plants when one plant errors', async () => {
    const healthyPlant = await createTestPlant({ displayName: 'Healthy Plant' });
    const brokenPlant = await createTestPlant({ displayName: 'Broken Plant' });

    const goodResult = {
      plantId: healthyPlant.id,
      status: 'CHECK_SOIL',
      priority: 'MEDIUM',
      daysSinceWatering: 7,
      wateringWindowStart: '2026-04-08',
      wateringWindowEnd: '2026-04-08',
      estimatedNextCheckDate: null,
      recommendedWaterAmount: null,
      soilCheckDepth: 'Check the upper soil',
      requiredSoilCondition: 'The upper soil is dry',
      reasons: [],
      warnings: [],
      missingInformation: [],
      confidence: 'HIGH',
      notificationRequired: true,
      notificationType: 'SOIL_CHECK',
      duplicateKey: `${healthyPlant.id}:SOIL_CHECK:v1`,
      followUpDate: null,
    } as const;

    (evaluateAllActivePlants as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(
      new Map<string, unknown>([
        [healthyPlant.id, goodResult],
        [brokenPlant.id, new Error('simulated evaluation failure')],
      ]),
    );

    await runEvaluationTick(WEEKDAY_NOON_PT_UTC, {} as never);

    expect(mockSendStatusNotification).toHaveBeenCalledTimes(1);
    expect(mockSendStatusNotification.mock.calls[0]?.[2]?.id).toBe(healthyPlant.id);
  });

  // Case 1 (scheduler-level): nothing required -> nothing sent
  it('sends nothing when no plant requires attention', async () => {
    const plant = await createTestPlant();
    (evaluateAllActivePlants as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(
      new Map<string, unknown>([
        [
          plant.id,
          {
            plantId: plant.id,
            status: 'NO_ACTION',
            priority: 'LOW',
            daysSinceWatering: 1,
            wateringWindowStart: null,
            wateringWindowEnd: null,
            estimatedNextCheckDate: null,
            recommendedWaterAmount: null,
            soilCheckDepth: '',
            requiredSoilCondition: '',
            reasons: [],
            warnings: [],
            missingInformation: [],
            confidence: 'HIGH',
            notificationRequired: false,
            notificationType: null,
            duplicateKey: null,
            followUpDate: null,
          },
        ],
      ]),
    );

    await runEvaluationTick(WEEKDAY_NOON_PT_UTC, {} as never);
    expect(mockSendStatusNotification).not.toHaveBeenCalled();
  });

  // Case 25: weekend notification suppression
  it('suppresses an ordinary SOIL_CHECK notification on a weekend', async () => {
    const plant = await createTestPlant();
    (evaluateAllActivePlants as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(
      new Map<string, unknown>([
        [
          plant.id,
          {
            plantId: plant.id,
            status: 'CHECK_SOIL',
            priority: 'MEDIUM',
            daysSinceWatering: 7,
            wateringWindowStart: null,
            wateringWindowEnd: null,
            estimatedNextCheckDate: null,
            recommendedWaterAmount: null,
            soilCheckDepth: '',
            requiredSoilCondition: '',
            reasons: [],
            warnings: [],
            missingInformation: [],
            confidence: 'HIGH',
            notificationRequired: true,
            notificationType: 'SOIL_CHECK',
            duplicateKey: `${plant.id}:SOIL_CHECK:v1`,
            followUpDate: null,
          },
        ],
      ]),
    );

    const saturdayNoonPt = new Date('2026-04-18T19:00:00.000Z'); // Saturday
    await runEvaluationTick(saturdayNoonPt, {} as never);
    expect(mockSendStatusNotification).not.toHaveBeenCalled();
  });
});
