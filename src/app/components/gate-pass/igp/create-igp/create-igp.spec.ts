import {
  clampIgpQuantity,
  calculateIgpMaximumQuantity,
  calculateIgpQuantityLimit,
  normalizeGatePassString,
  CreateIgpComponent,
} from './create-igp';
import { createEmptyIgpLineItem } from '../igp.service';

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

  it('preserves a decimal point while the user is entering a fractional quantity', () => {
    const component = Object.create(CreateIgpComponent.prototype) as CreateIgpComponent;
    const line = createEmptyIgpLineItem();
    line.qty = 10;

    const input = document.createElement('input');
    input.type = 'number';
    Object.defineProperty(input, 'value', { configurable: true, value: '0.', writable: true });
    Object.defineProperty(input, 'valueAsNumber', { configurable: true, value: 0 });
    const event = new Event('input');
    Object.defineProperty(event, 'currentTarget', { value: input });

    component.onQuantityInput(line, event);

    expect(line.quantity).toBe(0);
    expect(input.value).toBe('0.');
  });
});
