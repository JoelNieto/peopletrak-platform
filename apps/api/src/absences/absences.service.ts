import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  absenceDiscounts,
  absences,
  companies,
  type Database,
  employees,
  loadLegalTables,
  payrollRuns,
  type Tx,
  vacationPayments,
  vacationReturns,
  withTenant,
} from '@peopletrak/db';
import {
  type AbsenceType,
  LegalTableError,
  type LegalTables,
  selectVersion,
} from '@peopletrak/payroll-engine';
import { and, asc, count, desc, eq, gte, inArray, lte, ne } from 'drizzle-orm';
import type { MembershipContext } from '../auth/request-context';
import { addDays, shortDate, todayInPanama } from '../common/dates';
import type { Paginated } from '../common/envelope.interceptor';
import { assertCompanyAccess } from '../companies/companies.service';
import { DB } from '../db/db.module';
import { reopenRunsEndingFrom } from '../employees/salary.service';
import { fieldError } from '../payroll/payroll-runs.service';
import { vacationDaysOwed } from '../payroll/vacations';
import { eachDay, unpaidDays } from './absence-days';
import { findAbsenceType, VACATION, VACATION_TYPE } from './absence-types';
import type {
  CancelAbsenceInput,
  CreateAbsenceInput,
  EndAbsenceInput,
  ListAbsencesQuery,
  UpdateAbsenceInput,
} from './absences.schemas';
import {
  approvedVacations,
  balanceOn,
  payingPeriodEnd,
  vacationTableOn,
} from './vacation-balance';

type Row = typeof absences.$inferSelect;
export type AbsenceStatus = Row['status'];

export interface AbsenceView {
  id: string;
  employeeId: string;
  firstName: string;
  lastName: string;
  position: string;
  type: string;
  typeLabel: string;
  startDate: string;
  endDate: string;
  /** Calendar days, both ends included. */
  days: number;
  /** Days the employer does not pay: each is discounted at monthly salary ÷ 30. */
  unpaidDays: number;
  employerDays: number | null;
  certificate: string | null;
  notes: string | null;
  status: AbsenceStatus;
  cancelledReason: string | null;
  /** Longer than the days the law grants, or than the vacation days earned. */
  warning: string | null;
  /** Approved runs that already discounted days of it. */
  discounts: {
    payrollRunId: string;
    periodStart: string;
    periodEnd: string;
    days: number;
    lastDay: string;
  }[];
  /** Vacations: the approved run that paid them, in full. */
  payment: {
    payrollRunId: string;
    periodStart: string;
    periodEnd: string;
    /** Days it paid; more than `days` once they end earlier. */
    days: number;
  } | null;
  /** Paid days not taken, by the approved run that took them back (FR-CIC-11). */
  returns: {
    payrollRunId: string;
    periodStart: string;
    periodEnd: string;
    days: number;
  }[];
  /** Paid days not taken that the next payroll will take back. */
  daysToReturn: number;
}

export interface AbsenceChange {
  absence: AbsenceView;
  before: AbsenceView | null;
  /** Calculated or in-review regular runs sent back to draft because of it. */
  reopenedRunIds: string[];
}

export interface AbsenceListMeta {
  counts: Record<AbsenceStatus | 'todas', number>;
}

/**
 * Absences of the company's employees (FR-AUS-01/02): registrada → aprobada →
 * anulada. Only approving one changes a payroll, so approving, shortening or
 * annulling sends the calculated and in-review runs it touches back to draft.
 */
@Injectable()
export class AbsencesService {
  constructor(@Inject(DB) private readonly db: Database) {}

  /** Vacations and the absence types in force today, for the form (FR-AUS-05). */
  async types(m: MembershipContext, companyId: string): Promise<AbsenceType[]> {
    const tables = await loadLegalTables(this.db);
    await withTenant(this.db, m.organizationId, (tx) =>
      assertCompanyAccess(tx, m, companyId),
    );
    const today = todayInPanama();
    return [
      ...(vacationTableOn(tables, today) ? [VACATION_TYPE] : []),
      ...(versionOn(tables, today)?.data.types ?? []),
    ];
  }

  /** Active employees, to choose who is absent. */
  staff(m: MembershipContext, companyId: string) {
    return withTenant(this.db, m.organizationId, async (tx) => {
      await assertCompanyAccess(tx, m, companyId);
      return tx
        .select({
          id: employees.id,
          firstName: employees.firstName,
          lastName: employees.lastName,
          position: employees.position,
          hireDate: employees.hireDate,
        })
        .from(employees)
        .where(
          and(
            eq(employees.companyId, companyId),
            eq(employees.status, 'activo'),
          ),
        )
        .orderBy(asc(employees.lastName), asc(employees.firstName));
    });
  }

  async list(
    m: MembershipContext,
    companyId: string,
    query: ListAbsencesQuery,
  ): Promise<Paginated<AbsenceView> & AbsenceListMeta> {
    const tables = await loadLegalTables(this.db);
    return withTenant(this.db, m.organizationId, async (tx) => {
      await assertCompanyAccess(tx, m, companyId);
      const scope = and(
        eq(absences.companyId, companyId),
        query.employeeId
          ? eq(absences.employeeId, query.employeeId)
          : undefined,
      );
      const rows = await tx
        .select()
        .from(absences)
        .where(
          and(
            scope,
            query.status === 'todas'
              ? undefined
              : eq(absences.status, query.status),
          ),
        )
        .orderBy(desc(absences.startDate), asc(absences.id))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize);
      const byStatus = await tx
        .select({ status: absences.status, n: count() })
        .from(absences)
        .where(scope)
        .groupBy(absences.status);
      const counts = { registrada: 0, aprobada: 0, anulada: 0, todas: 0 };
      for (const { status, n } of byStatus) {
        counts[status] = n;
        counts.todas += n;
      }
      return {
        items: await this.views(tx, tables, rows),
        page: query.page,
        pageSize: query.pageSize,
        total: counts[query.status],
        counts,
      };
    });
  }

  async create(
    m: MembershipContext,
    userId: string,
    companyId: string,
    input: CreateAbsenceInput,
  ): Promise<AbsenceChange> {
    const tables = await loadLegalTables(this.db);
    return withTenant(this.db, m.organizationId, async (tx) => {
      await assertCompanyAccess(tx, m, companyId);
      const { employeeId, ...rest } = input;
      const values = await this.check(tx, tables, companyId, employeeId, rest);
      const [row] = await tx
        .insert(absences)
        .values({
          organizationId: m.organizationId,
          companyId,
          employeeId,
          ...values,
          createdBy: userId,
        })
        .returning();
      return {
        absence: await this.view(tx, tables, row),
        before: null,
        reopenedRunIds: [],
      };
    });
  }

  /** Changes a registered absence; an approved one is shortened or annulled. */
  update(
    m: MembershipContext,
    companyId: string,
    absenceId: string,
    input: UpdateAbsenceInput,
  ): Promise<AbsenceChange> {
    return this.change(m, companyId, absenceId, async (tx, before, tables) => {
      this.assertStatus(before, ['registrada'], 'editar');
      return this.check(
        tx,
        tables,
        companyId,
        before.employeeId,
        input,
        absenceId,
      );
    });
  }

  approve(
    m: MembershipContext,
    userId: string,
    companyId: string,
    absenceId: string,
  ): Promise<AbsenceChange> {
    return this.change(m, companyId, absenceId, async (_tx, before) => {
      this.assertStatus(before, ['registrada'], 'aprobar');
      return { status: 'aprobada', approvedAt: new Date(), approvedBy: userId };
    });
  }

  /** The employee came back earlier: an approved absence ends sooner. */
  end(
    m: MembershipContext,
    companyId: string,
    absenceId: string,
    input: EndAbsenceInput,
  ): Promise<AbsenceChange> {
    return this.change(m, companyId, absenceId, async (tx, before) => {
      this.assertStatus(before, ['aprobada'], 'terminar antes');
      if (input.endDate < before.startDate || input.endDate >= before.endDate)
        throw fieldError(
          'endDate',
          `Elige un día desde el ${shortDate(before.startDate)} y antes del ${shortDate(before.endDate)}.`,
        );
      const last = (await this.isPaid(tx, absenceId))
        ? null
        : await this.lastDiscounted(tx, absenceId);
      if (last && input.endDate < last)
        throw fieldError(
          'endDate',
          `Una planilla aprobada ya descontó hasta el ${shortDate(last)}: elige ese día o uno posterior.`,
        );
      return { endDate: input.endDate };
    });
  }

  cancel(
    m: MembershipContext,
    userId: string,
    companyId: string,
    absenceId: string,
    input: CancelAbsenceInput,
  ): Promise<AbsenceChange> {
    return this.change(m, companyId, absenceId, async (tx, before) => {
      this.assertStatus(before, ['registrada', 'aprobada'], 'anular');
      if (
        !(await this.isPaid(tx, absenceId)) &&
        (await this.lastDiscounted(tx, absenceId))
      )
        throw new ConflictException({
          code: 'ABSENCE_DISCOUNTED',
          message:
            'Una planilla aprobada ya descontó días de esta ausencia: no se puede anular. Puedes terminarla antes.',
        });
      return {
        status: 'anulada',
        cancelledAt: new Date(),
        cancelledBy: userId,
        cancelledReason: input.reason,
      };
    });
  }

  /** Applies a change to a locked absence and reopens the runs it alters. */
  private async change(
    m: MembershipContext,
    companyId: string,
    absenceId: string,
    build: (tx: Tx, before: Row, tables: LegalTables) => Promise<Partial<Row>>,
  ): Promise<AbsenceChange> {
    const tables = await loadLegalTables(this.db);
    return withTenant(this.db, m.organizationId, async (tx) => {
      await assertCompanyAccess(tx, m, companyId);
      const [before] = await tx
        .select()
        .from(absences)
        .where(
          and(eq(absences.id, absenceId), eq(absences.companyId, companyId)),
        )
        .for('update');
      if (!before)
        throw new NotFoundException({
          code: 'ABSENCE_NOT_FOUND',
          message: 'No encontramos esa ausencia.',
        });
      const beforeView = await this.view(tx, tables, before);
      const set = await build(tx, before, tables);
      const [row] = await tx
        .update(absences)
        .set({ ...set, updatedAt: new Date() })
        .where(eq(absences.id, absenceId))
        .returning();
      // Only approved, unpaid days are in a calculation (FR-AUS-02).
      const reaches = (a: Row) =>
        a.status === 'aprobada' && unpaidDays(a).length > 0;
      const reopenedRunIds =
        reaches(before) || reaches(row)
          ? await reopenRunsEndingFrom(
              tx,
              companyId,
              await this.firstRunEnd(tx, row),
              'regular',
            )
          : [];
      return {
        absence: await this.view(tx, tables, row),
        before: beforeView,
        reopenedRunIds,
      };
    });
  }

  /** Validates an absence against its type, its employee and their other absences. */
  private async check(
    tx: Tx,
    tables: LegalTables,
    companyId: string,
    employeeId: string,
    input: UpdateAbsenceInput,
    ownId?: string,
  ) {
    // Locked: two overlapping absences can't be recorded at the same time.
    const [employee] = await tx
      .select({ status: employees.status, hireDate: employees.hireDate })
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
        message:
          'No se puede registrar una ausencia a un colaborador inactivo.',
      });
    if (input.startDate < employee.hireDate)
      throw fieldError(
        'startDate',
        `Ingresó el ${shortDate(employee.hireDate)}: elige una fecha desde ese día.`,
      );
    const limit = addDays(todayInPanama(), 366);
    if (input.endDate > limit)
      throw fieldError(
        'endDate',
        `La fecha debe ser hasta el ${shortDate(limit)}.`,
      );
    const vacation = input.type === VACATION;
    const absenceTable = versionOn(tables, input.startDate);
    const table = vacation
      ? vacationTableOn(tables, input.startDate)
      : absenceTable;
    if (!table)
      throw fieldError(
        'startDate',
        `No hay tabla legal de ${vacation ? 'vacaciones' : 'ausencias'} vigente el ${shortDate(input.startDate)}.`,
      );
    const type = vacation
      ? VACATION_TYPE
      : absenceTable?.data.types.find((t) => t.code === input.type);
    if (!type) throw fieldError('type', 'Elige un tipo de ausencia.');
    if (type.requiresCertificate && !input.certificate)
      throw fieldError('certificate', 'Escribe el número del certificado.');

    const [overlap] = await tx
      .select({ startDate: absences.startDate, endDate: absences.endDate })
      .from(absences)
      .where(
        and(
          eq(absences.employeeId, employeeId),
          ne(absences.status, 'anulada'),
          lte(absences.startDate, input.endDate),
          gte(absences.endDate, input.startDate),
          ownId ? ne(absences.id, ownId) : undefined,
        ),
      )
      .limit(1);
    if (overlap)
      throw new ConflictException({
        code: 'ABSENCE_OVERLAP',
        message: `Ya tiene una ausencia del ${shortDate(overlap.startDate)} al ${shortDate(overlap.endDate)}.`,
        fields: {
          startDate: `Ya tiene una ausencia del ${shortDate(overlap.startDate)} al ${shortDate(overlap.endDate)}.`,
        },
      });
    return {
      type: type.code,
      startDate: input.startDate,
      endDate: input.endDate,
      employerDays: type.employerDaysByCertificate
        ? (input.employerDays ?? type.employerDays)
        : type.employerDays,
      certificate: type.requiresCertificate ? input.certificate : null,
      notes: input.notes,
      tableVersion: table.version,
    };
  }

  private assertStatus(row: Row, allowed: AbsenceStatus[], verb: string) {
    if (!allowed.includes(row.status))
      throw new ConflictException({
        code: 'INVALID_ABSENCE_TRANSITION',
        message: `La ausencia está ${row.status}; no se puede ${verb}.`,
      });
  }

  /**
   * Vacations an approved run paid can still end earlier or be annulled, even
   * over days already discounted: a later run takes back the days not taken,
   * and the pay stands as the salary of the discounted ones (FR-CIC-11).
   */
  private async isPaid(tx: Tx, absenceId: string) {
    const [payment] = await tx
      .select({ id: vacationPayments.id })
      .from(vacationPayments)
      .where(eq(vacationPayments.absenceId, absenceId));
    return Boolean(payment);
  }

  /** The earliest period end of the runs an approved absence can change. */
  private async firstRunEnd(tx: Tx, row: Row): Promise<string> {
    if (row.type !== VACATION) return row.startDate;
    const [company] = await tx
      .select({ frequency: companies.payFrequency })
      .from(companies)
      .where(eq(companies.id, row.companyId));
    // Vacations are paid by the run before they start (FR-VAC-04).
    return payingPeriodEnd(row.startDate, company.frequency);
  }

  private async lastDiscounted(tx: Tx, absenceId: string) {
    const [last] = await tx
      .select({ day: absenceDiscounts.day })
      .from(absenceDiscounts)
      .where(eq(absenceDiscounts.absenceId, absenceId))
      .orderBy(desc(absenceDiscounts.day))
      .limit(1);
    return last?.day ?? null;
  }

  private async view(tx: Tx, tables: LegalTables, row: Row) {
    return (await this.views(tx, tables, [row]))[0];
  }

  private async views(
    tx: Tx,
    tables: LegalTables,
    rows: Row[],
  ): Promise<AbsenceView[]> {
    if (rows.length === 0) return [];
    const people = await tx
      .select({
        id: employees.id,
        firstName: employees.firstName,
        lastName: employees.lastName,
        position: employees.position,
        hireDate: employees.hireDate,
        vacationOpeningDate: employees.vacationOpeningDate,
        vacationOpeningDays: employees.vacationOpeningDays,
      })
      .from(employees)
      .where(
        inArray(
          employees.id,
          rows.map((r) => r.employeeId),
        ),
      );
    const discounted = await tx
      .select({
        absenceId: absenceDiscounts.absenceId,
        day: absenceDiscounts.day,
        payrollRunId: payrollRuns.id,
        periodStart: payrollRuns.periodStart,
        periodEnd: payrollRuns.periodEnd,
      })
      .from(absenceDiscounts)
      .innerJoin(payrollRuns, eq(payrollRuns.id, absenceDiscounts.payrollRunId))
      .where(
        inArray(
          absenceDiscounts.absenceId,
          rows.map((r) => r.id),
        ),
      )
      .orderBy(asc(payrollRuns.periodStart), asc(absenceDiscounts.day));
    const payments = await tx
      .select({
        absenceId: vacationPayments.absenceId,
        days: vacationPayments.days,
        payrollRunId: payrollRuns.id,
        periodStart: payrollRuns.periodStart,
        periodEnd: payrollRuns.periodEnd,
      })
      .from(vacationPayments)
      .innerJoin(payrollRuns, eq(payrollRuns.id, vacationPayments.payrollRunId))
      .where(
        inArray(
          vacationPayments.absenceId,
          rows.map((r) => r.id),
        ),
      );
    const paymentOf = new Map(
      payments.map(({ absenceId, ...run }) => [absenceId, run]),
    );
    const paidIds = [...paymentOf.keys()];
    const returned = paidIds.length
      ? await tx
          .select({
            absenceId: vacationReturns.absenceId,
            payrollRunId: payrollRuns.id,
            periodStart: payrollRuns.periodStart,
            periodEnd: payrollRuns.periodEnd,
            days: vacationReturns.days,
          })
          .from(vacationReturns)
          .innerJoin(
            payrollRuns,
            eq(payrollRuns.id, vacationReturns.payrollRunId),
          )
          .where(inArray(vacationReturns.absenceId, paidIds))
          .orderBy(asc(payrollRuns.periodStart))
      : [];
    const owed = await vacationDaysOwed(tx, paidIds);
    const vacations = await approvedVacations(
      tx,
      rows.filter((r) => r.type === VACATION).map((r) => r.employeeId),
    );
    const personOf = new Map(people.map((p) => [p.id, p]));
    /** More vacation days than the ones earned by the day before they start. */
    const overdrawn = (r: Row, days: number): string | null => {
      const person = personOf.get(r.employeeId);
      const table = vacationTableOn(tables, r.startDate)?.data;
      if (r.status === 'anulada' || paymentOf.has(r.id) || !person || !table)
        return null;
      const { vacationOpeningDate: opening } = person;
      if (opening && r.startDate <= opening) return null;
      const others = (vacations.get(r.employeeId) ?? []).filter(
        (v) => v.id !== r.id,
      );
      const eve = addDays(r.startDate, -1);
      const { available } = balanceOn(person, others, eve, table);
      return days > available
        ? `Pasa de los ${Math.max(0, available)} días que tendrá disponibles.`
        : null;
    };
    return rows.map((r) => {
      const person = personOf.get(r.employeeId);
      const type = findAbsenceType(tables, r);
      const days = eachDay(r.startDate, r.endDate).length;
      const discounts = new Map<string, AbsenceView['discounts'][number]>();
      for (const { absenceId, day, ...run } of discounted) {
        if (absenceId !== r.id) continue;
        const days = (discounts.get(run.payrollRunId)?.days ?? 0) + 1;
        discounts.set(run.payrollRunId, { ...run, days, lastDay: day });
      }
      return {
        id: r.id,
        employeeId: r.employeeId,
        firstName: person?.firstName ?? '',
        lastName: person?.lastName ?? '',
        position: person?.position ?? '',
        type: r.type,
        typeLabel: type?.label ?? r.type,
        startDate: r.startDate,
        endDate: r.endDate,
        days,
        unpaidDays: unpaidDays(r).length,
        employerDays: r.employerDays,
        certificate: r.certificate,
        notes: r.notes,
        status: r.status,
        cancelledReason: r.cancelledReason,
        warning:
          r.type === VACATION
            ? overdrawn(r, days)
            : type?.entitledDays && days > type.entitledDays
              ? `Pasa de los ${type.entitledDays} días con derecho.`
              : null,
        discounts: [...discounts.values()],
        payment: paymentOf.get(r.id) ?? null,
        returns: returned
          .filter((x) => x.absenceId === r.id)
          .map((x) => ({
            payrollRunId: x.payrollRunId,
            periodStart: x.periodStart,
            periodEnd: x.periodEnd,
            days: x.days,
          })),
        daysToReturn: owed.get(r.id) ?? 0,
      };
    });
  }
}

/** The absence types in force on `date`, or none. */
function versionOn(tables: LegalTables, date: string) {
  try {
    return selectVersion('absenceTypes', tables.absenceTypes, date);
  } catch (err) {
    if (err instanceof LegalTableError) return null;
    throw err;
  }
}
