import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  type Database,
  employees,
  payrollRuns,
  recurringDeductionMovements,
  recurringDeductions,
  type Tx,
  withTenant,
} from '@peopletrak/db';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import type { MembershipContext } from '../auth/request-context';
import { shortDate } from '../common/dates';
import { assertCompanyAccess } from '../companies/companies.service';
import { DB } from '../db/db.module';
import { fieldError } from '../payroll/payroll-runs.service';
import type {
  CloseRecurringDeductionInput,
  CreateRecurringDeductionInput,
  UpdateRecurringDeductionInput,
} from './recurring-deductions.schemas';
import { reopenRunsEndingFrom } from './salary.service';

type Row = typeof recurringDeductions.$inferSelect;

export interface DeductionMovement {
  id: string;
  payrollRunId: string;
  periodStart: string;
  periodEnd: string;
  amount: string;
  balanceAfter: string;
  createdAt: Date;
}

export type DeductionView = Omit<Row, 'organizationId' | 'companyId'> & {
  movements: DeductionMovement[];
};

export interface DeductionChange {
  deduction: DeductionView;
  before: Row | null;
  /** Calculated or in-review regular runs sent back to draft because they used the old deduction. */
  reopenedRunIds: string[];
}

/**
 * Loans, creditors and recurring deductions of an employee (FR-NOV-02). The
 * saldo is never edited: it goes down when a run is approved. Changing a
 * deduction sends the calculated and in-review regular runs that include it
 * back to draft (RN-NOV-07), like a salary change (RN-COL-06).
 */
@Injectable()
export class RecurringDeductionsService {
  constructor(@Inject(DB) private readonly db: Database) {}

  list(
    m: MembershipContext,
    companyId: string,
    employeeId: string,
  ): Promise<DeductionView[]> {
    return withTenant(this.db, m.organizationId, async (tx) => {
      await this.findEmployee(tx, m, companyId, employeeId);
      const rows = await tx
        .select()
        .from(recurringDeductions)
        .where(eq(recurringDeductions.employeeId, employeeId))
        .orderBy(
          asc(recurringDeductions.status),
          desc(recurringDeductions.startDate),
          asc(recurringDeductions.id),
        );
      return this.withMovements(tx, rows);
    });
  }

  create(
    m: MembershipContext,
    userId: string,
    companyId: string,
    employeeId: string,
    input: CreateRecurringDeductionInput,
  ): Promise<DeductionChange> {
    return withTenant(this.db, m.organizationId, async (tx) => {
      const employee = await this.findEmployee(tx, m, companyId, employeeId);
      if (employee.status !== 'activo')
        throw new ConflictException({
          code: 'EMPLOYEE_INACTIVE',
          message:
            'No se puede registrar un descuento a un colaborador inactivo.',
        });
      if (input.startDate < employee.hireDate)
        throw fieldError(
          'startDate',
          `Ingresó el ${shortDate(employee.hireDate)}: elige una fecha desde ese día.`,
        );
      const [row] = await tx
        .insert(recurringDeductions)
        .values({
          organizationId: m.organizationId,
          companyId,
          employeeId,
          kind: input.kind,
          creditor: input.creditor,
          description: input.description,
          installment: input.installment,
          originalAmount: input.originalAmount,
          balance: input.originalAmount,
          startDate: input.startDate,
          createdBy: userId,
        })
        .returning();
      const reopenedRunIds = await reopenRunsEndingFrom(
        tx,
        companyId,
        row.startDate,
        'regular',
      );
      return {
        deduction: await this.view(tx, row),
        before: null,
        reopenedRunIds,
      };
    });
  }

  update(
    m: MembershipContext,
    companyId: string,
    employeeId: string,
    deductionId: string,
    input: UpdateRecurringDeductionInput,
  ): Promise<DeductionChange> {
    return withTenant(this.db, m.organizationId, async (tx) => {
      const employee = await this.findEmployee(tx, m, companyId, employeeId);
      const before = await this.findActive(tx, employeeId, deductionId);
      if (Number(input.installment) > Number(before.originalAmount))
        throw fieldError(
          'installment',
          'La cuota no puede ser mayor que el monto total.',
        );
      if (input.startDate !== before.startDate) {
        if (input.startDate < employee.hireDate)
          throw fieldError(
            'startDate',
            `Ingresó el ${shortDate(employee.hireDate)}: elige una fecha desde ese día.`,
          );
        const [moved] = await tx
          .select({ id: recurringDeductionMovements.id })
          .from(recurringDeductionMovements)
          .where(eq(recurringDeductionMovements.deductionId, deductionId))
          .limit(1);
        if (moved)
          throw new ConflictException({
            code: 'DEDUCTION_STARTED',
            message:
              'Ya se descontó en una planilla aprobada: la fecha de inicio no cambia.',
            fields: { startDate: 'Ya se descontó en una planilla aprobada.' },
          });
      }
      const [row] = await tx
        .update(recurringDeductions)
        .set({ ...input, updatedAt: new Date() })
        .where(eq(recurringDeductions.id, deductionId))
        .returning();
      const reopenedRunIds = await reopenRunsEndingFrom(
        tx,
        companyId,
        before.startDate < row.startDate ? before.startDate : row.startDate,
        'regular',
      );
      return { deduction: await this.view(tx, row), before, reopenedRunIds };
    });
  }

  /** Ends an active deduction early: nothing more is discounted, the saldo stays as the record. */
  close(
    m: MembershipContext,
    userId: string,
    companyId: string,
    employeeId: string,
    deductionId: string,
    input: CloseRecurringDeductionInput,
  ): Promise<DeductionChange> {
    return withTenant(this.db, m.organizationId, async (tx) => {
      await this.findEmployee(tx, m, companyId, employeeId);
      const before = await this.findActive(tx, employeeId, deductionId);
      const [row] = await tx
        .update(recurringDeductions)
        .set({
          status: 'cerrado',
          closedAt: new Date(),
          closedBy: userId,
          closedReason: input.reason,
          updatedAt: new Date(),
        })
        .where(eq(recurringDeductions.id, deductionId))
        .returning();
      const reopenedRunIds = await reopenRunsEndingFrom(
        tx,
        companyId,
        before.startDate,
        'regular',
      );
      return { deduction: await this.view(tx, row), before, reopenedRunIds };
    });
  }

  /** The deduction, locked, if it can still change (only an active one can). */
  private async findActive(tx: Tx, employeeId: string, deductionId: string) {
    const [row] = await tx
      .select()
      .from(recurringDeductions)
      .where(
        and(
          eq(recurringDeductions.id, deductionId),
          eq(recurringDeductions.employeeId, employeeId),
        ),
      )
      .for('update');
    if (!row)
      throw new NotFoundException({
        code: 'DEDUCTION_NOT_FOUND',
        message: 'No encontramos ese descuento.',
      });
    if (row.status !== 'activo')
      throw new ConflictException({
        code: 'DEDUCTION_ENDED',
        message:
          row.status === 'pagado'
            ? 'Este descuento ya se pagó por completo y no cambia.'
            : 'Este descuento ya está cerrado y no cambia.',
      });
    return row;
  }

  private async findEmployee(
    tx: Tx,
    m: MembershipContext,
    companyId: string,
    employeeId: string,
  ) {
    await assertCompanyAccess(tx, m, companyId);
    const [employee] = await tx
      .select({
        id: employees.id,
        status: employees.status,
        hireDate: employees.hireDate,
      })
      .from(employees)
      .where(
        and(eq(employees.id, employeeId), eq(employees.companyId, companyId)),
      );
    if (!employee)
      throw new NotFoundException({
        code: 'EMPLOYEE_NOT_FOUND',
        message: 'No encontramos ese colaborador.',
      });
    return employee;
  }

  private async view(tx: Tx, row: Row): Promise<DeductionView> {
    return (await this.withMovements(tx, [row]))[0];
  }

  private async withMovements(tx: Tx, rows: Row[]): Promise<DeductionView[]> {
    if (rows.length === 0) return [];
    const movements = await tx
      .select({
        id: recurringDeductionMovements.id,
        deductionId: recurringDeductionMovements.deductionId,
        payrollRunId: recurringDeductionMovements.payrollRunId,
        periodStart: payrollRuns.periodStart,
        periodEnd: payrollRuns.periodEnd,
        amount: recurringDeductionMovements.amount,
        balanceAfter: recurringDeductionMovements.balanceAfter,
        createdAt: recurringDeductionMovements.createdAt,
      })
      .from(recurringDeductionMovements)
      .innerJoin(
        payrollRuns,
        eq(payrollRuns.id, recurringDeductionMovements.payrollRunId),
      )
      .where(
        inArray(
          recurringDeductionMovements.deductionId,
          rows.map((r) => r.id),
        ),
      )
      .orderBy(desc(payrollRuns.periodEnd));
    return rows.map((row) => {
      const { organizationId, companyId, ...rest } = row;
      void organizationId;
      void companyId;
      return {
        ...rest,
        movements: movements
          .filter((x) => x.deductionId === row.id)
          .map((x) => ({
            id: x.id,
            payrollRunId: x.payrollRunId,
            periodStart: x.periodStart,
            periodEnd: x.periodEnd,
            amount: x.amount,
            balanceAfter: x.balanceAfter,
            createdAt: x.createdAt,
          })),
      };
    });
  }
}
