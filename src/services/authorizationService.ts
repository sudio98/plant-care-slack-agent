import { getAppSettings } from '@/config/settings';

export class UnauthorizedError extends Error {
  constructor(slackUserId: string, action: string) {
    super(`Slack user ${slackUserId} is not authorized to perform: ${action}`);
  }
}

/**
 * Admin allow-list check for /plant-admin and any admin-sourced correction.
 * Every other command/action is available to any workspace member — plant
 * care is treated as a low-privilege domain (DESIGN.md Section 11).
 */
export async function requireAdmin(slackUserId: string, action: string): Promise<void> {
  const settings = await getAppSettings();
  if (!settings.adminSlackIds.includes(slackUserId)) {
    throw new UnauthorizedError(slackUserId, action);
  }
}

export async function isAdmin(slackUserId: string): Promise<boolean> {
  const settings = await getAppSettings();
  return settings.adminSlackIds.includes(slackUserId);
}
