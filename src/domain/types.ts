// Pure domain types for the deterministic decision engine. These are intentionally
// decoupled from Prisma's generated types so the engine (src/domain/*) can be
// unit-tested with plain object literals and has zero dependency on the database
// or Slack — see DESIGN.md Section 6: "The LLM never produces status ... or the
// final notification decision", which is enforced by keeping this module pure.

export type IdentificationConfidence = 'HIGH' | 'MEDIUM_HIGH' | 'MEDIUM' | 'MEDIUM_LOW' | 'LOW';

export type PlantCategory =
  | 'Tropical foliage'
  | 'Tropical vine'
  | 'Succulent'
  | 'Cactus'
  | 'Drought-tolerant rhizomatous plant'
  | 'UNKNOWN';

export type PlantStatus =
  | 'NO_ACTION'
  | 'CHECK_SOIL'
  | 'WATER_IF_DRY'
  | 'WATER_NOW_CONFIRMED'
  | 'WATER_SOON'
  | 'DO_NOT_WATER'
  | 'SOIL_STILL_WET'
  | 'POSSIBLE_OVERWATERING'
  | 'POSSIBLE_UNDERWATERING'
  | 'HEALTH_INSPECTION_REQUIRED'
  | 'MANUAL_REVIEW'
  | 'INSUFFICIENT_DATA';

export type NotificationType =
  | 'SOIL_CHECK'
  | 'WATERING_GUIDANCE'
  | 'WET_SOIL_WARNING'
  | 'HEALTH_WARNING'
  | 'HEALTH_FOLLOW_UP'
  | 'MISSING_INFORMATION'
  | 'URGENT_REVIEW';

export type Priority = 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
export type Confidence = 'LOW' | 'MEDIUM' | 'HIGH';
export type SoilCondition = 'dry' | 'slightly-damp' | 'damp' | 'wet';
export type DrainageObserved = 'NONE' | 'SOME' | 'FULL' | 'UNKNOWN';
export type SeasonalMode = 'standard' | 'dormant_reduced' | 'growing_season';

export interface PotProfileInput {
  diameterCm: number | null;
  depthCm: number | null;
  potMaterial: string | null;
  potType: string | null;
  hasDrainageHole: boolean | null;
  hiddenNurseryPot: boolean | null;
  hasSaucerOrCachepot: boolean | null;
  soilType: string | null;
  estimatedLightLevel: string | null;
  heatingOrAcExposure: boolean | null;
  directSunExposure: boolean | null;
}

export interface CareProfile {
  soilCheckWindowMinDays: number;
  soilCheckWindowMaxDays: number;
  soilCheckDepth: string;
  waterOnlyIfCondition: string;
  specialWarning: string | null;
  overwateringRisk: boolean;
}

export interface PlantProfileInput {
  id: string;
  displayName: string;
  category: PlantCategory;
  identificationConfidence: IdentificationConfidence;
  identificationConfirmed: boolean;
  careProfile: CareProfile;
  potProfile: PotProfileInput;
  seasonalAdjustmentMode: SeasonalMode;
  snoozeUntil: Date | null;
  hasOpenUrgentHealthCase: boolean;
  /** The exact duplicateKey of the plant's most recent PENDING/DELIVERED notification, if any. */
  lastNotificationDuplicateKey: string | null;
  lastNotificationStatus: 'PENDING' | 'DELIVERED' | 'RESOLVED' | 'FAILED' | null;
}

export interface WateringEventInput {
  wateredAt: Date;
  amountMl: number | null;
}

export interface SoilObservationInput {
  observedAt: Date;
  condition: SoilCondition;
}

export interface HealthObservationInput {
  observedAt: Date;
  severity: 'NONE' | 'LOW' | 'MODERATE' | 'HIGH';
}

export interface EnvironmentalReadingInput {
  recordedAt: Date;
  readingType: string;
  value: number;
  unit: string;
}

export interface WaterAmountEstimate {
  minMl: number;
  maxMl: number;
  isEstimate: true;
}

export interface PlantStatusResult {
  plantId: string;
  status: PlantStatus;
  priority: Priority;
  daysSinceWatering: number | null;
  wateringWindowStart: string | null; // ISO date
  wateringWindowEnd: string | null; // ISO date
  estimatedNextCheckDate: string | null; // ISO date
  recommendedWaterAmount: WaterAmountEstimate | null;
  soilCheckDepth: string;
  requiredSoilCondition: string;
  reasons: string[];
  warnings: string[];
  missingInformation: string[];
  confidence: Confidence;
  notificationRequired: boolean;
  notificationType: NotificationType | null;
  duplicateKey: string | null;
  followUpDate: string | null; // ISO date
}
