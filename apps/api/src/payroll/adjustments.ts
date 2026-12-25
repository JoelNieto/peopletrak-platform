import {
  absences,
  employees,
  payrollLines,
  payrollNovelties,
  payrollRuns,
  type Tx,
  vacationPayments,
  vacationReturns,
} from '@peopletrak/db';
import type { PayslipResult } from '@peopletrak/payroll-engine';
import { and, asc, eq } from 'drizzle-orm';
import type { AdjustmentKind } from './payroll-novelties.schemas';

/** A correction of an approved run, made by a later one (FR-CIC-11). */
export interface RunAdjustment {
  /** The run that carries it: until it is approved, it can still change. */
  payrollRunId: string;
  periodStart: string;
  periodEnd: string;
  status: (typeof payrollRuns.$inferSelect)['status'];
  employeeId: string;
  firstName: string;
  lastName: string;
  /** `vacaciones_no_tomadas` comes from the vacations, not from a novedad. */
  kind: AdjustmentKind | 'vacaciones_no_tomadas';
  /** Always positive; the kind says which way. */
  amount: string;
  /** What the novedad says, or null for vacations. */
  description: string | null;
}

/** Everything later runs corrected of this one, oldest first. */
export async function runAdjustments(
  tx: Tx,
  runId: string,
): Promise<RunAdjustment[]> {
  const common = {
    payrollRunId: payrollRuns.id,
    periodStart: payrollRuns.periodStart,
    periodEnd: payrollRuns.periodEnd,
    status: payrollRuns.status,
    employeeId: employees.id,
    firstName: employees.firstName,
    lastName: employees.lastName,
  };
  const novelties = await tx
    .select({
      ...common,
      kind: payrollNovelties.kind,
      amount: payrollNovelties.amount,
      description: payrollNovelties.description,
    })
    .from(payrollNovelties)
    .innerJoin(payrollRuns, eq(payrollRuns.id, payrollNovelties.payrollRunId))
    .innerJoin(employees, eq(employees.id, payrollNovelties.employeeId))
    .where(eq(payrollNovelties.adjustsRunId, runId))
    .orderBy(asc(payrollRuns.periodStart), asc(payrollNovelties.createdAt));
  const returns = await tx
    .select({
      ...common,
      absenceId: vacationReturns.absenceId,
      result: payrollLines.result,
    })
    .from(vacationReturns)
    .innerJoin(
      vacationPayments,
      eq(vacationPayments.absenceId, vacationReturns.absenceId),
    )
    .innerJoin(absences, eq(absences.id, vacationReturns.absenceId))
    .innerJoin(employees, eq(employees.id, absences.employeeId))
    .innerJoin(payrollRuns, eq(payrollRuns.id, vacationReturns.payrollRunId))
    .innerJoin(
      payrollLines,
      and(
        eq(payrollLines.payrollRunId, vacationReturns.payrollRunId),
        eq(payrollLines.employeeId, absences.employeeId),
      ),
    )
    .where(eq(vacationPayments.payrollRunId, runId));
  return [
    ...novelties.map((n) => ({
      ...n,
      kind: n.kind as AdjustmentKind,
      amount: n.amount as string,
    })),
    ...returns.map(({ absenceId, result, ...r }) => ({
      ...r,
      kind: 'vacaciones_no_tomadas' as const,
      amount: (
        (result as PayslipResult).lines.find(
          (l) => l.vacationReturn?.id === absenceId,
        )?.amount ?? '0.00'
      ).replace('-', ''),
      description: null,
    })),
  ].sort((a, b) => a.periodStart.localeCompare(b.periodStart));
}
