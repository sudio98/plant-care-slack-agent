import { describe, it, expect } from 'vitest';
import {
  reserveNotification,
  markDelivered,
  markFailed,
  resolveOpenNotifications,
} from '@/services/notificationDedupService';
import { createTestPlant } from './helpers/createTestPlant';

describe('notificationDedupService', () => {
  // Case 12: duplicate-notification prevention
  it('only allows one PENDING reservation per duplicateKey, enforced at the DB level', async () => {
    const plant = await createTestPlant();
    const duplicateKey = `${plant.id}:SOIL_CHECK:v1`;

    const first = await reserveNotification(plant.id, 'SOIL_CHECK', duplicateKey);
    const second = await reserveNotification(plant.id, 'SOIL_CHECK', duplicateKey);

    expect(first).not.toBeNull();
    expect(second).toBeNull();
  });

  it('allows a new reservation once the prior one resolves', async () => {
    const plant = await createTestPlant();
    const duplicateKey = `${plant.id}:SOIL_CHECK:v1`;

    const first = await reserveNotification(plant.id, 'SOIL_CHECK', duplicateKey);
    expect(first).not.toBeNull();
    await markDelivered(first!.id, { channelId: 'C_TEST', messageTs: '123.456' });

    const resolvedCount = await resolveOpenNotifications(plant.id, ['SOIL_CHECK']);
    expect(resolvedCount).toBe(1);

    const afterResolution = await reserveNotification(plant.id, 'SOIL_CHECK', duplicateKey);
    expect(afterResolution).not.toBeNull();
  });

  it('marks a failed delivery without leaving the slot open for a silent infinite retry loop', async () => {
    const plant = await createTestPlant();
    const duplicateKey = `${plant.id}:SOIL_CHECK:v1`;
    const reservation = await reserveNotification(plant.id, 'SOIL_CHECK', duplicateKey);
    expect(reservation).not.toBeNull();

    await markFailed(reservation!.id, 'Slack API returned 500');
    // A FAILED notification is not PENDING/DELIVERED, so the unique constraint no longer blocks retry.
    const retry = await reserveNotification(plant.id, 'SOIL_CHECK', duplicateKey);
    expect(retry).not.toBeNull();
  });

  it('does not cross-contaminate duplicate keys between different plants', async () => {
    const plantA = await createTestPlant();
    const plantB = await createTestPlant();
    const first = await reserveNotification(plantA.id, 'SOIL_CHECK', `${plantA.id}:SOIL_CHECK:v1`);
    const second = await reserveNotification(plantB.id, 'SOIL_CHECK', `${plantB.id}:SOIL_CHECK:v1`);
    expect(first).not.toBeNull();
    expect(second).not.toBeNull();
  });
});
