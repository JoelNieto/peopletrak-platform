const dateFmt = new Intl.DateTimeFormat('es-PA', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
const moneyFmt = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const intFmt = new Intl.NumberFormat('en-US');

/** "2021-03-12" → "12 mar 2021" (design system: dates in tables). */
export function fmtDate(iso: string): string {
  return dateFmt.format(new Date(`${iso}T00:00:00Z`));
}

/** "1850" → "B/. 1,850.00" */
export function fmtBalboas(amount: string | number): string {
  return `B/. ${moneyFmt.format(Number(amount))}`;
}

export function fmtInt(n: number): string {
  return intFmt.format(n);
}

/** 12.27 → "12.3": vacation days, which are earned by fractions. */
export function fmtDays(n: number): string {
  return n.toFixed(1).replace(/^-0\.0$/, '0.0');
}
