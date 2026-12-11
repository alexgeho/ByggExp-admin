import { describe, expect, it } from 'vitest';
import {
  agiDueDate, groupedRows, priceText, rowsFromLine, rowsPayload,
} from './lonearterUtils';

const arts = [
  { code: '11', name: 'Timlön', group: 'lon', priceSource: 'hourlyRate', priceValue: 1, unit: 'tim' },
  { code: '1431', name: 'Övertid 50 %, timlön', group: 'overtid', priceSource: 'hourlyRate', priceValue: 1.5, unit: 'tim' },
  { code: '811', name: 'Traktamente inrikes, heldag', group: 'resor', priceSource: 'skv', skvKey: 'fullDay', priceValue: 1, unit: 'dag' },
  { code: '862', name: 'Måltidsreduktion, lunch eller middag', group: 'resor', priceSource: 'skv', skvKey: 'mealLunch', priceValue: -1, unit: 'st' },
  { code: '61', name: 'Frivillig skatt', group: 'avdrag', priceSource: 'amount', priceValue: 0, unit: 'kr' },
];

describe('lönearter list', () => {
  it('groups rows under a header and filters by group and search', () => {
    expect(groupedRows(arts).map((r) => r.key)).toEqual(['g-lon', '11', 'g-overtid', '1431', 'g-resor', '811', '862', 'g-avdrag', '61']);
    expect(groupedRows(arts, { group: 'resor' }).map((r) => r.key)).toEqual(['g-resor', '811', '862']);
    expect(groupedRows(arts, { search: 'trakt' }).map((r) => r.key)).toEqual(['g-resor', '811']);
  });

  it('says how the amount is counted', () => {
    const skv = { year: 2026, fullDay: 300, mealLunch: 105 };
    expect(priceText(arts[0], skv)).toBe('Timmar × personens timlön');
    expect(priceText(arts[1], skv)).toBe('Timmar × timlön × 1,50');
    expect(priceText(arts[2], skv)).toBe('Dagar × Skatteverkets belopp (2026: 300 kr)');
    expect(priceText(arts[3], skv)).toBe('Antal × Skatteverkets belopp (2026: −105 kr)');
    expect(priceText({ priceSource: 'percent', priceValue: 12 })).toBe('12 % av semestergrundande lön i perioden');
  });
});

describe('lönebesked rows', () => {
  it('reads saved löneart rows and old typed rows', () => {
    const rows = rowsFromLine({
      items: [
        { code: '11', quantity: 160, price: 216.5, amount: 34640 },
        { code: '224', quantity: 12, price: 37238, amount: 4468.56, auto: true },
        { code: '61', quantity: 0, price: 0, amount: -500 },
      ],
    });
    expect(rows.map((r) => [r.code, r.quantity, r.price, r.amount, r.auto])).toEqual([
      ['11', 160, 216.5, 34640, false],
      ['224', 12, 37238, 4468.56, true],
      ['61', null, null, -500, false],
    ]);
    const old = rowsFromLine({ items: [{ type: 'overtime', hours: 4, rate: 300 }, { type: 'other', amount: 1000, label: 'Bonus' }] });
    expect(old.map((r) => [r.code, r.quantity, r.price, r.amount, r.label])).toEqual([
      ['1431', 4, 300, null, ''],
      ['135', null, null, 1000, 'Bonus'],
    ]);
  });

  it('sends rows without the automatic semester row; amount rows as amount', () => {
    const body = rowsPayload([
      { code: '11', quantity: 160, price: null, note: 'Tidrapport' },
      { code: '224', quantity: 12, auto: true },
      { code: '61', quantity: null, amount: 500 },
    ], arts);
    expect(body).toEqual({
      items: [
        { code: '11', note: 'Tidrapport', quantity: 160 },
        { code: '61', amount: 500 },
      ],
    });
  });
});

describe('Skatteverket deadline', () => {
  it('12th next month, 17th in January and August, weekend → Monday', () => {
    expect(agiDueDate('2026-11-25')).toBe('2026-12-14'); // 12 Dec 2026 is a Saturday
    expect(agiDueDate('2026-12-23')).toBe('2027-01-18'); // 17 Jan 2027 is a Sunday
    expect(agiDueDate('2026-07-25')).toBe('2026-08-17');
    expect(agiDueDate('2026-09-25')).toBe('2026-10-12');
  });
});
