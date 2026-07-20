import { prisma } from '@/db/client';
import { getEnv } from '@/config/env';

export interface AppSettings {
  officeTimezone: string;
  notificationHour: number;
  weekendNotificationsAllowed: boolean;
  slackNotificationChannel: string | null;
  adminSlackIds: string[];
}

const SETTINGS_KEYS = {
  officeTimezone: 'office_timezone',
  notificationHour: 'notification_hour',
  weekendNotificationsAllowed: 'weekend_notifications_allowed',
  slackNotificationChannel: 'slack_notification_channel',
  adminSlackIds: 'admin_slack_ids',
} as const;

/**
 * Reads runtime settings from the ApplicationSetting table, falling back to
 * env-var defaults (and seeding the table with them) if a key is unset. This
 * lets settings like office_timezone change without a redeploy, while still
 * having a safe bootstrap value from .env.
 */
export async function getAppSettings(): Promise<AppSettings> {
  const env = getEnv();
  const rows = await prisma.applicationSetting.findMany({
    where: { key: { in: Object.values(SETTINGS_KEYS) } },
  });
  const byKey = new Map(rows.map((r) => [r.key, r.value]));

  const readOr = <T>(key: string, fallback: T): T => {
    const raw = byKey.get(key);
    if (raw === undefined) return fallback;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  };

  return {
    officeTimezone: readOr(SETTINGS_KEYS.officeTimezone, env.OFFICE_TIMEZONE),
    notificationHour: readOr(SETTINGS_KEYS.notificationHour, env.NOTIFICATION_HOUR),
    weekendNotificationsAllowed: readOr(
      SETTINGS_KEYS.weekendNotificationsAllowed,
      env.WEEKEND_NOTIFICATIONS_ALLOWED,
    ),
    slackNotificationChannel: readOr<string | null>(
      SETTINGS_KEYS.slackNotificationChannel,
      env.SLACK_NOTIFICATION_CHANNEL || null,
    ),
    adminSlackIds: readOr(SETTINGS_KEYS.adminSlackIds, env.PLANT_ADMIN_SLACK_IDS),
  };
}

export async function setAppSetting(key: keyof typeof SETTINGS_KEYS, value: unknown): Promise<void> {
  await prisma.applicationSetting.upsert({
    where: { key: SETTINGS_KEYS[key] },
    create: { key: SETTINGS_KEYS[key], value: JSON.stringify(value) },
    update: { value: JSON.stringify(value) },
  });
}
