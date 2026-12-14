import dayjs from 'dayjs';

// «Skapa lönebesked» (mockup v2-0, owner OK 14.12): the attested hours of
// the month (GET /payroll-basis items) become lönebesked rows, so a new
// lönebesked starts filled like Fortnox' from its time registration.
//
//   hours_*            → 11  Timlön (the hours, at the agreement's timlön)
//   supplement_*       → 110 Lönetillägg per timme (övertid/OB tillägg)
//   travel_time        → 15  Restid
//   mileage_taxfree    → 821 Milersättning (km ÷ 10 = mil)
//   mileage_taxable    → 822 Milersättning, skattepliktig del (kr)
//   per_diem_full      → 811 Traktamente heldag, half → 8113, taxable → 812
// Semesterersättning, ATK and absence are not added: they are rows the
// admin adds (owner 14.12: 224 only when chosen).

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

const MAP = {
  travel_time: { code: '15', perUnit: true },
  mileage_taxfree: { code: '821', mil: true },
  mileage_taxable: { code: '822', amount: true },
  per_diem_full_taxfree: { code: '811', days: true },
  per_diem_half_taxfree: { code: '8113', days: true },
  per_diem_taxable: { code: '812', amount: true },
};

function target(item) {
  if (/^hours_/.test(item.code)) return { code: '11', perUnit: true };
  if (/^supplement_/.test(item.code)) return { code: '110', perUnit: true, label: item.label };
  return MAP[item.code] || null;
}

// One worker's basis → POST /payroll/manual items (summed per löneart + price).
export function basisToItems(worker) {
  const rows = new Map();
  for (const item of worker?.items || []) {
    const to = target(item);
    if (!to) continue;
    const price = to.mil ? round2((Number(item.unitPrice) || 0) * 10) : round2(item.unitPrice);
    const key = to.amount ? to.code : `${to.code}|${price}|${to.label || ''}`;
    const row = rows.get(key) || {
      code: to.code,
      ...(to.label ? { label: String(to.label).slice(0, 80) } : {}),
      ...(to.amount ? { amount: 0 } : { quantity: 0, ...(price ? { price } : {}) }),
    };
    if (to.amount) row.amount = round2(row.amount + (Number(item.amount) || 0));
    else if (to.mil) row.quantity = round2(row.quantity + (Number(item.quantity) || 0) / 10);
    else row.quantity = round2(row.quantity + (Number(item.quantity) || 0));
    rows.set(key, row);
  }
  return [...rows.values()].filter((r) => (r.amount != null ? r.amount : r.quantity));
}

// Hours of the month for the list (normal + övertid + OB).
export const basisHours = (worker) => round2((worker?.items || [])
  .filter((i) => /^hours_/.test(i.code))
  .reduce((s, i) => s + (Number(i.quantity) || 0), 0));

// Default utbetalningsdag: the 25th of the month after the period.
export const defaultPayDate = (month) => dayjs(month).add(1, 'month').date(25).format('YYYY-MM-DD');
