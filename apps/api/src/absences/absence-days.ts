/**
 * Which unpaid absence days enter a payroll run (FR-AUS-02/03). Pure
 * functions: the queries are in `payroll/absences.ts`.
 */
import type {
  UnpaidAbsenceDay,
  UnpaidAbsences,
} from '@peopletrak/payroll-engine';
import { addDays } from '../common/dates';
import type { Period } from '../payroll/periods';

export interface AbsenceSpan {
  id: string;
  startDate: string;
  endDate: string;
  /** First days paid by the employer; null: all of them. */
  employerDays: number | null;
}

/** Every day from `from` to `to`, both included; none if `to` is earlier. */
export function eachDay(from: string, to: string): string[] {
  const days: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
  return days;
}

/** The days the employer does not pay: the ones after its first `employerDays`. */
export function unpaidDays(a: Omit<AbsenceSpan, 'id'>): string[] {
  return a.employerDays === null
    ? []
    : eachDay(addDays(a.startDate, a.employerDays), a.endDate);
}

const inside = (day: string, p: Period) => p.start <= day && day <= p.end;

/**
 * Splits an employee's pending unpaid days for a run:
 * - `days`: in the run's window (after the previous cut-off, up to its own, #24);
 * - `late`: before it, in a period already closed (RN-AUS-02).
 * A day in no payroll period is left out: Peopletrak never paid it.
 */
export function absencesInRun(input: {
  run: Period;
  /** Same window as the overtime (FR-CIC-14). */
  window: { from: string; to: string };
  hireDate: string;
  terminationDate: string | null;
  /** Approved unpaid days not discounted yet, oldest first. */
  pending: UnpaidAbsenceDay[];
  /** Periods of the approved or paid runs that paid this employee. */
  closed: Period[];
  /** Periods of the company's other runs, still open. */
  open: Period[];
}): UnpaidAbsences | undefined {
  const { run, window } = input;
  const lastDay = input.terminationDate ?? '9999-12-31';
  const pending = input.pending.filter(
    (d) => d.day >= input.hireDate && d.day <= lastDay && d.day <= window.to,
  );
  const wasClosed = (day: string) => input.closed.some((p) => inside(day, p));
  const days = pending.filter(
    (d) =>
      d.day >= window.from &&
      (inside(d.day, run) ||
        wasClosed(d.day) ||
        input.open.some((p) => inside(d.day, p))),
  );
  const late = pending.filter((d) => d.day < window.from && wasClosed(d.day));
  if (days.length === 0 && late.length === 0) return undefined;

  // Vacations are paid apart: only absences leave the whole period unpaid, so
  // a 13-day quincena on vacation keeps the 2 days the ÷ 30 leaves out.
  const absent = new Set(days.filter((d) => !d.vacation).map((d) => d.day));
  const employed = (from: string, to: string) =>
    eachDay(
      from > input.hireDate ? from : input.hireDate,
      to < lastDay ? to : lastDay,
    );
  const all = (list: string[]) =>
    list.length > 0 && list.every((d) => absent.has(d));
  const inPeriod = employed(run.start, run.end);
  const inWindow = employed(window.from, window.to);
  return {
    days,
    late,
    // The whole period, or a whole window at least as long (cut-off before the end).
    wholePeriod:
      all(inPeriod) || (inWindow.length >= inPeriod.length && all(inWindow)),
  };
}
