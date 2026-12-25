import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  companies,
  type Database,
  employees,
  employeeSalaryHistory,
  payrollLines,
  payrollRuns,
  type Tx,
  withTenant,
} from '@peopletrak/db';
import { and, desc, eq, gte, inArray, max } from 'drizzle-orm';
import type { MembershipContext } from '../auth/request-context';
import { isUniqueViolation } from '../common/pg-errors';
import { assertCompanyAccess } from '../companies/companies.service';
import { DB } from '../db/db.module';
import { reopenFromForSalary } from '../payroll/vacations';
import type { SalaryChangeInput } from './employees.schemas';
import { shortDate, todayInPanama } from '../common/dates';

export interface SalaryHistoryEntry {
  id: string;
  monthlySalary: string;
  position: string;
  validFrom: string;
  reason: string | null;
  createdAt: Date;
}

export interface SalaryChangeResult {
  entry: SalaryHistoryEntry;
  /** Calculated or in-review runs sent back to draft because they used the old salary. */
  reopenedRunIds: string[];
}

const entryColumns = {
  id: employeeSalaryHistory.id,
  monthlySalary: employeeSalaryHistory.monthlySalary,
  position: employeeSalaryHistory.position,
  validFrom: employeeSalaryHistory.validFrom,
  reason: employeeSalaryHistory.reason,
  createdAt: employeeSalaryHistory.createdAt,
};

/**
 * Salary and position history with effective dates (FR-COL-12). Payroll uses
 * the version in force at the period end; history is never rewritten.
 */
@Injectable()
export class SalaryService {
  constructor(@Inject(DB) private readonly db: Database) {}

  async history(
    m: MembershipContext,
    companyId: string,
    employeeId: string,
  ): Promise<SalaryHistoryEntry[]> {
    return withTenant(this.db, m.organizationId, async (tx) => {
      await this.findEmployee(tx, m, companyId, employeeId);
      return tx
        .select(entryColumns)
        .from(employeeSalaryHistory)
        .where(eq(employeeSalaryHistory.employeeId, employeeId))
        .orderBy(desc(employeeSalaryHistory.validFrom));
    });
  }

  async change(
    m: MembershipContext,
    userId: string,
    companyId: string,
    employeeId: string,
    input: SalaryChangeInput,
  ): Promise<SalaryChangeResult> {
    try {
      return await withTenant(this.db, m.organizationId, async (tx) => {
        const employee = await this.findEmployee(tx, m, companyId, employeeId);
        if (employee.status !== 'activo') {
          throw new ConflictException({
            code: 'EMPLOYEE_INACTIVE',
            message:
              'No se puede cambiar el salario de un colaborador inactivo.',
          });
        }
        if (input.validFrom <= employee.hireDate) {
          throw new BadRequestException({
            code: 'VALIDATION_FAILED',
            message: 'Revisa los datos marcados.',
            fields: {
              validFrom: `El cambio debe regir después del ingreso (${shortDate(employee.hireDate)}).`,
            },
          });
        }

        // Approved and paid runs are closed: a change inside them is an adjustment.
        const [closed] = await tx
          .select({ until: max(payrollRuns.periodEnd) })
          .from(payrollRuns)
          .where(
            and(
              eq(payrollRuns.companyId, companyId),
              inArray(payrollRuns.status, ['aprobada', 'pagada']),
            ),
          );
        if (closed.until && input.validFrom <= closed.until) {
          throw new ConflictException({
            code: 'SALARY_PERIOD_CLOSED',
            message: `Ya hay una planilla aprobada hasta el ${shortDate(closed.until)}. El cambio debe regir después de esa fecha; lo anterior se corrige con un ajuste.`,
            fields: {
              validFrom: `Elige una fecha posterior al ${shortDate(closed.until)}.`,
            },
          });
        }

        const [current] = await tx
          .select({ position: employeeSalaryHistory.position })
          .from(employeeSalaryHistory)
          .where(eq(employeeSalaryHistory.employeeId, employeeId))
          .orderBy(desc(employeeSalaryHistory.validFrom))
          .limit(1);
        const position =
          input.position ?? current?.position ?? employee.position;

        const [entry] = await tx
          .insert(employeeSalaryHistory)
          .values({
            organizationId: m.organizationId,
            employeeId,
            monthlySalary: input.monthlySalary,
            position,
            validFrom: input.validFrom,
            reason: input.reason,
            createdBy: userId,
          })
          .returning(entryColumns);

        if (
          input.validFrom <= todayInPanama() &&
          position !== employee.position
        ) {
          await tx
            .update(employees)
            .set({ position, updatedAt: new Date() })
            .where(eq(employees.id, employeeId));
        }

        // Runs calculated with the old salary go back to draft (like FR-CIC-05).
        const [company] = await tx
          .select({ frequency: companies.payFrequency })
          .from(companies)
          .where(eq(companies.id, companyId));
        const reopenedRunIds = await reopenRunsEndingFrom(
          tx,
          companyId,
          await reopenFromForSalary(
            tx,
            employeeId,
            input.validFrom,
            company.frequency,
          ),
        );

        return { entry, reopenedRunIds };
      });
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictException({
          code: 'SALARY_CHANGE_EXISTS',
          message: 'Ya hay un cambio de salario con esa fecha.',
          fields: { validFrom: 'Ya hay un cambio con esta fecha.' },
        });
      }
      throw err;
    }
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
        position: employees.position,
      })
      .from(employees)
      .where(
        and(eq(employees.id, employeeId), eq(employees.companyId, companyId)),
      );
    if (!employee) {
      throw new NotFoundException({
        code: 'EMPLOYEE_NOT_FOUND',
        message: 'No encontramos ese colaborador.',
      });
    }
    return employee;
  }
}

/**
 * Sends back to draft the company's calculated or in-review runs whose period
 * ends on or after `from`: they were calculated with data that changed
 * (RN-COL-06). Returns their ids.
 */
export async function reopenRunsEndingFrom(
  tx: Tx,
  companyId: string,
  from: string,
  kind?: 'regular' | 'decimo',
): Promise<string[]> {
  const stale = await tx
    .select({ id: payrollRuns.id })
    .from(payrollRuns)
    .where(
      and(
        eq(payrollRuns.companyId, companyId),
        inArray(payrollRuns.status, ['calculada', 'en_revision']),
        gte(payrollRuns.periodEnd, from),
        kind ? eq(payrollRuns.kind, kind) : undefined,
      ),
    );
  const ids = stale.map((r) => r.id);
  if (ids.length > 0) {
    await tx
      .delete(payrollLines)
      .where(inArray(payrollLines.payrollRunId, ids));
    await tx
      .update(payrollRuns)
      .set({
        status: 'borrador',
        tableVersions: null,
        calculatedBy: null,
        calculatedAt: null,
        updatedAt: new Date(),
      })
      .where(inArray(payrollRuns.id, ids));
  }
  return ids;
}
