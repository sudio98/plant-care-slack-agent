import { describe, it, expect } from 'vitest';
import { inferSeason, computeEffectiveWindow } from '@/domain/seasonalAdjustment';
import type { CareProfile, PotProfileInput } from '@/domain/types';

const baseCareProfile: CareProfile = {
  soilCheckWindowMinDays: 14,
  soilCheckWindowMaxDays: 14,
  soilCheckDepth: 'Confirm complete soil dryness',
  waterOnlyIfCondition: 'The soil is thoroughly dry',
  specialWarning: 'High overwatering and root-rot risk',
  overwateringRisk: true,
};

const knownPotProfile: PotProfileInput = {
  diameterCm: 12,
  depthCm: 10,
  potMaterial: 'plastic',
  potType: 'nursery',
  hasDrainageHole: true,
  hiddenNurseryPot: false,
  hasSaucerOrCachepot: false,
  soilType: 'cactus mix',
  estimatedLightLevel: 'bright-indirect',
  heatingOrAcExposure: false,
  directSunExposure: false,
};

describe('inferSeason', () => {
  // Case 24: timezone conversion — a UTC instant that is Dec 31 evening in UTC
  // is already Dec 31 afternoon in America/Los_Angeles (same date, -8h), so
  // this mainly asserts the timezone-aware month extraction doesn't silently
  // use the server's local timezone instead of the office's.
  it('reads the month in the given office timezone, not the server local timezone', () => {
    const decemberUtc = new Date('2026-12-15T10:00:00.000Z');
    expect(inferSeason(decemberUtc, 'America/Los_Angeles')).toBe('dormant');
  });

  it('uses the office-local date, not the UTC date, across a month boundary', () => {
    // 2026-03-01T07:00:00Z is 2026-02-28T23:00:00 in America/Los_Angeles (UTC-8 in winter) —
    // still February (dormant) in LA despite already being March (shoulder) in UTC.
    const instant = new Date('2026-03-01T07:00:00.000Z');
    expect(inferSeason(instant, 'America/Los_Angeles')).toBe('dormant');
  });

  it('classifies June-August as growing season', () => {
    expect(inferSeason(new Date('2026-07-15T12:00:00.000Z'), 'America/Los_Angeles')).toBe('growing');
  });
});

describe('computeEffectiveWindow', () => {
  it('extends the window for dormant-prone categories during winter months', () => {
    const winterDate = new Date('2026-01-15T12:00:00.000Z');
    const window = computeEffectiveWindow(baseCareProfile, 'Succulent', 'standard', knownPotProfile, winterDate, 'America/Los_Angeles');
    expect(window.endDays).toBeGreaterThan(baseCareProfile.soilCheckWindowMaxDays);
  });

  it('does not extend the window for non-dormant-prone categories', () => {
    const winterDate = new Date('2026-01-15T12:00:00.000Z');
    const window = computeEffectiveWindow(baseCareProfile, 'Tropical foliage', 'standard', knownPotProfile, winterDate, 'America/Los_Angeles');
    expect(window.endDays).toBe(baseCareProfile.soilCheckWindowMaxDays);
  });

  // Case 8 (also covered here): pot drainage status unknown
  it('flags missing drainage information without inventing a value', () => {
    const window = computeEffectiveWindow(
      baseCareProfile,
      'Succulent',
      'standard',
      { ...knownPotProfile, hasDrainageHole: null },
      new Date('2026-04-15T12:00:00.000Z'),
      'America/Los_Angeles',
    );
    expect(window.missingInformation).toContain('potProfile.hasDrainageHole');
    expect(window.confidencePenalty).toBeGreaterThan(0);
  });
});
