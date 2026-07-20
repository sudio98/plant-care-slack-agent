import type { CareProfile, PlantCategory, PotProfileInput, SeasonalMode } from '@/domain/types';

export interface EffectiveWindow {
  startDays: number;
  endDays: number;
  reasons: string[];
  confidencePenalty: number; // 0, 1, or 2 — number of confidence "steps" to drop
  missingInformation: string[];
}

const DORMANT_PRONE_CATEGORIES: PlantCategory[] = [
  'Succulent',
  'Cactus',
  'Drought-tolerant rhizomatous plant',
];

/**
 * Northern-hemisphere seasonal approximation (the office is in San Francisco —
 * see data/registry.json global_settings.office_timezone). December-February is
 * treated as the low-light/dormant window; June-August as active growth. This is
 * a documented simplification, not a claim of botanical precision, and only ever
 * widens/narrows windows — it never overrides an explicit user soil report.
 */
export function inferSeason(currentDate: Date, officeTimezone: string): 'dormant' | 'growing' | 'shoulder' {
  const month = Number(
    new Intl.DateTimeFormat('en-US', { timeZone: officeTimezone, month: 'numeric' }).format(currentDate),
  );
  if (month === 12 || month === 1 || month === 2) return 'dormant';
  if (month >= 6 && month <= 8) return 'growing';
  return 'shoulder';
}

/**
 * Widens or narrows the plant's base soil-check window based on season, category,
 * and known pot/environment modifiers. Never speculatively shortens a window from
 * unknown data — unknowns only ever reduce confidence, per DESIGN.md Section 6.4.
 */
export function computeEffectiveWindow(
  careProfile: CareProfile,
  category: PlantCategory,
  seasonalAdjustmentMode: SeasonalMode,
  potProfile: PotProfileInput,
  currentDate: Date,
  officeTimezone: string,
): EffectiveWindow {
  let startDays = careProfile.soilCheckWindowMinDays;
  let endDays = careProfile.soilCheckWindowMaxDays;
  const reasons: string[] = [];
  const missingInformation: string[] = [];
  let confidencePenalty = 0;

  const season = seasonalAdjustmentMode === 'standard' ? inferSeason(currentDate, officeTimezone) : seasonalAdjustmentMode === 'dormant_reduced' ? 'dormant' : 'growing';

  if (season === 'dormant' && DORMANT_PRONE_CATEGORIES.includes(category)) {
    const extensionDays = category === 'Cactus' ? 7 : 5;
    endDays += extensionDays;
    reasons.push(
      `Dormant-season extension applied (+${extensionDays}d) for ${category.toLowerCase()} during low-light months`,
    );
  } else if (season === 'growing' && DORMANT_PRONE_CATEGORIES.includes(category)) {
    reasons.push('Growing-season window kept at base — no extension applied');
  }

  if (potProfile.hasDrainageHole === null) {
    confidencePenalty += 1;
    missingInformation.push('potProfile.hasDrainageHole');
  } else if (potProfile.hasDrainageHole === false) {
    endDays = Math.max(startDays, endDays - 2);
    reasons.push('No drainage hole confirmed — window narrowed to reduce standing-water risk');
  }

  if (potProfile.heatingOrAcExposure === true) {
    startDays = Math.max(1, startDays - 1);
    endDays = Math.max(startDays, endDays - 1);
    reasons.push('Heating/AC exposure confirmed — window shortened for faster moisture loss');
  } else if (potProfile.heatingOrAcExposure === null && careProfile.specialWarning?.toLowerCase().includes('heater')) {
    confidencePenalty += 1;
    missingInformation.push('potProfile.heatingOrAcExposure');
  }

  if (potProfile.diameterCm === null) {
    missingInformation.push('potProfile.diameterCm');
  }
  if (potProfile.soilType === null) {
    missingInformation.push('potProfile.soilType');
  }

  return {
    startDays,
    endDays,
    reasons,
    confidencePenalty: Math.min(confidencePenalty, 2),
    missingInformation,
  };
}
