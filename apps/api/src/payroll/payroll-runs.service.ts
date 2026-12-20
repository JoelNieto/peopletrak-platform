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
  payrollRuns,
  type Tx,
  withTenant,
} from '@peopletrak/db';
import {
  calculateRegularPayslip,
  type LegalTables,
  LegalTableError,
  type PayAlert,
  type PayslipResult,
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
import { daysOutsideEmployment, periodStartingOn } from './periods';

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
export type RunAlert = PayAlert | { code: 'NO_BANK_ACCOUNT'; message: string };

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

export interface PayrollRunDetail extends PayrollRunSummary {
  previousRun: { id: string; periodStart: string; periodEnd: string } | null;
  alertCount: number;
  lines: PayrollRunLine[];
  /** Names of the members who created, calculated, sent, returned or approved the run. */
  people: Record<string, string>;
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

function runNotFound() {
  return new NotFoundException({
    code: 'PAYROLL_RUN_NOT_FOUND',
    message: 'No encontramos esa planilla.',
  });
}

function invalidTransition(status: PayrollStatus, verb: string) {
  return new ConflictException({
    code: 'INVALID_PAYROLL_TRANSITION',
    message: `La planilla está ${STATUS_LABEL[status]}; no se puede ${verb}.`,
  });
}

function fieldError(field: string, message: string) {
  return new BadRequestException({
    code: 'VALIDATION_FAILED',
    message: 'Revisa los datos marcados.',
    fields: { [field]: message },
  });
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
    try {
      return await withTenant(this.db, m.organizationId, async (tx) => {
        await assertCompanyAccess(tx, m, companyId);
        const [company] = await tx
          .select({ payFrequency: companies.payFrequency })
          .from(companies)
          .where(eq(companies.id, companyId));
        const period = periodStartingOn(
          company.payFrequency,
          input.periodStart,
        );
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
        const [run] = await tx
          .insert(payrollRuns)
          .values({
            organizationId: m.organizationId,
            companyId,
            kind: 'regular',
            frequency: company.payFrequency,
            periodStart: period.start,
            periodEnd: period.end,
            payDate: input.payDate,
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
        throw new ConflictException({
          code: 'PAYROLL_PERIOD_EXISTS',
          message: 'Ya hay una planilla de esta empresa para ese período.',
          fields: { periodStart: 'Este período ya tiene planilla.' },
        });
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

      return {
        ...summary,
        previousRun: previousRun ?? null,
        alertCount: lines.reduce((n, l) => n + l.alerts.length, 0),
        lines,
        people: Object.fromEntries(actors.map((a) => [a.id, a.name])),
      };
    });
  }

  /**
   * Calculates (or recalculates) a draft or calculated run: active employees
   * in the period, the salary in force at the period end, days before hire
   * or after exit unpaid, and the legal tables valid on the period end.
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

      const [company] = await tx
        .select({ riskRate: companies.riskRate })
        .from(companies)
        .where(eq(companies.id, run.companyId));

      const staff = await tx
        .select({
          id: employees.id,
          hireDate: employees.hireDate,
          terminationDate: employees.terminationDate,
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
        );
      if (staff.length === 0) {
        throw new ConflictException({
          code: 'NO_EMPLOYEES_IN_PERIOD',
          message: 'No hay colaboradores activos en este período.',
        });
      }

      const salaries = await tx
        .selectDistinctOn([employeeSalaryHistory.employeeId], {
          employeeId: employeeSalaryHistory.employeeId,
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
          desc(employeeSalaryHistory.validFrom),
        );
      const salaryOf = new Map(
        salaries.map((s) => [s.employeeId, s.monthlySalary]),
      );

      const period = { start: run.periodStart, end: run.periodEnd };
      // Every employee has a salary from the hire date (FR-COL-04), so none is skipped.
      const results = staff.map((e) =>
        calculate(tables, {
          employeeId: e.id,
          monthlySalary: salaryOf.get(e.id) as string,
          frequency: run.frequency,
          period: { ...period, payDate: run.payDate },
          unpaidDays: daysOutsideEmployment(
            run.frequency,
            period,
            e.hireDate,
            e.terminationDate,
          ),
          employerRiskRate: company.riskRate,
        }),
      );

      await tx
        .delete(payrollLines)
        .where(eq(payrollLines.payrollRunId, run.id));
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
      return this.summary(tx, run.id);
    });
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
        status: 'borrador',
        returnedBy: userId,
        returnedAt: new Date(),
        returnComment: input.comment,
        tableVersions: null,
        calculatedBy: null,
        calculatedAt: null,
      },
      // A draft has no lines: it must be calculated again before review.
      (tx, run) =>
        tx.delete(payrollLines).where(eq(payrollLines.payrollRunId, run.id)),
    );
  }

  /** Approves a run in review; from here on it is immutable (RN-CIC-02). */
  approve(m: MembershipContext, userId: string, runId: string) {
    return this.transition(m, runId, ['en_revision'], 'aprobar', {
      status: 'aprobada',
      approvedBy: userId,
      approvedAt: new Date(),
    });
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

function calculate(
  tables: LegalTables,
  input: Parameters<typeof calculateRegularPayslip>[0],
): PayslipResult {
  try {
    return calculateRegularPayslip(input, tables);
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
