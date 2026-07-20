import type { AppSettings } from '@/config/settings';
import type { NotificationType } from '@/domain/types';

function isWeekend(date: Date, timezone: string): boolean {
  const weekday = new Intl.DateTimeFormat('en-US', { timeZone: timezone, weekday: 'short' }).format(date);
  return weekday === 'Sat' || weekday === 'Sun';
}

function currentHour(date: Date, timezone: string): number {
  return Number(new Intl.DateTimeFormat('en-US', { timeZone: timezone, hour: 'numeric', hour12: false }).format(date));
}

/**
 * Gates ordinary notifications to the configured hour/weekday window
 * (DESIGN.md/onboarding: office_timezone=America/Los_Angeles, hour=12:00,
 * weekends disabled). URGENT_REVIEW is exempt — an urgent health warning
 * bypassing snooze but still waiting until next weekday noon would defeat the
 * point of calling it urgent, so it is sent as soon as it's computed.
 */
export function isWithinNotificationWindow(
  currentDate: Date,
  settings: AppSettings,
  notificationType: NotificationType | null,
): boolean {
  if (notificationType === 'URGENT_REVIEW') return true;

  if (!settings.weekendNotificationsAllowed && isWeekend(currentDate, settings.officeTimezone)) {
    return false;
  }
  return currentHour(currentDate, settings.officeTimezone) === settings.notificationHour;
}
