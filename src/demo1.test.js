import { calculateDiscount } from './demo1.js';

describe('calculateDiscount', () => {
  test('calculates correct discount', () => {
    expect(calculateDiscount(100, 20)).toBe(80);
  });

  test('throws on invalid types', () => {
    expect(() => calculateDiscount('100', 20)).toThrow();
  });

  test('throws on invalid ranges', () => {
    expect(() => calculateDiscount(100, 150)).toThrow();
  });
});
