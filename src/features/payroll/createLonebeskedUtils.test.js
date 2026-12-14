import { describe, expect, it } from 'vitest';
import { basisHours, basisToItems, defaultPayDate } from './createLonebeskedUtils';

describe('Skapa lönebesked (owner 14.12)', () => {
  const worker = {
    items: [
      { code: 'hours_normal', quantity: 8, unitPrice: 216.5, amount: 1732 },
      { code: 'hours_normal', quantity: 8, unitPrice: 216.5, amount: 1732 },
      { code: 'hours_overtime', quantity: 2, unitPrice: 216.5, amount: 433 },
      { code: 'supplement_overtime', label: 'Övertid 50 %', quantity: 2, unitPrice: 108.25, amount: 216.5 },
      { code: 'mileage_taxfree', quantity: 120, unitPrice: 2.5, amount: 300 },
      { code: 'mileage_taxable', quantity: 120, unitPrice: 0.5, amount: 60 },
      { code: 'per_diem_full_taxfree', quantity: 1, unitPrice: 300, amount: 300 },
      { code: 'vacation_pay', quantity: 12, unitPrice: 1000, amount: 120 },
    ],
  };
  it('turns attested hours into lönebesked rows, never 224 by itself', () => {
    expect(basisToItems(worker)).toEqual([
      { code: '11', quantity: 18, price: 216.5 },
      { code: '110', label: 'Övertid 50 %', quantity: 2, price: 108.25 },
      { code: '821', quantity: 12, price: 25 },
      { code: '822', amount: 60 },
      { code: '811', quantity: 1, price: 300 },
    ]);
    expect(basisHours(worker)).toBe(18);
  });
  it('pays on the 25th of the next month', () => {
    expect(defaultPayDate('2026-11-01')).toBe('2026-12-25');
  });
});
