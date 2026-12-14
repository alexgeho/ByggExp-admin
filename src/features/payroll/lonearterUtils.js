// Lön block 1 (owner approved the mockups 2026-12-11): lönearter and the rows
// of a lönebesked. The backend prices every row (POST/PUT returns the
// figures); these helpers only label and group for the screens.

export const GROUPS = [
  { value: 'lon', label: 'Lön' },
  { value: 'overtid', label: 'Övertid och OB' },
  { value: 'semester', label: 'Semester' },
  { value: 'sjuk', label: 'Sjuk och frånvaro' },
  { value: 'resor', label: 'Traktamente och resor' },
  { value: 'forman', label: 'Förmåner' },
  { value: 'avdrag', label: 'Avdrag efter skatt' },
];

// Typ av rad, with the hint shown under it on the löneart form.
export const KINDS = [
  { value: 'gross', label: 'Bruttolön', hint: 'Skatt och avgift' },
  { value: 'grossDeduction', label: 'Bruttoavdrag', hint: 'Minskar lönen före skatt' },
  { value: 'benefit', label: 'Förmån', hint: 'Skatt, inget betalas ut' },
  { value: 'taxFree', label: 'Skattefri ersättning', hint: 'Läggs till efter skatt' },
  { value: 'netDeduction', label: 'Avdrag efter skatt', hint: 'Dras från nettolönen' },
  { value: 'extraTax', label: 'Extra skatt', hint: 'Frivillig skatt, dras som skatt' },
  { value: 'time', label: 'Endast tid', hint: 'Timmar utan pengar' },
];

export const TAX = [
  { value: 'table', label: 'Tabell' },
  { value: 'oneTime', label: 'Engångsskatt' },
  { value: 'none', label: 'Ingen' },
];

export const AGI_BOXES = [
  { value: '011', label: '011 Kontant ersättning' },
  { value: '012', label: '012 Övriga förmåner' },
  { value: '013', label: '013 Bilförmån' },
  { value: '001', label: '001 Avdragen skatt' },
  { value: '050', label: '050 Bilersättning (kryss)' },
  { value: '051', label: '051 Traktamente (kryss)' },
];

export const PRICE_SOURCES = [
  { value: 'hourlyRate', label: 'Personens timlön × faktor' },
  { value: 'skv', label: 'Skatteverkets belopp' },
  { value: 'percent', label: 'Procent av semestergrundande lön' },
  { value: 'fixed', label: 'Fast à-pris' },
  { value: 'amount', label: 'Belopp skrivs in' },
];

export const SKV_KEYS = [
  { value: 'fullDay', label: 'Heldag inrikes' },
  { value: 'halfDay', label: 'Halvdag inrikes' },
  { value: 'night', label: 'Natt utan logi' },
  { value: 'fullDay70', label: 'Efter 3 mån (70 %)' },
  { value: 'fullDay50', label: 'Efter 2 år (50 %)' },
  { value: 'mealBreakfast', label: 'Reduktion frukost' },
  { value: 'mealLunch', label: 'Reduktion lunch / middag' },
  { value: 'carPrivate', label: 'Milersättning egen bil' },
  { value: 'carCompanyFossil', label: 'Milersättning förmånsbil, bensin/diesel' },
  { value: 'carCompanyEl', label: 'Milersättning förmånsbil, el' },
];

export const UNITS = ['tim', 'dag', 'st', 'mil', '%', 'kr', 'mån'];

export const groupLabel = (v) => GROUPS.find((g) => g.value === v)?.label || v;
export const kindLabel = (v) => KINDS.find((k) => k.value === v)?.label || v;
export const taxLabel = (v) => TAX.find((k) => k.value === v)?.label || v;
export const skvLabel = (v) => SKV_KEYS.find((k) => k.value === v)?.label || v;

const nf = (n, d = 2) => new Intl.NumberFormat('sv-SE', {
  minimumFractionDigits: d, maximumFractionDigits: d,
}).format(Number(n) || 0);
const factorText = (f) => nf(f, Number.isInteger(f) ? 1 : 2);

// «Så räknas beloppet» column / form preview: one short sentence.
export function priceText(l, skvRates) {
  const unit = l.unit === 'tim' ? 'Timmar' : l.unit === 'dag' ? 'Dagar' : l.unit === 'mil' ? 'Mil' : 'Antal';
  const sign = l.priceValue < 0 ? '−' : '';
  switch (l.priceSource) {
    case 'hourlyRate':
      return l.priceValue === 1 || !l.priceValue
        ? `${unit} × personens timlön`
        : `${unit} × timlön × ${factorText(l.priceValue)}`;
    case 'skv': {
      const v = skvRates?.[l.skvKey];
      const amount = v != null ? ` (${skvRates.year}: ${sign}${nf(Math.abs(v * (Math.abs(l.priceValue) || 1)), 0)} kr)` : '';
      return `${unit} × Skatteverkets belopp${amount}`;
    }
    case 'percent':
      return `${nf(l.priceValue, 0)} % av semestergrundande lön i perioden`;
    case 'fixed':
      return l.priceValue ? `${unit} × ${nf(l.priceValue)} kr` : `${unit} × à-pris`;
    default:
      return 'Belopp';
  }
}

export const yesNo = (b) => (b ? 'Ja' : 'Nej');

// Table rows for the Lönearter list: a header row per group, then its rows.
export function groupedRows(lonearter, { group = 'all', search = '' } = {}) {
  const q = search.trim().toLowerCase();
  const visible = lonearter.filter((l) => (group === 'all' || l.group === group)
    && (!q || l.code.includes(q) || l.name.toLowerCase().includes(q)));
  const out = [];
  for (const g of GROUPS) {
    const rows = visible.filter((l) => l.group === g.value);
    if (!rows.length) continue;
    out.push({ key: `g-${g.value}`, isGroup: true, label: g.label });
    out.push(...rows.map((l) => ({ ...l, key: l.code })));
  }
  return out;
}

export const groupCounts = (lonearter) => Object.fromEntries(
  GROUPS.map((g) => [g.value, lonearter.filter((l) => l.group === g.value).length]),
);

// ---- Lönebesked ------------------------------------------------------------

// Sections of the rows table, in order (mockup: Lön / Skattefritt / Förmåner /
// Avdrag efter skatt).
export const SECTIONS = [
  { key: 'cash', label: 'Lön — skatt enligt tabell, arbetsgivaravgift', kinds: ['gross', 'grossDeduction', 'time'] },
  { key: 'benefit', label: 'Förmåner — skatt och avgift, ingen utbetalning', kinds: ['benefit'] },
  { key: 'taxFree', label: 'Skattefritt — ingen skatt, ingen avgift', kinds: ['taxFree'] },
  { key: 'after', label: 'Avdrag efter skatt', kinds: ['netDeduction', 'extraTax'] },
];

let seq = 0;
export const rowKey = () => `lr${(seq += 1)}`;

// Stored run line items → editable rows. Rows of older runs (type only) map
// to their löneart so they can be edited too.
const LEGACY = { normal: '11', overtime: '1431', ob: '147', monthly: '12', other: '135' };
export function rowsFromLine(line) {
  const items = line?.items?.length
    ? line.items
    : line ? [{ type: 'normal', hours: line.hours, rate: line.rate, amount: line.amount }] : [];
  return items.map((i) => {
    const code = i.code || LEGACY[i.type] || '135';
    const hourRow = !i.code && ['normal', 'overtime', 'ob'].includes(i.type);
    return {
      key: rowKey(),
      code,
      quantity: i.code ? (i.quantity || null) : hourRow ? i.hours : null,
      price: i.code ? (i.quantity ? i.price : null) : hourRow ? i.rate : null,
      amount: i.code ? i.amount : hourRow ? null : i.amount,
      label: i.label || '',
      note: i.note || '',
      fromDate: i.fromDate || null,
      toDate: i.toDate || null,
      projectId: i.projectId || null,
      auto: !!i.auto,
    };
  });
}

// Is the row one where the amount is typed (not antal × à-pris)?
export const typesAmount = (art) => !art || art.priceSource === 'amount';

// Rows → PUT /payroll/:id/lines/:userId body. The automatic semester row is
// left out (the backend adds it again); an emptied % row stays to switch it off.
export function rowsPayload(rows, lonearter) {
  const byCode = new Map(lonearter.map((l) => [l.code, l]));
  return {
    items: rows
      .filter((r) => !r.auto && r.code)
      .map((r) => {
        const art = byCode.get(r.code);
        const base = {
          code: r.code,
          ...(r.label ? { label: r.label } : {}),
          ...(r.note ? { note: r.note } : {}),
          ...(r.fromDate ? { fromDate: r.fromDate } : {}),
          ...(r.toDate ? { toDate: r.toDate } : {}),
          ...(r.projectId ? { projectId: r.projectId } : {}),
        };
        if (typesAmount(art) && r.quantity == null) {
          return { ...base, amount: r.amount == null ? 0 : Number(r.amount) };
        }
        return {
          ...base,
          quantity: r.quantity == null ? 0 : Number(r.quantity),
          ...(r.price != null && r.price !== '' ? { price: Number(r.price) } : {}),
        };
      }),
  };
}

// Skatteverket's deadline for skatt + avgifter of pay paid out in `payDate`'s
// month: the 12th of the next month (17th in January and August), moved to
// Monday when it falls on a weekend.
export function agiDueDate(payDate) {
  const d = new Date(`${String(payDate).slice(0, 7)}-01T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + 1);
  const month = d.getUTCMonth();
  d.setUTCDate(month === 0 || month === 7 ? 17 : 12);
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
