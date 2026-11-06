import {
  clampIgpQuantity,
  calculateIgpMaximumQuantity,
  calculateIgpQuantityLimit,
  normalizeGatePassString,
} from './create-igp';

describe('normalizeGatePassString', () => {
  it('converts undefined and dash placeholders to empty strings', () => {
    expect(normalizeGatePassString(undefined)).toBe('');
    expect(normalizeGatePassString('—')).toBe('');
    expect(normalizeGatePassString('  ')).toBe('');
  });

  it('trims normal string values', () => {
    expect(normalizeGatePassString('  ABC  ')).toBe('ABC');
  });
});

describe('IGP quantity limits', () => {
  it('calculates maximum quantity as 110% of document quantity', () => {
    expect(calculateIgpMaximumQuantity(100)).toBe(110);
    expect(calculateIgpMaximumQuantity(0)).toBe(0);
  });

  it('allows remaining quantity plus 10% of document quantity', () => {
    expect(calculateIgpQuantityLimit(90, 100)).toBe(100);
    expect(calculateIgpQuantityLimit(null, 100)).toBe(10);
  });

  it('clamps a manually entered quantity to the remaining quantity plus 10%', () => {
    expect(clampIgpQuantity(60000, 500, 1000)).toBe(600);
    expect(clampIgpQuantity(250, 500, 1000)).toBe(250);
  });
});
