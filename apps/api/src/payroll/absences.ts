import { ConflictException } from '@nestjs/common';
import {
  absenceDiscounts,
  absences,
  payrollLines,
  payrollRuns,
  type Tx,
  vacationPayments,
  vacationReturns,
} from '@peopletrak/db';
import type {
  LegalTables,
  PayslipResult,
  UnpaidAbsenceDay,
  UnpaidAbsences,
} from '@peopletrak/payroll-engine';
import { and, asc, eq, inArray, lte, ne } from 'drizzle-orm';
import { absencesInRun, unpaidDays } from '../absences/absence-days';
import { findAbsenceType, VACATION } from '../absences/absence-types';
import { daysBetween } from './periods';
import { vacationDaysOwed } from './vacations';

type RunRef = {
  id: string;
  organizationId: string;
  companyId: string;
  periodStart: string;
  periodEnd: string;
};

/**
 * The unpaid days of approved absences each employee brings to a regular run
 * (FR-AUS-02/03): approved, up to the cut-off, and not discounted by an
 * earlier run.
 */
export async function unpaidAbsencesFor(
  tx: Tx,
  run: RunRef,
  window: { from: string; to: string },
  staff: { id: string; hireDate: string; terminationDate: string | null }[],
  salaryOn: (employeeId: string, date: string) => string,
  tables: LegalTables,
): Promise<Map<string, UnpaidAbsences>> {
  const byEmployee = new Map<string, UnpaidAbsences>();
  if (staff.length === 0) return byEmployee;
  const rows = (
    await tx
      .select()
      .from(absences)
      .where(
        and(
          inArray(
            absences.employeeId,
            staff.map((s) => s.id),
          ),
          eq(absences.status, 'aprobada'),
          lte(absences.startDate, window.to),
        ),
      )
      .orderBy(asc(absences.startDate), asc(absences.id))
  ).filter((a) => a.employerDays !== null);
  if (rows.length === 0) return byEmployee;

  const discounted = await tx
    .select({
      absenceId: absenceDiscounts.absenceId,
      day: absenceDiscounts.day,
    })
    .from(absenceDiscounts)
    .where(
      inArray(
        absenceDiscounts.absenceId,
        rows.map((a) => a.id),
      ),
    );
  const done = new Set(discounted.map((d) => `${d.absenceId}|${d.day}`));

  const period = {
    start: payrollRuns.periodStart,
    end: payrollRuns.periodEnd,
  };
  const others = and(
    eq(payrollRuns.companyId, run.companyId),
    eq(payrollRuns.kind, 'regular'),
    ne(payrollRuns.id, run.id),
  );
  const open = await tx
    .select(period)
    .from(payrollRuns)
    .where(
      and(
        others,
        inArray(payrollRuns.status, ['borrador', 'calculada', 'en_revision']),
      ),
    );
  const paid = await tx
    .select({ employeeId: payrollLines.employeeId, ...period })
    .from(payrollLines)
    .innerJoin(payrollRuns, eq(payrollRuns.id, payrollLines.payrollRunId))
    .where(
      and(
        others,
        inArray(payrollRuns.status, ['aprobada', 'pagada']),
        inArray(payrollLines.employeeId, [
          ...new Set(rows.map((a) => a.employeeId)),
        ]),
      ),
    );

  for (const e of staff) {
    const pending = rows
      .filter((a) => a.employeeId === e.id)
      .flatMap((a) =>
        unpaidDays(a)
          .filter((day) => !done.has(`${a.id}|${day}`))
          .map((day): UnpaidAbsenceDay => ({
            absenceId: a.id,
            label: findAbsenceType(tables, a)?.label ?? 'Ausencia',
            day,
            monthlySalary: salaryOn(e.id, day),
            tableVersion: a.tableVersion,
            ...(a.type === VACATION && { vacation: true }),
          })),
      );
    if (pending.length === 0) continue;
    const found = absencesInRun({
      run: { start: run.periodStart, end: run.periodEnd },
      window,
      hireDate: e.hireDate,
      terminationDate: e.terminationDate,
      pending,
      closed: paid.filter((p) => p.employeeId === e.id),
      open,
    });
    if (found) byEmployee.set(e.id, found);
  }
  return byEmployee;
}

/**
 * On approval, records the days each payslip discounted, the vacations it
 * paid and the paid days it took back, so no other run takes them again. Runs inside the approval transaction, with the run
 * locked. If an absence was annulled or shortened, or another run took one of
 * the days first, the payslips are stale and the approval is refused.
 */
export async function settleAbsences(tx: Tx, run: RunRef): Promise<void> {
  const lines = await tx
    .select({ result: payrollLines.result })
    .from(payrollLines)
    .where(eq(payrollLines.payrollRunId, run.id));
  const payLines = lines.flatMap((l) => (l.result as PayslipResult).lines);
  const taken = payLines.flatMap((x) => x.absences ?? []);
  const paid = payLines.flatMap((x) => x.vacation ?? []);
  const returned = payLines.flatMap((x) => x.vacationReturn ?? []);
  const ids = [...new Set([...taken, ...paid, ...returned].map((t) => t.id))];
  if (ids.length === 0) return;
  const current = await tx
    .select()
    .from(absences)
    .where(inArray(absences.id, ids))
    .orderBy(asc(absences.id))
    .for('update');
  const byId = new Map(current.map((a) => [a.id, a]));
  const discounted = await tx
    .select({
      absenceId: absenceDiscounts.absenceId,
      day: absenceDiscounts.day,
    })
    .from(absenceDiscounts)
    .where(inArray(absenceDiscounts.absenceId, ids));
  const done = new Set(discounted.map((d) => `${d.absenceId}|${d.day}`));
  const alreadyPaid = new Set(
    (
      await tx
        .select({ id: vacationPayments.absenceId })
        .from(vacationPayments)
        .where(inArray(vacationPayments.absenceId, ids))
    ).map((p) => p.id),
  );
  const owed = await vacationDaysOwed(
    tx,
    returned.map((r) => r.id),
  );
  const stale =
    returned.some((r) => r.days > (owed.get(r.id) ?? 0)) ||
    taken.some((t) => {
      const a = byId.get(t.id);
      return (
        a?.status !== 'aprobada' ||
        t.days.some((day) => day > a.endDate || done.has(`${t.id}|${day}`))
      );
    }) ||
    paid.some((p) => {
      const a = byId.get(p.id);
      return (
        a?.status !== 'aprobada' ||
        alreadyPaid.has(p.id) ||
        daysBetween(a.startDate, a.endDate) + 1 !== p.days
      );
    });
  if (stale)
    throw new ConflictException({
      code: 'ABSENCES_CHANGED',
      message:
        'Las vacaciones o ausencias cambiaron desde que se calculó la planilla: otra planilla ya tomó esos días o se anuló una. Devuélvela a borrador y vuelve a calcularla.',
    });
  if (taken.length)
    await tx.insert(absenceDiscounts).values(
      taken.flatMap((t) =>
        t.days.map((day) => ({
          organizationId: run.organizationId,
          absenceId: t.id,
          payrollRunId: run.id,
          day,
        })),
      ),
    );
  if (paid.length)
    await tx.insert(vacationPayments).values(
      paid.map((p) => ({
        organizationId: run.organizationId,
        absenceId: p.id,
        payrollRunId: run.id,
        days: p.days,
      })),
    );
  if (returned.length)
    await tx.insert(vacationReturns).values(
      returned.map((r) => ({
        organizationId: run.organizationId,
        absenceId: r.id,
        payrollRunId: run.id,
        days: r.days,
      })),
    );
}
