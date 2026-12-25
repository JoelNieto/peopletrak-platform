import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  absences,
  type Database,
  employees,
  loadLegalTables,
  payrollRuns,
  withTenant,
} from '@peopletrak/db';
import { and, asc, eq, gte, lte, min, ne } from 'drizzle-orm';
import type { MembershipContext } from '../auth/request-context';
import { shortDate, todayInPanama } from '../common/dates';
import type { Paginated } from '../common/envelope.interceptor';
import { assertCompanyAccess } from '../companies/companies.service';
import { DB } from '../db/db.module';
import { fieldError } from '../payroll/payroll-runs.service';
import { lastDayOfMonth } from '../payroll/periods';
import { VACATION } from './absence-types';
import {
  approvedVacations,
  balanceOn,
  type VacationBalance,
  vacationTableOn,
} from './vacation-balance';
import type { VacationOpeningInput } from './vacations.schemas';

export interface VacationBalanceRow extends VacationBalance {
  employeeId: string;
  firstName: string;
  lastName: string;
  position: string;
  hireDate: string;
  opening: { date: string; days: number } | null;
  /** Worked before the first payroll and has no opening balance. */
  needsOpening: boolean;
  /** Close to the most that may pile up, or over it (FR-VAC-05). */
  level: 'normal' | 'cerca' | 'maximo';
}

export interface VacationBalancesMeta {
  date: string;
  alertDays: number;
  maxDays: number;
}

export interface VacationCalendarItem {
  id: string;
  employeeId: string;
  firstName: string;
  lastName: string;
  position: string;
  startDate: string;
  endDate: string;
  status: 'registrada' | 'aprobada';
}

/** Vacation balances and calendar (FR-VAC-02, 05, 06 and 08). */
@Injectable()
export class VacationsService {
  constructor(@Inject(DB) private readonly db: Database) {}

  /** Today's balance of every active employee, the largest first. */
  async balances(
    m: MembershipContext,
    companyId: string,
  ): Promise<Paginated<VacationBalanceRow> & VacationBalancesMeta> {
    const tables = await loadLegalTables(this.db);
    const today = todayInPanama();
    return withTenant(this.db, m.organizationId, async (tx) => {
      await assertCompanyAccess(tx, m, companyId);
      const table = vacationTableOn(tables, today)?.data;
      if (!table)
        throw new ConflictException({
          code: 'NO_VACATION_TABLE',
          message: 'No hay tabla legal de vacaciones vigente hoy.',
        });
      const staff = await tx
        .select()
        .from(employees)
        .where(
          and(
            eq(employees.companyId, companyId),
            eq(employees.status, 'activo'),
          ),
        )
        .orderBy(asc(employees.lastName), asc(employees.firstName));
      const taken = await approvedVacations(
        tx,
        staff.map((e) => e.id),
      );
      const [first] = await tx
        .select({ start: min(payrollRuns.periodStart) })
        .from(payrollRuns)
        .where(
          and(
            eq(payrollRuns.companyId, companyId),
            eq(payrollRuns.kind, 'regular'),
          ),
        );
      const firstPayroll = first.start ?? today;
      const items = staff
        .map((e): VacationBalanceRow => {
          const b = balanceOn(e, taken.get(e.id) ?? [], today, table);
          return {
            employeeId: e.id,
            firstName: e.firstName,
            lastName: e.lastName,
            position: e.position,
            hireDate: e.hireDate,
            opening:
              e.vacationOpeningDate === null
                ? null
                : {
                    date: e.vacationOpeningDate,
                    days: Number(e.vacationOpeningDays),
                  },
            needsOpening:
              e.vacationOpeningDate === null && e.hireDate < firstPayroll,
            level:
              b.available >= table.maxDays
                ? 'maximo'
                : b.available >= table.alertDays
                  ? 'cerca'
                  : 'normal',
            ...b,
          };
        })
        .sort((a, b) => b.available - a.available);
      return {
        items,
        page: 1,
        pageSize: items.length,
        total: items.length,
        date: today,
        alertDays: table.alertDays,
        maxDays: table.maxDays,
      };
    });
  }

  /** Sets what an employee had pending before Peopletrak (FR-VAC-08). */
  setOpening(
    m: MembershipContext,
    companyId: string,
    employeeId: string,
    input: VacationOpeningInput,
  ) {
    return withTenant(this.db, m.organizationId, async (tx) => {
      await assertCompanyAccess(tx, m, companyId);
      const [employee] = await tx
        .select()
        .from(employees)
        .where(
          and(eq(employees.id, employeeId), eq(employees.companyId, companyId)),
        )
        .for('update');
      if (!employee)
        throw new NotFoundException({
          code: 'EMPLOYEE_NOT_FOUND',
          message: 'No encontramos ese colaborador.',
        });
      if (employee.status !== 'activo')
        throw new ConflictException({
          code: 'EMPLOYEE_INACTIVE',
          message: 'No se puede cambiar el saldo de un colaborador inactivo.',
        });
      if (input.date < employee.hireDate)
        throw fieldError(
          'date',
          `Ingresó el ${shortDate(employee.hireDate)}: elige una fecha desde ese día.`,
        );
      if (input.date > todayInPanama())
        throw fieldError('date', 'La fecha no puede ser futura.');
      await tx
        .update(employees)
        .set({
          vacationOpeningDate: input.date,
          vacationOpeningDays: input.days.toFixed(2),
          updatedAt: new Date(),
        })
        .where(eq(employees.id, employeeId));
      return {
        before:
          employee.vacationOpeningDate === null
            ? undefined
            : {
                date: employee.vacationOpeningDate,
                days: Number(employee.vacationOpeningDays),
              },
        after: input,
      };
    });
  }

  /** Who is, or asked to be, on vacation in a month (FR-VAC-06). */
  calendar(
    m: MembershipContext,
    companyId: string,
    month: string,
  ): Promise<VacationCalendarItem[]> {
    const [year, number] = month.split('-').map(Number);
    return withTenant(this.db, m.organizationId, async (tx) => {
      await assertCompanyAccess(tx, m, companyId);
      const rows = await tx
        .select({
          id: absences.id,
          employeeId: absences.employeeId,
          firstName: employees.firstName,
          lastName: employees.lastName,
          position: employees.position,
          startDate: absences.startDate,
          endDate: absences.endDate,
          status: absences.status,
        })
        .from(absences)
        .innerJoin(employees, eq(employees.id, absences.employeeId))
        .where(
          and(
            eq(absences.companyId, companyId),
            eq(absences.type, VACATION),
            ne(absences.status, 'anulada'),
            lte(absences.startDate, `${month}-${lastDayOfMonth(year, number)}`),
            gte(absences.endDate, `${month}-01`),
          ),
        )
        .orderBy(
          asc(employees.lastName),
          asc(employees.firstName),
          asc(absences.startDate),
        );
      return rows as VacationCalendarItem[];
    });
  }
}
