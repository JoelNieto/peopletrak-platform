import { ConflictException } from '@nestjs/common';
import {
  employees,
  employeeSalaryHistory,
  payrollLines,
  payrollRuns,
  type Tx,
} from '@peopletrak/db';
import {
  calculateDecimoPartida,
  decimoComputable,
  decimoWindow,
  decimoWindowFor,
  type DecimoWindow,
  Dec,
  type LegalTables,
  type PayslipResult,
  selectVersion,
} from '@peopletrak/payroll-engine';
import { and, asc, eq, gte, inArray, isNull, lte } from 'drizzle-orm';
import { shortDate } from '../common/dates';
import { periodName } from './outputs/labels';

type RunRow = typeof payrollRuns.$inferSelect;

const ORDINAL = { 1: '1ª', 2: '2ª', 3: '3ª' } as const;

/** «Décimo tercer mes · 3ª partida 2026». */
export function decimoName(w: Pick<DecimoWindow, 'partida' | 'year'>): string {
  return `Décimo tercer mes · ${ORDINAL[w.partida]} partida ${w.year}`;
}

/** The partida's window and pay date, from the décimo table of its pay year. */
export function partidaWindow(
  tables: LegalTables,
  year: number,
  partida: 1 | 2 | 3,
): DecimoWindow {
  const table = selectVersion('decimo', tables.decimo, `${year}-01-01`);
  return decimoWindow(year, partida, table.data);
}

/** The partida a décimo run pays, from its stored window. */
export function runPartida(tables: LegalTables, run: RunRow): DecimoWindow {
  const year = Number(run.periodEnd.slice(0, 4));
  const table = selectVersion('decimo', tables.decimo, `${year}-01-01`);
  return decimoWindowFor(run.periodEnd, table.data);
}

/**
 * One payslip per employee for a décimo partida (FR-DTM-02): computable
 * earnings ÷ 12 from the company's regular runs that end inside the window,
 * once they are all approved or paid (#33). Employees whose employment ended
 * are paid their décimo in their settlement (FR-LIQ-05), not here.
 */
export async function decimoPayslips(
  tx: Tx,
  run: RunRow,
  tables: LegalTables,
  calculate: (run: () => PayslipResult) => PayslipResult,
): Promise<PayslipResult[]> {
  const window = runPartida(tables, run);
  const sources = await tx
    .select({
      id: payrollRuns.id,
      status: payrollRuns.status,
      frequency: payrollRuns.frequency,
      periodStart: payrollRuns.periodStart,
    })
    .from(payrollRuns)
    .where(
      and(
        eq(payrollRuns.companyId, run.companyId),
        eq(payrollRuns.kind, 'regular'),
        gte(payrollRuns.periodEnd, run.periodStart),
        lte(payrollRuns.periodEnd, run.periodEnd),
      ),
    )
    .orderBy(asc(payrollRuns.periodStart));

  const open = sources.filter(
    (s) => s.status !== 'aprobada' && s.status !== 'pagada',
  );
  if (open.length) {
    throw new ConflictException({
      code: 'DECIMO_OPEN_RUNS',
      message: `Aprueba primero las planillas del período de la partida: ${open.map((o) => periodName(o.frequency, o.periodStart)).join(', ')}.`,
    });
  }
  if (!sources.length) {
    throw new ConflictException({
      code: 'DECIMO_NO_EARNINGS',
      message: `No hay planillas aprobadas entre el ${shortDate(run.periodStart)} y el ${shortDate(run.periodEnd)}: el décimo sale de ellas.`,
    });
  }

  const lines = await tx
    .select({
      employeeId: payrollLines.employeeId,
      result: payrollLines.result,
    })
    .from(payrollLines)
    .innerJoin(employees, eq(employees.id, payrollLines.employeeId))
    .where(
      and(
        inArray(
          payrollLines.payrollRunId,
          sources.map((s) => s.id),
        ),
        isNull(employees.terminationDate),
      ),
    );
  const earnings = new Map<string, Dec>();
  for (const l of lines) {
    const amount = decimoComputable(l.result as PayslipResult);
    earnings.set(
      l.employeeId,
      (earnings.get(l.employeeId) ?? Dec.ZERO).add(amount),
    );
  }
  const ids = [...earnings.keys()];
  if (!ids.length) {
    throw new ConflictException({
      code: 'NO_EMPLOYEES_IN_PERIOD',
      message: 'Nadie tiene ingresos computables en el período de la partida.',
    });
  }

  // The salary in force on the pay date projects the annual ISR.
  const salaries = await tx
    .select({
      employeeId: employeeSalaryHistory.employeeId,
      monthlySalary: employeeSalaryHistory.monthlySalary,
    })
    .from(employeeSalaryHistory)
    .where(
      and(
        inArray(employeeSalaryHistory.employeeId, ids),
        lte(employeeSalaryHistory.validFrom, run.payDate),
      ),
    )
    .orderBy(asc(employeeSalaryHistory.validFrom));
  const salaryOf = new Map(
    salaries.map((s) => [s.employeeId, s.monthlySalary]),
  );

  return ids.map((employeeId) =>
    calculate(() => {
      const result = calculateDecimoPartida(
        {
          employeeId,
          year: window.year,
          partida: window.partida,
          computableEarnings: (earnings.get(employeeId) as Dec).toFixed2(),
          monthlySalary: salaryOf.get(employeeId) ?? '0',
        },
        tables,
      );
      // Paid on the run's date, which may differ from the legal one.
      return { ...result, period: { ...result.period, payDate: run.payDate } };
    }),
  );
}
