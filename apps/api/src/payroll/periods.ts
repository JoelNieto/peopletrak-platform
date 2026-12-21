/**
 * Pay periods (RN-CIC-03): quincenas run from the 1st to the 15th and from the
 * 16th to the last day of the month, so they never cross months; monthly
 * periods run from the 1st to the last day.
 */
import { addDays } from '../common/dates';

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

export interface SalaryEntry {
  validFrom: string;
  monthlySalary: string;
}

/**
 * The days of the period the employee worked, split by the salary in force
 * on each (#21, #22): from the later of period start and hire date to the
 * earlier of period end and exit date (the exit day is worked), cut where a
 * salary change starts. `history` is the employee's salary history, oldest
 * first; neighbouring spans with the same salary are joined.
 */
export function salarySpans(
  period: Period,
  hireDate: string,
  terminationDate: string | null,
  history: SalaryEntry[],
): { monthlySalary: string; from: string; to: string }[] {
  const from = hireDate > period.start ? hireDate : period.start;
  const to =
    terminationDate && terminationDate < period.end
      ? terminationDate
      : period.end;
  const spans: { monthlySalary: string; from: string; to: string }[] = [];
  history.forEach((entry, i) => {
    const next = history[i + 1];
    const entryTo = next ? addDays(next.validFrom, -1) : to;
    const start = entry.validFrom > from ? entry.validFrom : from;
    const end = entryTo < to ? entryTo : to;
    if (start > end) return;
    const last = spans[spans.length - 1];
    if (last && Number(last.monthlySalary) === Number(entry.monthlySalary))
      last.to = end;
    else
      spans.push({ monthlySalary: entry.monthlySalary, from: start, to: end });
  });
  return spans;
}

/**
 * Default cut-off of a run (FR-CIC-14): `cutoffDays` before the pay date,
 * kept inside the period. With 0 days and payment on the period end, the
 * cut-off is the period end.
 */
export function defaultCutoff(
  period: Period,
  payDate: string,
  cutoffDays: number,
): string {
  const day = addDays(payDate, -cutoffDays);
  if (day < period.start) return period.start;
  if (day > period.end) return period.end;
  return day;
}

/** Monday of the week of `iso`: the legal weekly overtime limit counts Monday to Sunday. */
export function weekStart(iso: string): string {
  const weekday = (new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7;
  return addDays(iso, -weekday);
}
