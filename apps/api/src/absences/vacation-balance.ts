/**
 * Vacation balances (FR-VAC-01/02): what an employee earned, took and has
 * pending on a date. Never stored, except on approved payslips (FR-VAC-07).
 */
import { absences, type Tx } from '@peopletrak/db';
import {
  LegalTableError,
  type LegalTables,
  nextVacationPeriod,
  selectVersion,
  vacationAccrued,
  type VacationTable,
} from '@peopletrak/payroll-engine';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { addDays } from '../common/dates';
import { daysBetween, type PayFrequency } from '../payroll/periods';
import { VACATION } from './absence-types';

export interface VacationSpan {
  id: string;
  startDate: string;
  endDate: string;
}

/** The fields of an employee a balance is worked out from. */
export interface VacationFacts {
  hireDate: string;
  vacationOpeningDate: string | null;
  vacationOpeningDays: string | null;
}

export interface VacationBalance {
  /** Opening balance plus the days earned since, or all since the hire date. */
  earned: number;
  /** Approved days up to the date. */
  taken: number;
  /** Approved days after it. */
  scheduled: number;
  /** Earned − taken. */
  pending: number;
  /** Pending − scheduled: what can still be asked for. */
  available: number;
  /** When the next full period of work is completed. */
  nextPeriod: string;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Days of the span between two dates, all included. */
function daysWithin(s: VacationSpan, from: string, to: string): number {
  const start = s.startDate > from ? s.startDate : from;
  const end = s.endDate < to ? s.endDate : to;
  return start > end ? 0 : daysBetween(start, end) + 1;
}

/** The balance at the end of `date`, given the approved vacations. */
export function balanceOn(
  e: VacationFacts,
  approved: VacationSpan[],
  date: string,
  table: VacationTable,
): VacationBalance {
  const accrued = (day: string) => vacationAccrued(e.hireDate, day, table);
  // Vacations up to the opening date are already in the opening balance.
  const opening =
    e.vacationOpeningDate !== null && e.vacationOpeningDate <= date
      ? { date: e.vacationOpeningDate, days: Number(e.vacationOpeningDays) }
      : null;
  const from = opening ? addDays(opening.date, 1) : e.hireDate;
  const sum = (a: string, b: string) =>
    approved.reduce((n, s) => n + daysWithin(s, a, b), 0);
  const earned = round2(
    opening
      ? opening.days + accrued(date) - accrued(opening.date)
      : accrued(date),
  );
  const taken = sum(from, date);
  const scheduled = sum(addDays(date, 1), '9999-12-31');
  return {
    earned,
    taken,
    scheduled,
    pending: round2(earned - taken),
    available: round2(earned - taken - scheduled),
    nextPeriod: nextVacationPeriod(e.hireDate, date, table),
  };
}

/** The vacation table in force on `date`, or none. */
export function vacationTableOn(tables: LegalTables, date: string) {
  try {
    return selectVersion('vacation', tables.vacation, date);
  } catch (err) {
    if (err instanceof LegalTableError) return null;
    throw err;
  }
}

/** The approved vacations of some employees, oldest first. */
export async function approvedVacations(
  tx: Tx,
  employeeIds: string[],
): Promise<Map<string, VacationSpan[]>> {
  const byEmployee = new Map<string, VacationSpan[]>();
  if (employeeIds.length === 0) return byEmployee;
  const rows = await tx
    .select({
      id: absences.id,
      employeeId: absences.employeeId,
      startDate: absences.startDate,
      endDate: absences.endDate,
    })
    .from(absences)
    .where(
      and(
        inArray(absences.employeeId, employeeIds),
        eq(absences.type, VACATION),
        eq(absences.status, 'aprobada'),
      ),
    )
    .orderBy(asc(absences.startDate));
  for (const { employeeId, ...span } of rows)
    byEmployee.set(employeeId, [...(byEmployee.get(employeeId) ?? []), span]);
  return byEmployee;
}

/**
 * End of the last period before the one `start` falls in: the run that ends
 * that day pays the vacations, so the money is there before they begin.
 */
export function payingPeriodEnd(start: string, frequency: PayFrequency) {
  const secondHalf = frequency === 'quincenal' && Number(start.slice(8)) > 15;
  return addDays(`${start.slice(0, 7)}-${secondHalf ? '16' : '01'}`, -1);
}
