const MONTHS = [
  'ene',
  'feb',
  'mar',
  'abr',
  'may',
  'jun',
  'jul',
  'ago',
  'sep',
  'oct',
  'nov',
  'dic',
];

/** `2021-03-12` → `12 mar 2021`, the read-only date format of the design system. */
export function shortDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

/** Today in Panamá, `YYYY-MM-DD`. */
export function todayInPanama(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Panama',
  }).format(now);
}

const pad = (n: number, w = 2) => String(n).padStart(w, '0');

export function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + days));
  return `${pad(date.getUTCFullYear(), 4)}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

/** Moves by whole years, keeping the day when it exists (29 feb 2028 − 1 → 28 feb 2027). */
export function addYears(iso: string, years: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const year = y + years;
  const last = new Date(Date.UTC(year, m, 0)).getUTCDate();
  return `${pad(year, 4)}-${pad(m)}-${pad(Math.min(d, last))}`;
}

/**
 * Accepted ranges for an employee's dates (FRD-09 §5, decided in #20):
 * born from 1930 until 14 years ago (minimum working age); hired from 1950
 * until 90 days ahead (contracts signed in advance).
 */
export function employeeDateRanges(today = todayInPanama()) {
  return {
    birthDate: { min: '1930-01-01', max: addYears(today, -14) },
    hireDate: { min: '1950-01-01', max: addDays(today, 90) },
  };
}

/** Same messages as the web date field (FR-FEC-04). */
export function rangeProblem(
  iso: string,
  range: { min: string; max: string },
): string | null {
  if (iso < range.min)
    return `La fecha debe ser desde el ${shortDate(range.min)}.`;
  if (iso > range.max)
    return `La fecha debe ser hasta el ${shortDate(range.max)}.`;
  return null;
}
