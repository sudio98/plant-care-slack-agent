import { describe, it, expect } from 'vitest';
import { isWithinNotificationWindow } from '@/scheduler/timeWindow';
import type { AppSettings } from '@/config/settings';

const settings: AppSettings = {
  officeTimezone: 'America/Los_Angeles',
  notificationHour: 12,
  weekendNotificationsAllowed: false,
  slackNotificationChannel: 'C_TEST',
  adminSlackIds: ['U_ADMIN'],
};

describe('isWithinNotificationWindow', () => {
  it('allows an ordinary notification at the configured hour on a weekday', () => {
    const weekdayNoonPt = new Date('2026-04-15T19:00:00.000Z'); // Wednesday, noon PT
    expect(isWithinNotificationWindow(weekdayNoonPt, settings, 'SOIL_CHECK')).toBe(true);
  });

  it('blocks an ordinary notification outside the configured hour', () => {
    const weekdayMorningPt = new Date('2026-04-15T15:00:00.000Z'); // 8am PT
    expect(isWithinNotificationWindow(weekdayMorningPt, settings, 'SOIL_CHECK')).toBe(false);
  });

  // Case 25: weekend notification suppression
  it('blocks an ordinary notification on the weekend when weekend notifications are disallowed', () => {
    const saturdayNoonPt = new Date('2026-04-18T19:00:00.000Z');
    expect(isWithinNotificationWindow(saturdayNoonPt, settings, 'SOIL_CHECK')).toBe(false);
  });

  it('allows weekend notifications when explicitly enabled in settings', () => {
    const saturdayNoonPt = new Date('2026-04-18T19:00:00.000Z');
    expect(isWithinNotificationWindow(saturdayNoonPt, { ...settings, weekendNotificationsAllowed: true }, 'SOIL_CHECK')).toBe(true);
  });

  // Case 10: urgent health warning bypasses a normal snooze — and here, the time/weekend gate too
  it('always allows URGENT_REVIEW regardless of hour or weekend', () => {
    const saturdayMidnightPt = new Date('2026-04-18T07:00:00.000Z'); // midnight PT Saturday
    expect(isWithinNotificationWindow(saturdayMidnightPt, settings, 'URGENT_REVIEW')).toBe(true);
  });
});
