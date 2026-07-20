import type { PlantCategory, PotProfileInput, WateringEventInput, WaterAmountEstimate } from '@/domain/types';

/**
 * First-pass watering amount estimator (DESIGN.md / spec Section 7). Never
 * returns a single exact figure — always a range labeled as an estimate — and
 * never invents pot dimensions. If pot diameter is unknown, the range widens
 * substantially rather than guessing a number.
 */
export function estimateWaterAmount(
  category: PlantCategory,
  potProfile: PotProfileInput,
  recentWateringEvents: WateringEventInput[],
): WaterAmountEstimate | null {
  const priorAmounts = recentWateringEvents
    .map((e) => e.amountMl)
    .filter((v): v is number => v !== null && v > 0);

  // Learn from history first: if we have real prior amounts for this exact
  // plant, center the estimate on their average rather than a generic formula.
  if (priorAmounts.length > 0) {
    const avg = priorAmounts.reduce((a, b) => a + b, 0) / priorAmounts.length;
    return {
      minMl: Math.round(avg * 0.8),
      maxMl: Math.round(avg * 1.2),
      isEstimate: true,
    };
  }

  if (potProfile.diameterCm === null) {
    // No pot dimension on file — return a wide, conservative range rather than
    // fabricating a diameter. Category still narrows it somewhat.
    return isDroughtTolerant(category)
      ? { minMl: 50, maxMl: 200, isEstimate: true }
      : { minMl: 100, maxMl: 350, isEstimate: true };
  }

  // Rough volumetric heuristic: assume water fills roughly the top third of a
  // cylindrical pot's cross-section once, adjusted for category water needs.
  const radiusCm = potProfile.diameterCm / 2;
  const effectiveDepthCm = potProfile.depthCm ?? potProfile.diameterCm * 0.9;
  const potVolumeMl = Math.PI * radiusCm * radiusCm * effectiveDepthCm; // cm^3 == ml

  const categoryFraction = isDroughtTolerant(category) ? 0.06 : 0.12;
  const center = potVolumeMl * categoryFraction;

  const drainagePenalty = potProfile.hasDrainageHole === false ? 0.7 : 1;

  const minMl = Math.max(20, Math.round(center * 0.7 * drainagePenalty));
  const maxMl = Math.max(minMl + 20, Math.round(center * 1.3 * drainagePenalty));

  return { minMl, maxMl, isEstimate: true };
}

function isDroughtTolerant(category: PlantCategory): boolean {
  return (
    category === 'Succulent' ||
    category === 'Cactus' ||
    category === 'Drought-tolerant rhizomatous plant'
  );
}
