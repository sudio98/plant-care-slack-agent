import { prisma } from '@/db/client';

export interface RecordAuditLogInput {
  plantId?: string | null;
  actor: string; // Slack user ID, "scheduler", or "system"
  action: string;
  source: 'slack_command' | 'slack_action' | 'slack_modal' | 'slack_event' | 'scheduler' | 'admin';
  beforeValue?: unknown;
  afterValue?: unknown;
  slackChannelId?: string;
  slackMessageTs?: string;
  slackThreadTs?: string;
}

/**
 * Every state-changing action in the app writes exactly one row here. This is
 * the append-only trail referenced throughout DESIGN.md Section 5 — nothing
 * reads it back to make decisions, so it's safe to write defensively (best
 * effort) without it ever blocking the primary action.
 */
export async function recordAuditLog(input: RecordAuditLogInput): Promise<void> {
  await prisma.auditLog.create({
    data: {
      plantId: input.plantId ?? null,
      actor: input.actor,
      action: input.action,
      source: input.source,
      beforeValue: input.beforeValue !== undefined ? JSON.stringify(input.beforeValue) : null,
      afterValue: input.afterValue !== undefined ? JSON.stringify(input.afterValue) : null,
      slackChannelId: input.slackChannelId,
      slackMessageTs: input.slackMessageTs,
      slackThreadTs: input.slackThreadTs,
    },
  });
}
