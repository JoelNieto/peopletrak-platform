import {
  absenceDiscounts,
  absences,
  employees,
  employeeSalaryHistory,
  payrollLines,
  payrollRuns,
  type Tx,
  vacationPayments,
  vacationReturns,
} from '@peopletrak/db';
import {
  addMonths,
  Dec,
  decimoComputable,
  type LegalTables,
  type PayslipResult,
  type VacationPayment,
  type VacationReturn,
} from '@peopletrak/payroll-engine';
import {
  and,
  asc,
  eq,
  gte,
  inArray,
  isNull,
  lt,
  lte,
  min,
  ne,
  sql,
} from 'drizzle-orm';
import { VACATION } from '../absences/absence-types';
import {
  approvedVacations,
  balanceOn,
  payingPeriodEnd,
  vacationTableOn,
} from '../absences/vacation-balance';
import { addDays, shortDate } from '../common/dates';
import { daysBetween, type PayFrequency, periodStartingOn } from './periods';

type RunRef = {
  id: string;
  companyId: string;
  frequency: PayFrequency;
  periodStart: string;
  periodEnd: string;
};

export interface RunVacations {
  /** Vacations this run pays, in full. */
  payments: VacationPayment[];
  /** Why some vacations discounted here are not paid here, if any. */
  paidOutside: string | null;
}

/** Last day of the period after the one that ends on `periodEnd`. */
function nextPeriodEnd(periodEnd: string, frequency: PayFrequency): string {
  return (
    periodStartingOn(frequency, addDays(periodEnd, 1))?.end ??
    addDays(periodEnd, 1)
  );
}

/**
 * The vacations a regular run pays (FR-VAC-04): approved, not paid yet, and
 * starting before the next payroll ends, so the money arrives before the rest
 * does. One approved late is paid by the next run. Vacations that began before
 * the first payroll in Peopletrak were paid outside: only their days count.
 */
export async function vacationsFor(
  tx: Tx,
  run: RunRef,
  staff: { id: string }[],
  tables: LegalTables,
): Promise<Map<string, RunVacations>> {
  const result = new Map<string, RunVacations>();
  if (staff.length === 0) return result;
  const rows = await tx
    .select({
      id: absences.id,
      employeeId: absences.employeeId,
      startDate: absences.startDate,
      endDate: absences.endDate,
      tableVersion: absences.tableVersion,
    })
    .from(absences)
    .leftJoin(vacationPayments, eq(vacationPayments.absenceId, absences.id))
    .where(
      and(
        inArray(
          absences.employeeId,
          staff.map((s) => s.id),
        ),
        eq(absences.type, VACATION),
        eq(absences.status, 'aprobada'),
        isNull(vacationPayments.id),
        lte(absences.startDate, nextPeriodEnd(run.periodEnd, run.frequency)),
      ),
    )
    .orderBy(asc(absences.startDate));
  if (rows.length === 0) return result;

  const ids = [...new Set(rows.map((r) => r.employeeId))];
  const regular = and(
    eq(payrollRuns.companyId, run.companyId),
    eq(payrollRuns.kind, 'regular'),
    ne(payrollRuns.id, run.id),
  );
  const open = await tx
    .select({
      frequency: payrollRuns.frequency,
      periodStart: payrollRuns.periodStart,
      periodEnd: payrollRuns.periodEnd,
    })
    .from(payrollRuns)
    .where(
      and(
        regular,
        inArray(payrollRuns.status, ['borrador', 'calculada', 'en_revision']),
      ),
    );
  const closed = and(
    regular,
    inArray(payrollRuns.status, ['aprobada', 'pagada']),
    inArray(payrollLines.employeeId, ids),
  );
  const firstPaid = new Map(
    (
      await tx
        .select({
          employeeId: payrollLines.employeeId,
          start: min(payrollRuns.periodStart),
        })
        .from(payrollLines)
        .innerJoin(payrollRuns, eq(payrollRuns.id, payrollLines.payrollRunId))
        .where(closed)
        .groupBy(payrollLines.employeeId)
    ).map((r) => [r.employeeId, r.start ?? run.periodStart]),
  );
  const salaries = await tx
    .select({
      employeeId: employeeSalaryHistory.employeeId,
      validFrom: employeeSalaryHistory.validFrom,
      monthlySalary: employeeSalaryHistory.monthlySalary,
    })
    .from(employeeSalaryHistory)
    .where(inArray(employeeSalaryHistory.employeeId, ids))
    .orderBy(asc(employeeSalaryHistory.validFrom));

  for (const v of rows) {
    const own = result.get(v.employeeId) ?? { payments: [], paidOutside: null };
    result.set(v.employeeId, own);
    const first = [
      run.periodStart,
      firstPaid.get(v.employeeId) ?? run.periodStart,
      ...open.map((o) => o.periodStart),
    ].sort()[0];
    if (v.startDate < first) {
      if (v.endDate >= run.periodStart)
        own.paidOutside = `Sus vacaciones empezaron el ${shortDate(v.startDate)}, antes de la primera planilla en Peopletrak: aquí se descuentan sus días, pero no se pagan.`;
      continue;
    }
    // An earlier run still open is the one that pays them.
    if (
      open.some(
        (o) =>
          o.periodEnd < run.periodStart &&
          v.startDate <= nextPeriodEnd(o.periodEnd, o.frequency),
      )
    )
      continue;

    const table = tables.vacation.find(
      (t) => t.version === v.tableVersion,
    )?.data;
    const until = v.startDate < run.periodStart ? v.startDate : run.periodStart;
    const history = salaries.filter((s) => s.employeeId === v.employeeId);
    const paid = await tx
      .select({
        frequency: payrollRuns.frequency,
        result: payrollLines.result,
      })
      .from(payrollLines)
      .innerJoin(payrollRuns, eq(payrollRuns.id, payrollLines.payrollRunId))
      .where(
        and(
          regular,
          inArray(payrollRuns.status, ['aprobada', 'pagada']),
          eq(payrollLines.employeeId, v.employeeId),
          gte(
            payrollRuns.periodEnd,
            addMonths(until, -(table?.averageMonths ?? 11)),
          ),
          lt(payrollRuns.periodEnd, until),
        ),
      );
    own.payments.push({
      absenceId: v.id,
      from: v.startDate,
      to: v.endDate,
      days: daysBetween(v.startDate, v.endDate) + 1,
      monthlySalary: (
        [...history].reverse().find((s) => s.validFrom <= v.startDate) ??
        history[0]
      ).monthlySalary,
      average: paid.length
        ? {
            earnings: Dec.sum(
              paid.map((p) => decimoComputable(p.result as PayslipResult)),
            ).toFixed2(),
            months: paid.reduce(
              (n, p) => n + (p.frequency === 'quincenal' ? 0.5 : 1),
              0,
            ),
          }
        : null,
      tableVersion: v.tableVersion,
    });
  }
  return result;
}

/**
 * Paid vacation days not taken and still to take back, by vacation
 * (FR-CIC-11): the days paid, minus the ones the vacation has now, the ones
 * already taken back, and the ones whose salary a run had discounted — there
 * the vacation pay stands as the salary of the days worked.
 */
export async function vacationDaysOwed(
  tx: Tx,
  absenceIds: string[],
): Promise<Map<string, number>> {
  const owed = new Map<string, number>();
  if (absenceIds.length === 0) return owed;
  const paid = await tx
    .select({
      id: absences.id,
      status: absences.status,
      startDate: absences.startDate,
      endDate: absences.endDate,
      days: vacationPayments.days,
    })
    .from(vacationPayments)
    .innerJoin(absences, eq(absences.id, vacationPayments.absenceId))
    .where(inArray(vacationPayments.absenceId, absenceIds));
  const discounted = await tx
    .select({
      absenceId: absenceDiscounts.absenceId,
      day: absenceDiscounts.day,
    })
    .from(absenceDiscounts)
    .where(inArray(absenceDiscounts.absenceId, absenceIds));
  const returned = await tx
    .select({
      absenceId: vacationReturns.absenceId,
      days: vacationReturns.days,
    })
    .from(vacationReturns)
    .where(inArray(vacationReturns.absenceId, absenceIds));
  for (const p of paid) {
    const annulled = p.status === 'anulada';
    const taken = annulled ? 0 : daysBetween(p.startDate, p.endDate) + 1;
    const worked = discounted.filter(
      (d) => d.absenceId === p.id && (annulled || d.day > p.endDate),
    ).length;
    const back = returned
      .filter((r) => r.absenceId === p.id)
      .reduce((n, r) => n + r.days, 0);
    const days = p.days - taken - worked - back;
    if (days > 0) owed.set(p.id, days);
  }
  return owed;
}

/**
 * What a run takes back of vacations an earlier one paid and the employee did
 * not take (FR-CIC-11), at the price they were paid. If a run between both is
 * still open, that one takes it.
 */
export async function vacationReturnsFor(
  tx: Tx,
  run: RunRef,
  staff: { id: string }[],
): Promise<Map<string, VacationReturn[]>> {
  const result = new Map<string, VacationReturn[]>();
  if (staff.length === 0) return result;
  const rows = await tx
    .select({
      id: absences.id,
      employeeId: absences.employeeId,
      tableVersion: absences.tableVersion,
      start: payrollRuns.periodStart,
      end: payrollRuns.periodEnd,
      result: payrollLines.result,
    })
    .from(vacationPayments)
    .innerJoin(absences, eq(absences.id, vacationPayments.absenceId))
    .innerJoin(payrollRuns, eq(payrollRuns.id, vacationPayments.payrollRunId))
    .innerJoin(
      payrollLines,
      and(
        eq(payrollLines.payrollRunId, vacationPayments.payrollRunId),
        eq(payrollLines.employeeId, absences.employeeId),
      ),
    )
    .where(
      and(
        inArray(
          absences.employeeId,
          staff.map((s) => s.id),
        ),
        lt(payrollRuns.periodEnd, run.periodStart),
      ),
    )
    .orderBy(asc(absences.startDate));
  const owed = await vacationDaysOwed(
    tx,
    rows.map((r) => r.id),
  );
  if (owed.size === 0) return result;
  const open = await tx
    .select({ periodStart: payrollRuns.periodStart })
    .from(payrollRuns)
    .where(
      and(
        eq(payrollRuns.companyId, run.companyId),
        eq(payrollRuns.kind, 'regular'),
        inArray(payrollRuns.status, ['borrador', 'calculada', 'en_revision']),
        lt(payrollRuns.periodStart, run.periodStart),
      ),
    );
  for (const r of rows) {
    const days = owed.get(r.id);
    const base = (r.result as PayslipResult).lines.find(
      (l) => l.vacation?.id === r.id,
    )?.base;
    if (!days || !base || open.some((o) => o.periodStart > r.end)) continue;
    result.set(r.employeeId, [
      ...(result.get(r.employeeId) ?? []),
      {
        absenceId: r.id,
        days,
        base,
        paidIn: { start: r.start, end: r.end },
        tableVersion: r.tableVersion,
      },
    ]);
  }
  return result;
}

/**
 * On approval, writes each employee's pending vacation days at the period end
 * on their payslip, so it always prints the same (FR-VAC-07, RN-SAL-03).
 */
export async function recordVacationBalances(
  tx: Tx,
  run: RunRef,
  tables: LegalTables,
): Promise<void> {
  const table = vacationTableOn(tables, run.periodEnd)?.data;
  if (!table) return;
  const staff = await tx
    .select({
      lineId: payrollLines.id,
      id: employees.id,
      hireDate: employees.hireDate,
      vacationOpeningDate: employees.vacationOpeningDate,
      vacationOpeningDays: employees.vacationOpeningDays,
    })
    .from(payrollLines)
    .innerJoin(employees, eq(employees.id, payrollLines.employeeId))
    .where(eq(payrollLines.payrollRunId, run.id));
  const taken = await approvedVacations(
    tx,
    staff.map((e) => e.id),
  );
  for (const e of staff) {
    const { pending } = balanceOn(
      e,
      taken.get(e.id) ?? [],
      run.periodEnd,
      table,
    );
    const vacationBalance = { days: pending, date: run.periodEnd };
    await tx
      .update(payrollLines)
      .set({
        result: sql`${payrollLines.result} || ${JSON.stringify({ vacationBalance })}::jsonb`,
      })
      .where(eq(payrollLines.id, e.lineId));
  }
}

/**
 * From which period end the runs must be recalculated when a salary changes
 * on `from`: earlier if one already pays vacations that start later (their
 * pay uses the salary of their first day).
 */
export async function reopenFromForSalary(
  tx: Tx,
  employeeId: string,
  from: string,
  frequency: PayFrequency,
): Promise<string> {
  const [next] = await tx
    .select({ start: min(absences.startDate) })
    .from(absences)
    .leftJoin(vacationPayments, eq(vacationPayments.absenceId, absences.id))
    .where(
      and(
        eq(absences.employeeId, employeeId),
        eq(absences.type, VACATION),
        eq(absences.status, 'aprobada'),
        gte(absences.startDate, from),
        isNull(vacationPayments.id),
      ),
    );
  if (!next.start) return from;
  const paying = payingPeriodEnd(next.start, frequency);
  return paying < from ? paying : from;
}
