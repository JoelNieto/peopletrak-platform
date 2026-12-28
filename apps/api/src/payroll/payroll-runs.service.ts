import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  authUser,
  companies,
  type Database,
  employees,
  employeeSalaryHistory,
  loadLegalTables,
  memberships,
  payrollLines,
  payrollNovelties,
  payrollRuns,
  type Tx,
  withTenant,
} from '@peopletrak/db';
import {
  calculateRegularPayslip,
  type LegalTables,
  type ExtraEarning,
  LegalTableError,
  type OtherDeduction,
  overtimeEarning,
  type PayAlert,
  type PayslipResult,
  type SalaryAdjustment,
} from '@peopletrak/payroll-engine';
import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  gte,
  or,
  sql,
} from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import type { MembershipContext } from '../auth/request-context';
import type { Paginated } from '../common/envelope.interceptor';
import { isUniqueViolation } from '../common/pg-errors';
import { assertCompanyAccess } from '../companies/companies.service';
import { DB } from '../db/db.module';
import { todayInPanama } from '../employees/employees.service';
import type {
  CreatePayrollRunInput,
  ListPayrollRunsQuery,
  MarkPaidInput,
  ReturnPayrollRunInput,
} from './payroll-runs.schemas';
import {
  defaultCutoff,
  periodStartingOn,
  salarySpans,
  weekStart,
} from './periods';
import { addDays, shortDate } from '../common/dates';
import { settleAbsences, unpaidAbsencesFor } from './absences';
import { decimoPayslips, partidaWindow } from './decimo-runs';
import {
  recurringDeductionsFor,
  settleRecurringDeductions,
} from './recurring-deductions';
import { type AdjustmentKind, isAdjustment } from './payroll-novelties.schemas';
import { type RunAdjustment, runAdjustments } from './adjustments';
import {
  recordVacationBalances,
  vacationReturnsFor,
  vacationsFor,
} from './vacations';

type RunRow = typeof payrollRuns.$inferSelect;
export type PayrollStatus = RunRow['status'];

export interface PayrollRunTotals {
  gross: string;
  deductions: string;
  net: string;
  employerCost: string;
}

export interface PayrollRunSummary {
  id: string;
  companyId: string;
  kind: RunRow['kind'];
  frequency: RunRow['frequency'];
  periodStart: string;
  periodEnd: string;
  payDate: string;
  /** Last day whose overtime enters this run (FR-CIC-14). */
  cutoffDate: string;
  status: PayrollStatus;
  employeeCount: number;
  totals: PayrollRunTotals;
  tableVersions: Record<string, string> | null;
  createdBy: string | null;
  calculatedBy: string | null;
  calculatedAt: Date | null;
  submittedBy: string | null;
  submittedAt: Date | null;
  returnedBy: string | null;
  returnedAt: Date | null;
  returnComment: string | null;
  approvedBy: string | null;
  approvedAt: Date | null;
  paidAt: string | null;
  createdAt: Date;
}

/** Alerts after calculating: the engine's plus the ones only the API can see. */
export type RunAlert =
  | PayAlert
  | {
      code:
        'NO_BANK_ACCOUNT' | 'OVERTIME_DAILY_LIMIT' | 'OVERTIME_WEEKLY_LIMIT';
      message: string;
    };

export interface PayrollRunLine {
  employeeId: string;
  firstName: string;
  lastName: string;
  position: string;
  gross: string;
  deductions: string;
  net: string;
  employerCost: string;
  /** Net of the previous approved run, or null if the employee was not in it. */
  previousNet: string | null;
  /** Net − previous net; null when there is nothing to compare with. */
  netDifference: string | null;
  alerts: RunAlert[];
  result: PayslipResult;
}

type NoveltyRow = typeof payrollNovelties.$inferSelect;

export interface PayrollNovelty {
  id: string;
  employeeId: string;
  firstName: string;
  lastName: string;
  kind: NoveltyRow['kind'];
  /** Day of the overtime (#26); null for bonuses and deductions. */
  workDate: string | null;
  overtimeKind: NoveltyRow['overtimeKind'];
  hours: string | null;
  amount: string | null;
  description: string;
  createdBy: string;
  createdAt: Date;
  /** Overtime above the legal daily or weekly limit; it is still paid. */
  warning: string | null;
  /** The approved run an adjustment corrects (FR-CIC-11). */
  adjusts: AdjustableRun | null;
}

export interface AdjustableRun {
  id: string;
  periodStart: string;
  periodEnd: string;
}

export interface PayrollRunDetail extends PayrollRunSummary {
  previousRun: { id: string; periodStart: string; periodEnd: string } | null;
  alertCount: number;
  lines: PayrollRunLine[];
  /** Names of the members who created, calculated, sent, returned or approved the run. */
  people: Record<string, string>;
  /** Overtime, bonuses and manual deductions recorded for this run (FR-NOV-01). */
  novelties: PayrollNovelty[];
  /** Days whose overtime enters this run: after the previous run's cut-off, up to this one's. */
  noveltyWindow: { from: string; to: string };
  /** Employees in the period: the ones a novedad can be recorded for. */
  staff: {
    id: string;
    firstName: string;
    lastName: string;
    position: string;
  }[];
  /** Approved runs an adjustment recorded here can correct, newest first. */
  adjustableRuns: AdjustableRun[];
  /** What later runs corrected of this one (FR-CIC-11). */
  adjustments: RunAdjustment[];
}

const STATUS_LABEL: Record<PayrollStatus, string> = {
  borrador: 'en borrador',
  calculada: 'calculada',
  en_revision: 'en revisión',
  aprobada: 'aprobada',
  pagada: 'pagada',
};

const CLOSED: PayrollStatus[] = ['aprobada', 'pagada'];

/** Sum of a money column, always with two decimals. */
const money = (column: AnyPgColumn) =>
  sql<string>`coalesce(sum(${column}), 0)::numeric(14, 2)::text`;

const summaryColumns = {
  run: payrollRuns,
  employeeCount: count(payrollLines.id),
  gross: money(payrollLines.gross),
  deductions: money(payrollLines.deductions),
  net: money(payrollLines.net),
  employerCost: money(payrollLines.employerCost),
};

function toSummary(row: {
  run: RunRow;
  employeeCount: number;
  gross: string;
  deductions: string;
  net: string;
  employerCost: string;
}): PayrollRunSummary {
  const r = row.run;
  return {
    id: r.id,
    companyId: r.companyId,
    kind: r.kind,
    frequency: r.frequency,
    periodStart: r.periodStart,
    periodEnd: r.periodEnd,
    payDate: r.payDate,
    cutoffDate: r.cutoffDate,
    status: r.status,
    employeeCount: row.employeeCount,
    totals: {
      gross: row.gross,
      deductions: row.deductions,
      net: row.net,
      employerCost: row.employerCost,
    },
    tableVersions: r.tableVersions as Record<string, string> | null,
    createdBy: r.createdBy,
    calculatedBy: r.calculatedBy,
    calculatedAt: r.calculatedAt,
    submittedBy: r.submittedBy,
    submittedAt: r.submittedAt,
    returnedBy: r.returnedBy,
    returnedAt: r.returnedAt,
    returnComment: r.returnComment,
    approvedBy: r.approvedBy,
    approvedAt: r.approvedAt,
    paidAt: r.paidAt,
    createdAt: r.createdAt,
  };
}

export function runNotFound() {
  return new NotFoundException({
    code: 'PAYROLL_RUN_NOT_FOUND',
    message: 'No encontramos esa planilla.',
  });
}

export function invalidTransition(status: PayrollStatus, verb: string) {
  return new ConflictException({
    code: 'INVALID_PAYROLL_TRANSITION',
    message: `La planilla está ${STATUS_LABEL[status]}; no se puede ${verb}.`,
  });
}

export function fieldError(field: string, message: string) {
  return new BadRequestException({
    code: 'VALIDATION_FAILED',
    message: 'Revisa los datos marcados.',
    fields: { [field]: message },
  });
}

/**
 * Employees in a run's period: hired by its end and not gone before its start.
 * The ones the run pays, and the only ones a novedad can be recorded for.
 */
export function staffInPeriod(tx: Tx, run: RunRow) {
  return tx
    .select({
      id: employees.id,
      firstName: employees.firstName,
      lastName: employees.lastName,
      position: employees.position,
      hireDate: employees.hireDate,
      terminationDate: employees.terminationDate,
      weeklyHours: employees.weeklyHours,
    })
    .from(employees)
    .where(
      and(
        eq(employees.companyId, run.companyId),
        lte(employees.hireDate, run.periodEnd),
        or(
          and(
            eq(employees.status, 'activo'),
            isNull(employees.terminationDate),
          ),
          gte(employees.terminationDate, run.periodStart),
        ),
      ),
    )
    .orderBy(asc(employees.lastName), asc(employees.firstName));
}

/**
 * Days whose overtime enters the run (FR-CIC-14): from the day after the
 * previous run's cut-off (or the period start, for the company's first run)
 * to this run's cut-off. Days after the cut-off go to the next run.
 */
export async function noveltyWindow(
  tx: Tx,
  run: RunRow,
): Promise<{ from: string; to: string }> {
  const [previous] = await tx
    .select({ cutoffDate: payrollRuns.cutoffDate })
    .from(payrollRuns)
    .where(
      and(
        eq(payrollRuns.companyId, run.companyId),
        eq(payrollRuns.kind, run.kind),
        lt(payrollRuns.periodEnd, run.periodStart),
      ),
    )
    .orderBy(desc(payrollRuns.periodStart))
    .limit(1);
  return {
    from: previous ? addDays(previous.cutoffDate, 1) : run.periodStart,
    to: run.cutoffDate,
  };
}

/** The company's approved regular runs before this one: the ones it can correct (FR-CIC-11). */
export function adjustableRuns(tx: Tx, run: RunRow): Promise<AdjustableRun[]> {
  return tx
    .select({
      id: payrollRuns.id,
      periodStart: payrollRuns.periodStart,
      periodEnd: payrollRuns.periodEnd,
    })
    .from(payrollRuns)
    .where(
      and(
        eq(payrollRuns.companyId, run.companyId),
        eq(payrollRuns.kind, 'regular'),
        inArray(payrollRuns.status, CLOSED),
        lt(payrollRuns.periodEnd, run.periodStart),
      ),
    )
    .orderBy(desc(payrollRuns.periodStart));
}

const DAILY_OVERTIME_LIMIT = 3;
const WEEKLY_OVERTIME_LIMIT = 9;
const hoursText = (n: number) => String(Math.round(n * 100) / 100);

/**
 * Overtime above the legal limits (#26): more than 3 hours in a day or 9 in a
 * week (Monday to Sunday), counting every run of the employee. They are
 * warnings, not errors: hours worked are always paid.
 */
export async function overtimeLimits(
  tx: Tx,
  novelties: NoveltyRow[],
): Promise<{
  alerts: Map<string, RunAlert[]>;
  warning: (n: NoveltyRow) => string | null;
}> {
  const own = novelties.filter((n) => n.kind === 'horas_extra' && n.workDate);
  const alerts = new Map<string, RunAlert[]>();
  if (own.length === 0) return { alerts, warning: () => null };
  const mondays = own.map((n) => weekStart(n.workDate as string)).sort();
  const all = await tx
    .select({
      employeeId: payrollNovelties.employeeId,
      workDate: payrollNovelties.workDate,
      hours: payrollNovelties.hours,
    })
    .from(payrollNovelties)
    .where(
      and(
        eq(payrollNovelties.kind, 'horas_extra'),
        inArray(payrollNovelties.employeeId, [
          ...new Set(own.map((n) => n.employeeId)),
        ]),
        gte(payrollNovelties.workDate, mondays[0]),
        lte(payrollNovelties.workDate, addDays(mondays[mondays.length - 1], 6)),
      ),
    );
  const day = new Map<string, number>();
  const week = new Map<string, number>();
  const add = (map: Map<string, number>, key: string, hours: number) =>
    map.set(key, (map.get(key) ?? 0) + hours);
  for (const n of all) {
    const date = n.workDate as string;
    add(day, `${n.employeeId}|${date}`, Number(n.hours));
    add(week, `${n.employeeId}|${weekStart(date)}`, Number(n.hours));
  }
  const dailyMessage = (n: NoveltyRow) => {
    const total = day.get(`${n.employeeId}|${n.workDate}`) ?? 0;
    return total > DAILY_OVERTIME_LIMIT
      ? `${hoursText(total)} h extra el ${shortDate(n.workDate as string)}: la ley permite hasta ${DAILY_OVERTIME_LIMIT} por día.`
      : null;
  };
  const weeklyMessage = (n: NoveltyRow) => {
    const monday = weekStart(n.workDate as string);
    const total = week.get(`${n.employeeId}|${monday}`) ?? 0;
    return total > WEEKLY_OVERTIME_LIMIT
      ? `${hoursText(total)} h extra en la semana del ${shortDate(monday)}: la ley permite hasta ${WEEKLY_OVERTIME_LIMIT}.`
      : null;
  };
  for (const n of own) {
    const list = alerts.get(n.employeeId) ?? [];
    const daily = dailyMessage(n);
    const weekly = weeklyMessage(n);
    if (daily && !list.some((a) => a.message === daily))
      list.push({ code: 'OVERTIME_DAILY_LIMIT', message: daily });
    if (weekly && !list.some((a) => a.message === weekly))
      list.push({ code: 'OVERTIME_WEEKLY_LIMIT', message: weekly });
    if (list.length) alerts.set(n.employeeId, list);
  }
  return {
    alerts,
    warning: (n) =>
      n.kind === 'horas_extra' && n.workDate
        ? (dailyMessage(n) ?? weeklyMessage(n))
        : null,
  };
}

/** Calculated values a draft does not have: lines, table versions, who calculated. */
const UNCALCULATED = {
  status: 'borrador',
  tableVersions: null,
  calculatedBy: null,
  calculatedAt: null,
} as const;

/**
 * FR-CIC-05: a change to the novedades of a calculated run sends it back to
 * draft, so it has to be calculated again before review.
 */
export async function reopenIfCalculated(tx: Tx, run: RunRow) {
  if (run.status !== 'calculada') return false;
  await tx.delete(payrollLines).where(eq(payrollLines.payrollRunId, run.id));
  await tx
    .update(payrollRuns)
    .set({ ...UNCALCULATED, updatedAt: new Date() })
    .where(eq(payrollRuns.id, run.id));
  return true;
}

/**
 * Payroll runs (FRD-05): borrador → calculada → en revisión → aprobada →
 * pagada. Every transition is a guarded UPDATE on a locked row, and the
 * database triggers enforce the same lifecycle and immutability underneath.
 */
@Injectable()
export class PayrollRunsService {
  constructor(@Inject(DB) private readonly db: Database) {}

  async list(
    m: MembershipContext,
    companyId: string,
    query: ListPayrollRunsQuery,
  ): Promise<Paginated<PayrollRunSummary>> {
    return withTenant(this.db, m.organizationId, async (tx) => {
      await assertCompanyAccess(tx, m, companyId);
      const where = and(
        eq(payrollRuns.companyId, companyId),
        query.status ? eq(payrollRuns.status, query.status) : undefined,
      );
      const rows = await tx
        .select(summaryColumns)
        .from(payrollRuns)
        .leftJoin(payrollLines, eq(payrollLines.payrollRunId, payrollRuns.id))
        .where(where)
        .groupBy(payrollRuns.id)
        .orderBy(desc(payrollRuns.periodStart), desc(payrollRuns.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize);
      const [{ total }] = await tx
        .select({ total: count() })
        .from(payrollRuns)
        .where(where);
      return {
        items: rows.map(toSummary),
        page: query.page,
        pageSize: query.pageSize,
        total,
      };
    });
  }

  async create(
    m: MembershipContext,
    userId: string,
    companyId: string,
    input: CreatePayrollRunInput,
  ): Promise<PayrollRunSummary> {
    const tables =
      input.kind === 'decimo' ? await loadLegalTables(this.db) : null;
    try {
      return await withTenant(this.db, m.organizationId, async (tx) => {
        await assertCompanyAccess(tx, m, companyId);
        const [company] = await tx
          .select({
            payFrequency: companies.payFrequency,
            cutoffDays: companies.cutoffDays,
          })
          .from(companies)
          .where(eq(companies.id, companyId));
        const dates =
          input.kind === 'decimo'
            ? decimoDates(tables, input)
            : regularDates(company, input);
        const [run] = await tx
          .insert(payrollRuns)
          .values({
            organizationId: m.organizationId,
            companyId,
            kind: input.kind,
            frequency: company.payFrequency,
            ...dates,
            createdBy: userId,
          })
          .returning();
        return toSummary({
          run,
          employeeCount: 0,
          gross: '0.00',
          deductions: '0.00',
          net: '0.00',
          employerCost: '0.00',
        });
      });
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictException(
          input.kind === 'decimo'
            ? {
                code: 'PAYROLL_PERIOD_EXISTS',
                message:
                  'Ya hay una planilla de décimo de esta empresa para esa partida.',
                fields: { partida: 'Esta partida ya tiene planilla.' },
              }
            : {
                code: 'PAYROLL_PERIOD_EXISTS',
                message:
                  'Ya hay una planilla de esta empresa para ese período.',
                fields: { periodStart: 'Este período ya tiene planilla.' },
              },
        );
      }
      throw err;
    }
  }

  async get(m: MembershipContext, runId: string): Promise<PayrollRunDetail> {
    return withTenant(this.db, m.organizationId, async (tx) => {
      const run = await this.findRun(tx, m, runId);

      const [previousRun] = await tx
        .select({
          id: payrollRuns.id,
          periodStart: payrollRuns.periodStart,
          periodEnd: payrollRuns.periodEnd,
        })
        .from(payrollRuns)
        .where(
          and(
            eq(payrollRuns.companyId, run.companyId),
            eq(payrollRuns.kind, run.kind),
            lt(payrollRuns.periodStart, run.periodStart),
            inArray(payrollRuns.status, CLOSED),
          ),
        )
        .orderBy(desc(payrollRuns.periodStart))
        .limit(1);

      // One query at a time: a transaction's connection does not run them in parallel.
      const rows = await tx
        .select({
          line: payrollLines,
          firstName: employees.firstName,
          lastName: employees.lastName,
          position: employees.position,
          hasBankAccount: isNotNull(employees.bankAccountEncrypted),
        })
        .from(payrollLines)
        .innerJoin(employees, eq(employees.id, payrollLines.employeeId))
        .where(eq(payrollLines.payrollRunId, run.id))
        .orderBy(asc(employees.lastName), asc(employees.firstName));
      const previousLines = previousRun
        ? await tx
            .select({
              employeeId: payrollLines.employeeId,
              net: payrollLines.net,
            })
            .from(payrollLines)
            .where(eq(payrollLines.payrollRunId, previousRun.id))
        : [];
      const previousNet = new Map(
        previousLines.map((l) => [l.employeeId, l.net]),
      );

      const novelties = await tx
        .select({
          novelty: payrollNovelties,
          firstName: employees.firstName,
          lastName: employees.lastName,
        })
        .from(payrollNovelties)
        .innerJoin(employees, eq(employees.id, payrollNovelties.employeeId))
        .where(eq(payrollNovelties.payrollRunId, run.id))
        .orderBy(
          asc(employees.lastName),
          asc(employees.firstName),
          asc(payrollNovelties.createdAt),
        );
      const overtime = await overtimeLimits(
        tx,
        novelties.map((n) => n.novelty),
      );

      const lines = rows.map(({ line, hasBankAccount, ...employee }) => {
        const result = line.result as PayslipResult;
        const alerts: RunAlert[] = [...result.alerts];
        if (!hasBankAccount) {
          alerts.push({
            code: 'NO_BANK_ACCOUNT',
            message:
              'Falta la cuenta bancaria: no se podrá incluir en el archivo ACH.',
          });
        }
        alerts.push(...(overtime.alerts.get(line.employeeId) ?? []));
        const prev = previousNet.get(line.employeeId) ?? null;
        return {
          employeeId: line.employeeId,
          ...employee,
          gross: line.gross,
          deductions: line.deductions,
          net: line.net,
          employerCost: line.employerCost,
          previousNet: prev,
          netDifference:
            prev === null ? null : centsToAmount(cents(line.net) - cents(prev)),
          alerts,
          result,
        };
      });

      const summary = await this.summary(tx, run.id);
      const actorIds = [
        summary.createdBy,
        summary.calculatedBy,
        summary.submittedBy,
        summary.returnedBy,
        summary.approvedBy,
      ].filter((id): id is string => Boolean(id));
      // Only members of this organization: a name never leaks across tenants.
      const actors = actorIds.length
        ? await tx
            .select({ id: authUser.id, name: authUser.name })
            .from(memberships)
            .innerJoin(authUser, eq(authUser.id, memberships.userId))
            .where(
              and(
                eq(memberships.organizationId, m.organizationId),
                inArray(memberships.userId, actorIds),
              ),
            )
        : [];

      // Décimo runs take no novedades, so they list no one to record them for.
      const staff = run.kind === 'decimo' ? [] : await staffInPeriod(tx, run);
      const adjustable =
        run.kind === 'decimo' ? [] : await adjustableRuns(tx, run);

      return {
        ...summary,
        previousRun: previousRun ?? null,
        alertCount: lines.reduce((n, l) => n + l.alerts.length, 0),
        lines,
        people: Object.fromEntries(actors.map((a) => [a.id, a.name])),
        novelties: novelties.map(({ novelty: n, firstName, lastName }) => ({
          id: n.id,
          employeeId: n.employeeId,
          firstName,
          lastName,
          kind: n.kind,
          workDate: n.workDate,
          overtimeKind: n.overtimeKind,
          hours: n.hours,
          amount: n.amount,
          description: n.description,
          createdBy: n.createdBy,
          createdAt: n.createdAt,
          warning: overtime.warning(n),
          adjusts: adjustable.find((r) => r.id === n.adjustsRunId) ?? null,
        })),
        noveltyWindow: await noveltyWindow(tx, run),
        staff: staff.map(({ id, firstName, lastName, position }) => ({
          id,
          firstName,
          lastName,
          position,
        })),
        adjustableRuns: adjustable,
        adjustments: await runAdjustments(tx, run.id),
      };
    });
  }

  /**
   * Calculates (or recalculates) a draft or calculated run: active employees
   * in the period, each paid for the days worked at the salary in force on
   * each (#21, #22), and the legal tables valid on the period end.
   */
  async calculate(
    m: MembershipContext,
    userId: string,
    runId: string,
  ): Promise<PayrollRunSummary> {
    const tables = await loadLegalTables(this.db);
    return withTenant(this.db, m.organizationId, async (tx) => {
      const run = await this.findRun(tx, m, runId, true);
      if (run.status !== 'borrador' && run.status !== 'calculada')
        throw invalidTransition(run.status, 'calcular');

      if (run.kind === 'decimo') {
        const results = await decimoPayslips(tx, run, tables, calculate);
        await this.storeResults(tx, m, userId, run, results);
        return this.summary(tx, run.id);
      }

      const [company] = await tx
        .select({ riskRate: companies.riskRate })
        .from(companies)
        .where(eq(companies.id, run.companyId));

      const staff = await staffInPeriod(tx, run);
      if (staff.length === 0) {
        throw new ConflictException({
          code: 'NO_EMPLOYEES_IN_PERIOD',
          message: 'No hay colaboradores activos en este período.',
        });
      }

      const salaries = await tx
        .select({
          employeeId: employeeSalaryHistory.employeeId,
          validFrom: employeeSalaryHistory.validFrom,
          monthlySalary: employeeSalaryHistory.monthlySalary,
        })
        .from(employeeSalaryHistory)
        .where(
          and(
            inArray(
              employeeSalaryHistory.employeeId,
              staff.map((s) => s.id),
            ),
            lte(employeeSalaryHistory.validFrom, run.periodEnd),
          ),
        )
        .orderBy(
          employeeSalaryHistory.employeeId,
          asc(employeeSalaryHistory.validFrom),
        );
      // Oldest first; the last one is in force at the period end.
      const historyOf = new Map<string, typeof salaries>();
      for (const s of salaries)
        historyOf.set(s.employeeId, [
          ...(historyOf.get(s.employeeId) ?? []),
          s,
        ]);

      const novelties = await tx
        .select()
        .from(payrollNovelties)
        .where(eq(payrollNovelties.payrollRunId, run.id))
        .orderBy(asc(payrollNovelties.createdAt));
      const inPeriod = new Set(staff.map((e) => e.id));
      const window = await noveltyWindow(tx, run);
      const outside = novelties.find(
        (n) =>
          n.workDate && (n.workDate < window.from || n.workDate > window.to),
      );
      if (outside) {
        throw new ConflictException({
          code: 'NOVELTY_OUTSIDE_CUTOFF',
          message: `Hay horas extra del ${shortDate(outside.workDate as string)}, fuera de esta planilla: entran las del ${shortDate(window.from)} al ${shortDate(window.to)}. Corrígelas antes de calcular.`,
        });
      }
      if (novelties.some((n) => !inPeriod.has(n.employeeId))) {
        throw new ConflictException({
          code: 'NOVELTY_OUTSIDE_PERIOD',
          message:
            'Hay novedades de colaboradores que ya no están en este período. Quítalas antes de calcular.',
        });
      }

      const owed = await recurringDeductionsFor(
        tx,
        run,
        staff.map((e) => e.id),
      );
      const salaryOn = (employeeId: string, date: string) => {
        const history = historyOf.get(employeeId) ?? [];
        return (
          [...history].reverse().find((h) => h.validFrom <= date) ?? history[0]
        ).monthlySalary;
      };
      const absent = await unpaidAbsencesFor(
        tx,
        run,
        window,
        staff,
        salaryOn,
        tables,
      );
      const onVacation = await vacationsFor(tx, run, staff, tables);
      const notTaken = await vacationReturnsFor(tx, run, staff);
      const originals = new Map(
        (await adjustableRuns(tx, run)).map((r) => [r.id, r]),
      );
      const period = { start: run.periodStart, end: run.periodEnd };
      // Every employee has a salary from the hire date (FR-COL-04), so none is skipped.
      const results = staff.map((e) =>
        calculate(() => {
          const history = historyOf.get(e.id) ?? [];
          const monthlySalary = history[history.length - 1].monthlySalary;
          const own = novelties.filter((n) => n.employeeId === e.id);
          const vacations = onVacation.get(e.id);
          const result = calculateRegularPayslip(
            {
              employeeId: e.id,
              monthlySalary,
              frequency: run.frequency,
              period: { ...period, payDate: run.payDate },
              salarySpans: salarySpans(
                period,
                e.hireDate,
                e.terminationDate,
                history,
              ),
              ...noveltyLines(own, {
                salaryOn: (date) => salaryOn(e.id, date),
                weeklyHours: e.weeklyHours,
                tables,
                originals,
              }),
              absences: absent.get(e.id),
              vacations: vacations?.payments,
              vacationReturns: notTaken.get(e.id),
              recurringDeductions: owed.get(e.id),
              employerRiskRate: company.riskRate,
            },
            tables,
          );
          if (vacations?.paidOutside)
            result.alerts.push({
              code: 'VACATION_PAID_OUTSIDE',
              message: vacations.paidOutside,
            });
          return result;
        }),
      );

      await this.storeResults(tx, m, userId, run, results);
      return this.summary(tx, run.id);
    });
  }

  /** Replaces the run's lines with the results and marks it calculated. */
  private async storeResults(
    tx: Tx,
    m: MembershipContext,
    userId: string,
    run: RunRow,
    results: PayslipResult[],
  ) {
    await tx.delete(payrollLines).where(eq(payrollLines.payrollRunId, run.id));
    await tx.insert(payrollLines).values(
      results.map((r) => ({
        organizationId: m.organizationId,
        payrollRunId: run.id,
        employeeId: r.employeeId,
        gross: r.totals.gross,
        deductions: r.totals.deductions,
        net: r.totals.net,
        employerCost: r.totals.employerCost,
        result: r,
      })),
    );
    const tableVersions = Object.assign(
      {},
      ...results.map((r) => r.tableVersions),
    ) as Record<string, string>;
    await tx
      .update(payrollRuns)
      .set({
        status: 'calculada',
        tableVersions,
        calculatedBy: userId,
        calculatedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(payrollRuns.id, run.id));
  }

  /** RR. HH. sends a calculated run to the approver. */
  submit(m: MembershipContext, userId: string, runId: string) {
    return this.transition(m, runId, ['calculada'], 'enviar a revisión', {
      status: 'en_revision',
      submittedBy: userId,
      submittedAt: new Date(),
    });
  }

  /** The approver sends a run in review back to draft, with a required comment. */
  returnToDraft(
    m: MembershipContext,
    userId: string,
    runId: string,
    input: ReturnPayrollRunInput,
  ) {
    return this.transition(
      m,
      runId,
      ['en_revision'],
      'devolver a borrador',
      {
        ...UNCALCULATED,
        returnedBy: userId,
        returnedAt: new Date(),
        returnComment: input.comment,
      },
      // A draft has no lines: it must be calculated again before review.
      (tx, run) =>
        tx.delete(payrollLines).where(eq(payrollLines.payrollRunId, run.id)),
    );
  }

  /** Approves a run in review; from here on it is immutable (RN-CIC-02). */
  async approve(m: MembershipContext, userId: string, runId: string) {
    const tables = await loadLegalTables(this.db);
    return this.transition(
      m,
      runId,
      ['en_revision'],
      'aprobar',
      {
        status: 'aprobada',
        approvedBy: userId,
        approvedAt: new Date(),
      },
      // The cuotas leave the saldos, the absence days are marked as discounted
      // and the vacations as paid only now, in the same transaction
      // (FR-NOV-02, FR-AUS-03, FR-VAC-04).
      async (tx, run) => {
        if (run.kind !== 'regular') return;
        await settleRecurringDeductions(tx, run);
        await settleAbsences(tx, run);
        await recordVacationBalances(tx, run, tables);
      },
    );
  }

  /** Records the actual payment date: the only change allowed after approval. */
  markPaid(m: MembershipContext, runId: string, input: MarkPaidInput) {
    if (input.paidAt > todayInPanama())
      throw fieldError('paidAt', 'La fecha de pago no puede ser futura.');
    return this.transition(m, runId, ['aprobada'], 'marcar como pagada', {
      status: 'pagada',
      paidAt: input.paidAt,
    });
  }

  /** Deletes a draft run (FR-CIC-10). */
  async remove(m: MembershipContext, runId: string): Promise<RunRow> {
    return withTenant(this.db, m.organizationId, async (tx) => {
      const run = await this.findRun(tx, m, runId, true);
      if (run.status !== 'borrador')
        throw invalidTransition(run.status, 'borrar');
      await tx
        .delete(payrollNovelties)
        .where(eq(payrollNovelties.payrollRunId, run.id));
      await tx
        .delete(payrollLines)
        .where(eq(payrollLines.payrollRunId, run.id));
      await tx.delete(payrollRuns).where(eq(payrollRuns.id, run.id));
      return run;
    });
  }

  private async transition(
    m: MembershipContext,
    runId: string,
    from: PayrollStatus[],
    verb: string,
    set: Partial<RunRow>,
    before?: (tx: Tx, run: RunRow) => Promise<unknown>,
  ): Promise<PayrollRunSummary & { previousStatus: PayrollStatus }> {
    return withTenant(this.db, m.organizationId, async (tx) => {
      const run = await this.findRun(tx, m, runId, true);
      if (!from.includes(run.status)) throw invalidTransition(run.status, verb);
      await before?.(tx, run);
      await tx
        .update(payrollRuns)
        .set({ ...set, updatedAt: new Date() })
        .where(eq(payrollRuns.id, run.id));
      return {
        ...(await this.summary(tx, run.id)),
        previousStatus: run.status,
      };
    });
  }

  /** The run, if the membership can reach its company; locked for update when asked. */
  private async findRun(
    tx: Tx,
    m: MembershipContext,
    runId: string,
    lock = false,
  ): Promise<RunRow> {
    const query = tx
      .select()
      .from(payrollRuns)
      .where(eq(payrollRuns.id, runId));
    const [run] = lock ? await query.for('update') : await query;
    if (!run || (m.companyIds && !m.companyIds.includes(run.companyId)))
      throw runNotFound();
    return run;
  }

  private async summary(tx: Tx, runId: string): Promise<PayrollRunSummary> {
    const [row] = await tx
      .select(summaryColumns)
      .from(payrollRuns)
      .leftJoin(payrollLines, eq(payrollLines.payrollRunId, payrollRuns.id))
      .where(eq(payrollRuns.id, runId))
      .groupBy(payrollRuns.id);
    return toSummary(row);
  }
}

const NOVELTY_LABEL = {
  bonificacion: 'Bonificación',
  bonificacion_exenta: 'Bonificación exenta',
  descuento: 'Descuento',
};

/** Which side of the payslip each adjustment goes to, and its sign there. */
const ADJUSTMENT: Record<
  AdjustmentKind,
  { salary: boolean; sign: '' | '-'; label: string }
> = {
  ajuste_salario_faltante: { salary: true, sign: '', label: 'Ajuste a favor' },
  ajuste_salario_de_mas: { salary: true, sign: '-', label: 'Ajuste en contra' },
  ajuste_descuento_de_mas: {
    salary: false,
    sign: '-',
    label: 'Devolución de descuento',
  },
  ajuste_descuento_faltante: {
    salary: false,
    sign: '',
    label: 'Descuento pendiente',
  },
};

/**
 * One employee's novedades as payslip lines: overtime priced on the day it
 * was worked (#26), with the salary and the overtime table in force that day;
 * bonuses as taxable earnings, exempt bonuses outside the CSS and SE bases
 * (#25), and manual deductions.
 */
function noveltyLines(
  novelties: NoveltyRow[],
  ctx: {
    salaryOn: (date: string) => string;
    weeklyHours: number;
    tables: LegalTables;
    originals: Map<string, AdjustableRun>;
  },
): {
  extraEarnings: ExtraEarning[];
  otherDeductions: OtherDeduction[];
  salaryAdjustments: SalaryAdjustment[];
} {
  const extraEarnings: ExtraEarning[] = [];
  const otherDeductions: OtherDeduction[] = [];
  const salaryAdjustments: SalaryAdjustment[] = [];
  for (const n of novelties) {
    if (isAdjustment(n.kind)) {
      const { salary, sign, label } = ADJUSTMENT[n.kind];
      const original = ctx.originals.get(n.adjustsRunId as string);
      const line = {
        label: `${label}: ${n.description}`,
        amount: `${sign}${n.amount}`,
        adjusts: { runId: n.adjustsRunId as string },
      };
      const of = original
        ? `Corrige la planilla del ${shortDate(original.periodStart)} al ${shortDate(original.periodEnd)}`
        : 'Corrige una planilla anterior';
      if (salary) salaryAdjustments.push({ ...line, formula: of });
      else
        otherDeductions.push({ ...line, code: 'AJUSTE_DESCUENTO', detail: of });
    } else if (n.kind === 'horas_extra') {
      const date = n.workDate as string;
      const he = overtimeEarning(
        {
          monthlySalary: ctx.salaryOn(date),
          weeklyHours: ctx.weeklyHours,
          // «6 h», not «6.00 h», in the formula.
          hours: String(Number(n.hours)),
          kind: n.overtimeKind as NonNullable<NoveltyRow['overtimeKind']>,
          date,
        },
        ctx.tables,
      );
      extraEarnings.push({
        ...he,
        formula: `${he.formula} · ${shortDate(date)} · ${n.description}`,
      });
    } else if (n.kind === 'bonificacion') {
      extraEarnings.push({
        code: 'BONIFICACION',
        label: `${NOVELTY_LABEL.bonificacion}: ${n.description}`,
        amount: n.amount as string,
        formula: 'Monto registrado en las novedades',
      });
    } else if (n.kind === 'bonificacion_exenta') {
      // Not salary for the CSS (#25): outside the CSS and SE bases, still ISR.
      extraEarnings.push({
        code: 'BONIFICACION_EXENTA',
        label: `${NOVELTY_LABEL.bonificacion_exenta}: ${n.description}`,
        amount: n.amount as string,
        subjectToCss: false,
        subjectToSe: false,
        formula:
          'Monto registrado en las novedades · sin CSS ni Seguro Educativo; paga ISR',
      });
    } else {
      otherDeductions.push({
        code: 'DESCUENTO',
        label: `${NOVELTY_LABEL.descuento}: ${n.description}`,
        amount: n.amount as string,
        detail: 'Monto registrado en las novedades',
      });
    }
  }
  return { extraEarnings, otherDeductions, salaryAdjustments };
}

function calculate(run: () => PayslipResult): PayslipResult {
  try {
    return run();
  } catch (err) {
    if (err instanceof LegalTableError) {
      throw new UnprocessableEntityException({
        code: 'LEGAL_TABLES_UNAVAILABLE',
        message: `No hay tablas legales vigentes para este período: ${err.message}.`,
      });
    }
    throw err;
  }
}

const cents = (amount: string) => Math.round(Number(amount) * 100);
const centsToAmount = (c: number) => (c / 100).toFixed(2);

/** Period, pay date and cut-off of a regular run (FR-CIC-01, FR-CIC-14). */
function regularDates(
  company: { payFrequency: 'quincenal' | 'mensual'; cutoffDays: number },
  input: Extract<CreatePayrollRunInput, { kind: 'regular' }>,
) {
  const period = periodStartingOn(company.payFrequency, input.periodStart);
  if (!period) {
    throw fieldError(
      'periodStart',
      company.payFrequency === 'quincenal'
        ? 'Una quincena empieza el día 1 o el 16.'
        : 'Un período mensual empieza el día 1.',
    );
  }
  if (input.payDate < period.start) {
    throw fieldError(
      'payDate',
      'La fecha de pago no puede ser anterior al período.',
    );
  }
  const cutoffDate =
    input.cutoffDate ??
    defaultCutoff(period, input.payDate, company.cutoffDays);
  if (cutoffDate < period.start || cutoffDate > period.end) {
    throw fieldError(
      'cutoffDate',
      `El corte debe estar dentro del período, del ${shortDate(period.start)} al ${shortDate(period.end)}.`,
    );
  }
  if (cutoffDate > input.payDate) {
    throw fieldError(
      'cutoffDate',
      'El corte no puede ser después de la fecha de pago.',
    );
  }
  return {
    periodStart: period.start,
    periodEnd: period.end,
    payDate: input.payDate,
    cutoffDate,
  };
}

/**
 * A décimo partida's window from the legal table (FR-DTM-01); paid on its
 * legal date unless another is given, never before the window ends.
 */
function decimoDates(
  tables: LegalTables | null,
  input: Extract<CreatePayrollRunInput, { kind: 'decimo' }>,
) {
  let window;
  try {
    window = partidaWindow(tables as LegalTables, input.year, input.partida);
  } catch (err) {
    if (err instanceof LegalTableError)
      throw fieldError(
        'year',
        `No hay tabla de décimo vigente para ${input.year}.`,
      );
    throw err;
  }
  const payDate = input.payDate ?? window.payDate;
  if (payDate < window.to) {
    throw fieldError(
      'payDate',
      `El décimo se paga después de cerrar la partida, el ${shortDate(window.to)} o más tarde.`,
    );
  }
  return {
    periodStart: window.from,
    periodEnd: window.to,
    payDate,
    // Décimo runs have no novedades: the cut-off is the window's end.
    cutoffDate: window.to,
  };
}
