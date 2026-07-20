import { prisma } from '@/db/client';
import { recordAuditLog } from '@/services/auditLogService';

export async function createSnooze(
  plantId: string,
  days: number,
  actorSlackId: string,
  reason?: string,
): Promise<{ snoozedUntil: Date }> {
  const snoozedUntil = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  const created = await prisma.snooze.create({
    data: { plantId, snoozedUntil, reason, createdBySlackId: actorSlackId },
  });

  await prisma.plant.update({ where: { id: plantId }, data: { snoozeUntil: snoozedUntil } });

  await recordAuditLog({
    plantId,
    actor: actorSlackId,
    action: 'snooze_created',
    source: 'slack_command',
    afterValue: created,
  });

  return { snoozedUntil };
}
