import { describe, it, expect } from 'vitest';
import { parseWateringAmount, soilConditionSchema, snoozeCommandSchema } from '@/schemas/commands';

describe('parseWateringAmount', () => {
  // Case 13: user records watering in milliliters
  it('parses an exact mL amount', () => {
    expect(parseWateringAmount('400ml')).toEqual({ amountMl: 400, amountApprox: null, wateredUntilDrainage: false });
    expect(parseWateringAmount('400 ml')).toEqual({ amountMl: 400, amountApprox: null, wateredUntilDrainage: false });
  });

  // Case 14: user records "watered until drainage"
  it('parses "until drainage" without inventing a number', () => {
    const result = parseWateringAmount('until drainage');
    expect(result.wateredUntilDrainage).toBe(true);
    expect(result.amountMl).toBeNull();
  });

  it('keeps a free-form approximate amount as text, not a fabricated number', () => {
    const result = parseWateringAmount('a small mugful');
    expect(result.amountMl).toBeNull();
    expect(result.amountApprox).toBe('a small mugful');
  });

  it('returns nulls when no amount is given at all', () => {
    expect(parseWateringAmount(undefined)).toEqual({ amountMl: null, amountApprox: null, wateredUntilDrainage: false });
    expect(parseWateringAmount('')).toEqual({ amountMl: null, amountApprox: null, wateredUntilDrainage: false });
  });
});

describe('soilConditionSchema', () => {
  it('accepts the four known conditions', () => {
    for (const c of ['dry', 'slightly-damp', 'damp', 'wet']) {
      expect(soilConditionSchema.safeParse(c).success).toBe(true);
    }
  });

  // Case 22: Slack command has invalid input
  it('rejects an invalid soil condition', () => {
    expect(soilConditionSchema.safeParse('soaking').success).toBe(false);
  });
});

describe('snoozeCommandSchema', () => {
  it('accepts a valid plant name and day count', () => {
    const result = snoozeCommandSchema.safeParse({ plantName: 'Tropic Snow', days: '3' });
    expect(result.success).toBe(true);
  });

  // Case 22: Slack command has invalid input
  it('rejects a non-numeric or out-of-range day count', () => {
    expect(snoozeCommandSchema.safeParse({ plantName: 'Tropic Snow', days: 'soon' }).success).toBe(false);
    expect(snoozeCommandSchema.safeParse({ plantName: 'Tropic Snow', days: '0' }).success).toBe(false);
    expect(snoozeCommandSchema.safeParse({ plantName: 'Tropic Snow', days: '9999' }).success).toBe(false);
  });

  it('rejects an empty plant name', () => {
    expect(snoozeCommandSchema.safeParse({ plantName: '', days: '3' }).success).toBe(false);
  });
});
