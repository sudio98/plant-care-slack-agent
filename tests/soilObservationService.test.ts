import { describe, it, expect } from 'vitest';
import { recordSoilObservation } from '@/services/soilObservationService';
import { recordWatering } from '@/services/wateringService';
import { prisma } from '@/db/client';
import { createTestPlant } from './helpers/createTestPlant';

describe('recordSoilObservation', () => {
  it('resolves an open SOIL_CHECK notification and recomputes status', async () => {
    const plant = await createTestPlant();
    await recordWatering({
      plantId: plant.id,
      wateredAt: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000), // exactly at the default 7-day window, not overdue
      amountMl: 300,
      amountApprox: null,
      wateredUntilDrainage: false,
      drainageObserved: 'UNKNOWN',
      waterLeftInSaucer: false,
      note: null,
      recordedBySlackId: 'U_TEST',
      source: 'slack_command',
    });
    await prisma.notification.create({
      data: { plantId: plant.id, notificationType: 'SOIL_CHECK', duplicateKey: `${plant.id}:SOIL_CHECK:v1`, status: 'DELIVERED' },
    });

    const result = await recordSoilObservation({
      plantId: plant.id,
      condition: 'dry',
      recordedBySlackId: 'U_TEST',
      source: 'slack_command',
    });

    expect(result.status).toBe('WATER_IF_DRY');
    const notification = await prisma.notification.findFirst({ where: { plantId: plant.id, notificationType: 'SOIL_CHECK' } });
    expect(notification?.status).toBe('RESOLVED');
  });

  it('records a damp observation and does not recommend watering', async () => {
    const plant = await createTestPlant();
    await recordWatering({
      plantId: plant.id,
      wateredAt: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000), // exactly at the default 7-day window, not overdue
      amountMl: 300,
      amountApprox: null,
      wateredUntilDrainage: false,
      drainageObserved: 'UNKNOWN',
      waterLeftInSaucer: false,
      note: null,
      recordedBySlackId: 'U_TEST',
      source: 'slack_command',
    });

    const result = await recordSoilObservation({
      plantId: plant.id,
      condition: 'damp',
      recordedBySlackId: 'U_TEST',
      source: 'slack_action',
    });

    expect(result.status).toBe('DO_NOT_WATER');
  });
});
