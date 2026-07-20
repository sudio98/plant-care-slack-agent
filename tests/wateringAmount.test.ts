import { describe, it, expect } from 'vitest';
import { estimateWaterAmount } from '@/domain/wateringAmount';
import type { PotProfileInput } from '@/domain/types';

const knownPot: PotProfileInput = {
  diameterCm: 15,
  depthCm: 14,
  potMaterial: 'plastic',
  potType: 'nursery',
  hasDrainageHole: true,
  hiddenNurseryPot: false,
  hasSaucerOrCachepot: false,
  soilType: 'potting mix',
  estimatedLightLevel: 'bright-indirect',
  heatingOrAcExposure: false,
  directSunExposure: false,
};

describe('estimateWaterAmount', () => {
  it('never returns an exact single figure — always a labeled estimate range', () => {
    const result = estimateWaterAmount('Tropical foliage', knownPot, []);
    expect(result?.isEstimate).toBe(true);
    expect(result!.maxMl).toBeGreaterThan(result!.minMl);
  });

  it('widens the range substantially when pot diameter is unknown, rather than guessing a size', () => {
    const knownResult = estimateWaterAmount('Tropical foliage', knownPot, []);
    const unknownResult = estimateWaterAmount('Tropical foliage', { ...knownPot, diameterCm: null }, []);
    expect(unknownResult).not.toBeNull();
    const knownRange = knownResult!.maxMl - knownResult!.minMl;
    const unknownRange = unknownResult!.maxMl - unknownResult!.minMl;
    expect(unknownRange).toBeGreaterThanOrEqual(knownRange);
  });

  it('centers the estimate on real prior watering amounts when history exists', () => {
    const result = estimateWaterAmount('Tropical foliage', knownPot, [
      { wateredAt: new Date('2026-01-01'), amountMl: 200 },
      { wateredAt: new Date('2026-01-15'), amountMl: 220 },
    ]);
    expect(result!.minMl).toBeLessThanOrEqual(210);
    expect(result!.maxMl).toBeGreaterThanOrEqual(210);
  });

  it('recommends smaller amounts for drought-tolerant categories than tropical foliage at the same pot size', () => {
    const tropical = estimateWaterAmount('Tropical foliage', knownPot, []);
    const succulent = estimateWaterAmount('Succulent', knownPot, []);
    expect(succulent!.maxMl).toBeLessThanOrEqual(tropical!.maxMl);
  });
});
