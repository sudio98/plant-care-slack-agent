import { Prisma } from '@prisma/client';
import { prisma } from '@/db/client';
import { logger } from '@/logging/logger';
import type { NotificationType } from '@/domain/types';

const PRISMA_UNIQUE_CONSTRAINT_CODE = 'P2002';

/**
 * Atomically reserves a notification slot for (duplicateKey, status=PENDING).
 * Relies on the DB-level unique constraint on (duplicateKey, status) in the
 * Prisma schema — a race between two scheduler ticks (or a retpark after a
 * crash) cannot both succeed, which is what makes duplicate prevention
 * deterministic rather than a best-effort application check (DESIGN.md
 * Section 16).
 */
export async function reserveNotification(
  plantId: string,
  notificationType: NotificationType,
  duplicateKey: string,
): Promise<{ id: string } | null> {
  try {
    const created = await prisma.notification.create({
      data: { plantId, notificationType, duplicateKey, status: 'PENDING' },
      select: { id: true },
    });
    return created;
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === PRISMA_UNIQUE_CONSTRAINT_CODE) {
      logger.info({ plantId, notificationType, duplicateKey }, 'Notification already reserved, skipping');
      return null;
    }
    throw err;
  }
}

export async function markDelivered(
  notificationId: string,
  slack: { channelId: string; messageTs: string; threadTs?: string },
): Promise<void> {
  await prisma.notification.update({
    where: { id: notificationId },
    data: {
      status: 'DELIVERED',
      deliveredAt: new Date(),
      slackChannelId: slack.channelId,
      slackMessageTs: slack.messageTs,
      slackThreadTs: slack.threadTs,
    },
  });
}

export async function markFailed(notificationId: string, errorInfo: string): Promise<void> {
  await prisma.notification.update({
    where: { id: notificationId },
    data: { status: 'FAILED', errorInfo },
  });
}

export async function recordNotificationAction(
  notificationId: string,
  actionId: string,
  actedBySlackId: string,
): Promise<void> {
  await prisma.notificationAction.create({
    data: { notificationId, actionId, actedBySlackId },
  });
}

/**
 * Closes out any open (PENDING/DELIVERED) notifications of the given types for
 * a plant — called whenever a user response resolves the underlying trigger
 * (e.g. recording a watering event resolves SOIL_CHECK/WATERING_GUIDANCE).
 */
export async function resolveOpenNotifications(
  plantId: string,
  notificationTypes: NotificationType[],
): Promise<number> {
  const result = await prisma.notification.updateMany({
    where: { plantId, notificationType: { in: notificationTypes }, status: { in: ['PENDING', 'DELIVERED'] } },
    data: { status: 'RESOLVED', resolvedAt: new Date() },
  });
  return result.count;
}

export async function findLatestMessageForPlant(plantId: string) {
  return prisma.notification.findFirst({
    where: { plantId, status: { in: ['PENDING', 'DELIVERED'] } },
    orderBy: { createdAt: 'desc' },
  });
}
