/**
 * Pay periods (RN-CIC-03): quincenas run from the 1st to the 15th and from the
 * 16th to the last day of the month, so they never cross months; monthly
 * periods run from the 1st to the last day.
 */
export type PayFrequency = 'quincenal' | 'mensual';

export interface Period {
  start: string;
  end: string;
}

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Last day of the month of `year`-`month` (1–12). */
export function lastDayOfMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function iso(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** The period that starts on `start`, or `null` if no period of that frequency starts that day. */
export function periodStartingOn(
  frequency: PayFrequency,
  start: string,
): Period | null {
  const m = ISO.exec(start);
  if (!m) return null;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (month < 1 || month > 12) return null;
  const last = lastDayOfMonth(year, month);
  if (day === 1)
    return {
      start,
      end: iso(year, month, frequency === 'quincenal' ? 15 : last),
    };
  if (day === 16 && frequency === 'quincenal')
    return { start, end: iso(year, month, last) };
  return null;
}

/** Whole days between two ISO dates (`to` − `from`). */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
}

/**
 * Days of the period the employee was not yet hired or had already left
 * (FRD-03: each is worth monthly salary ÷ 30, so a full period is never
 * more than half a month in a quincena). Calendar days, capped at the
 * period's paid days: 15 in a quincena, 30 in a month.
 */
export function daysOutsideEmployment(
  frequency: PayFrequency,
  period: Period,
  hireDate: string,
  terminationDate: string | null,
): number {
  const cap = frequency === 'quincenal' ? 15 : 30;
  let days = 0;
  if (hireDate > period.start) days += daysBetween(period.start, hireDate);
  if (terminationDate && terminationDate < period.end)
    days += daysBetween(terminationDate, period.end);
  return Math.min(days, cap);
}
