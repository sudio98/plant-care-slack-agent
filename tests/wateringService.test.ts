import { describe, it, expect } from 'vitest';
import { recordWatering, correctWateringEvent } from '@/services/wateringService';
import { prisma } from '@/db/client';
import { createTestPlant } from './helpers/createTestPlant';

describe('recordWatering', () => {
  it('records a watering event and resolves open soil/watering/wet-soil notifications for that plant', async () => {
    const plant = await createTestPlant();
    await prisma.notification.create({
      data: { plantId: plant.id, notificationType: 'SOIL_CHECK', duplicateKey: `${plant.id}:SOIL_CHECK:v1`, status: 'DELIVERED' },
    });

    const { statusResult, wasIdempotentReplay } = await recordWatering({
      plantId: plant.id,
      wateredAt: new Date(),
      amountMl: 300,
      amountApprox: null,
      wateredUntilDrainage: false,
      drainageObserved: 'SOME',
      waterLeftInSaucer: false,
      note: null,
      recordedBySlackId: 'U_TEST',
      source: 'slack_command',
    });

    expect(wasIdempotentReplay).toBe(false);
    expect(statusResult.status).toBe('NO_ACTION');

    const notification = await prisma.notification.findFirst({ where: { plantId: plant.id } });
    expect(notification?.status).toBe('RESOLVED');
  });

  // Retry/idempotency handling (spec Section 14/16)
  it('does not create a second event when the same idempotency key is replayed', async () => {
    const plant = await createTestPlant();
    const idempotencyKey = `retry-${plant.id}`;

    await recordWatering({
      plantId: plant.id,
      wateredAt: new Date(),
      amountMl: 250,
      amountApprox: null,
      wateredUntilDrainage: false,
      drainageObserved: 'UNKNOWN',
      waterLeftInSaucer: false,
      note: null,
      recordedBySlackId: 'U_TEST',
      source: 'slack_modal',
      idempotencyKey,
    });
    const { wasIdempotentReplay } = await recordWatering({
      plantId: plant.id,
      wateredAt: new Date(),
      amountMl: 250,
      amountApprox: null,
      wateredUntilDrainage: false,
      drainageObserved: 'UNKNOWN',
      waterLeftInSaucer: false,
      note: null,
      recordedBySlackId: 'U_TEST',
      source: 'slack_modal',
      idempotencyKey,
    });

    expect(wasIdempotentReplay).toBe(true);
    const events = await prisma.wateringEvent.findMany({ where: { plantId: plant.id } });
    expect(events).toHaveLength(1);
  });
});

// Case 15: user corrects an incorrect watering record
describe('correctWateringEvent', () => {
  it('updates the existing record in place and writes a before/after audit entry', async () => {
    const plant = await createTestPlant();
    await recordWatering({
      plantId: plant.id,
      wateredAt: new Date(),
      amountMl: 50,
      amountApprox: null,
      wateredUntilDrainage: false,
      drainageObserved: 'UNKNOWN',
      waterLeftInSaucer: false,
      note: null,
      recordedBySlackId: 'U_TEST',
      source: 'slack_command',
    });

    const event = await prisma.wateringEvent.findFirstOrThrow({ where: { plantId: plant.id } });
    await correctWateringEvent({ wateringEventId: event.id, amountMl: 400, correctedBySlackId: 'U_ADMIN' });

    const corrected = await prisma.wateringEvent.findUniqueOrThrow({ where: { id: event.id } });
    expect(corrected.amountMl).toBe(400);

    const allEvents = await prisma.wateringEvent.findMany({ where: { plantId: plant.id } });
    expect(allEvents).toHaveLength(1); // corrected in place, not duplicated

    const audit = await prisma.auditLog.findFirst({ where: { plantId: plant.id, action: 'watering_record_corrected' } });
    expect(audit).not.toBeNull();
    expect(audit?.beforeValue).toContain('"amountMl":50');
    expect(audit?.afterValue).toContain('"amountMl":400');
  });
});
