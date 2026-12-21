import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  type Database,
  employees,
  employeeSalaryHistory,
  payrollLines,
  payrollRuns,
  type Tx,
  withTenant,
} from '@peopletrak/db';
import {
  and,
  asc,
  count,
  desc,
  eq,
  ilike,
  inArray,
  isNotNull,
  isNull,
  lte,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { can } from '../auth/permissions';
import { DB } from '../db/db.module';
import { shortDate, todayInPanama } from '../common/dates';
import type { MembershipContext } from '../auth/request-context';
import type { Paginated } from '../common/envelope.interceptor';
import { FIELD_CRYPTO, FieldCrypto, mask } from '../common/field-crypto';
import { isUniqueViolation } from '../common/pg-errors';
import { assertCompanyAccess } from '../companies/companies.service';
import { reopenRunsEndingFrom } from './salary.service';
import type {
  CreateEmployeeInput,
  ListEmployeesQuery,
  UpdateEmployeeInput,
} from './employees.schemas';
import {
  last4,
  normalizeBankAccount,
  normalizeCedula,
  normalizeIdDocument,
} from './panama-id';

export interface EmployeeListItem {
  id: string;
  firstName: string;
  lastName: string;
  /** Always masked in listings, e.g. "•••1450". */
  idDocument: string;
  idDocumentType: 'cedula' | 'pasaporte';
  position: string;
  department: string | null;
  hireDate: string;
  status: 'activo' | 'inactivo';
  /** Salary in force today; null when the role may not see salaries. */
  monthlySalary: string | null;
  hasBankAccount: boolean;
}

/** One employee for the profile (expediente): masked, like listings (PRD: datos sensibles). */
export interface EmployeeDetail {
  id: string;
  firstName: string;
  lastName: string;
  idDocumentType: 'cedula' | 'pasaporte';
  /** Masked, e.g. "•••1450"; the full value only through `revealSensitive`. */
  idDocument: string;
  socialSecurityNumber: string | null;
  birthDate: string | null;
  sex: string | null;
  nationality: string | null;
  hireDate: string;
  position: string;
  department: string | null;
  contractType: 'indefinido';
  weeklyHours: number;
  bankCode: string | null;
  bankAccountType: 'ahorros' | 'corriente' | null;
  /** Masked, e.g. "•••4821", or null without an account. */
  bankAccount: string | null;
  status: 'activo' | 'inactivo';
  terminationDate: string | null;
  /** Salary in force today and since when; null when the role may not see salaries. */
  monthlySalary: string | null;
  salarySince: string | null;
  /** In an approved or paid run: the hire date can no longer be corrected (#23). */
  hireDateLocked: boolean;
}

/** The unmasked document and account, for people with `datos_sensibles.ver`. */
export interface EmployeeSensitive {
  idDocument: string;
  bankAccount: string | null;
}

export interface EmployeeListMeta {
  counts: Record<ListEmployeesQuery['status'], number>;
  departments: string[];
}

export { todayInPanama };

@Injectable()
export class EmployeesService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(FIELD_CRYPTO) private readonly crypto: FieldCrypto,
  ) {}

  async list(
    m: MembershipContext,
    companyId: string,
    query: ListEmployeesQuery,
  ): Promise<Paginated<EmployeeListItem> & EmployeeListMeta> {
    const today = todayInPanama();
    const showSalary = can(m.role, 'salarios.ver');
    return withTenant(this.db, m.organizationId, async (tx) => {
      await assertCompanyAccess(tx, m, companyId);

      const company = eq(employees.companyId, companyId);
      const statusFilter: Record<
        ListEmployeesQuery['status'],
        SQL | undefined
      > = {
        activos: eq(employees.status, 'activo'),
        inactivos: eq(employees.status, 'inactivo'),
        incompletos: and(
          eq(employees.status, 'activo'),
          isNull(employees.bankAccountEncrypted),
        ),
        todos: undefined,
      };
      const filters: (SQL | undefined)[] = [
        company,
        statusFilter[query.status],
      ];
      if (query.department)
        filters.push(eq(employees.department, query.department));
      if (query.q) {
        const cedula = normalizeCedula(query.q);
        const like = `%${query.q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
        filters.push(
          cedula
            ? eq(employees.idDocumentHash, this.crypto.hash(`cedula:${cedula}`))
            : or(
                ilike(
                  sql`${employees.firstName} || ' ' || ${employees.lastName}`,
                  like,
                ),
                ilike(employees.position, like),
                ilike(employees.department, like),
              ),
        );
      }
      const where = and(...filters);

      // Qualified explicitly: drizzle renders columns unqualified in single-table selects.
      const salary = sql<string | null>`(
        select h.monthly_salary from ${employeeSalaryHistory} h
        where h.employee_id = "employees"."id" and h.valid_from <= ${today}
        order by h.valid_from desc limit 1)`;

      const [rows, [{ total }], countRows, departmentRows] = await Promise.all([
        tx
          .select({
            id: employees.id,
            firstName: employees.firstName,
            lastName: employees.lastName,
            idDocumentLast4: employees.idDocumentLast4,
            idDocumentType: employees.idDocumentType,
            position: employees.position,
            department: employees.department,
            hireDate: employees.hireDate,
            status: employees.status,
            monthlySalary: salary,
            hasBankAccount: sql<boolean>`${employees.bankAccountEncrypted} is not null`,
          })
          .from(employees)
          .where(where)
          .orderBy(
            asc(employees.lastName),
            asc(employees.firstName),
            asc(employees.id),
          )
          .limit(query.pageSize)
          .offset((query.page - 1) * query.pageSize),
        tx.select({ total: count() }).from(employees).where(where),
        tx
          .select({
            todos: count(),
            activos:
              sql<number>`count(*) filter (where ${employees.status} = 'activo')`.mapWith(
                Number,
              ),
            inactivos:
              sql<number>`count(*) filter (where ${employees.status} = 'inactivo')`.mapWith(
                Number,
              ),
            incompletos:
              sql<number>`count(*) filter (where ${employees.status} = 'activo' and ${employees.bankAccountEncrypted} is null)`.mapWith(
                Number,
              ),
          })
          .from(employees)
          .where(company),
        tx
          .selectDistinct({ department: employees.department })
          .from(employees)
          .where(and(company, isNotNull(employees.department)))
          .orderBy(asc(employees.department)),
      ]);

      return {
        items: rows.map(({ idDocumentLast4, monthlySalary, ...r }) => ({
          ...r,
          idDocument: mask(idDocumentLast4) ?? '',
          monthlySalary: showSalary ? monthlySalary : null,
        })),
        page: query.page,
        pageSize: query.pageSize,
        total,
        counts: countRows[0],
        departments: departmentRows.map((d) => d.department as string),
      };
    });
  }

  /** Validates and normalises an employee; field errors use the input's keys. */
  prepare<T extends DocumentFields = CreateEmployeeInput>(
    input: T,
  ): PrepareResult<T> {
    const fields: Record<string, string> = {};
    const idDocument = normalizeIdDocument(
      input.idDocumentType,
      input.idDocument,
    );
    if (!idDocument) {
      fields['idDocument'] =
        input.idDocumentType === 'cedula'
          ? 'Usa el formato de cédula, por ejemplo 8-123-4567.'
          : 'El pasaporte tiene de 5 a 20 letras y números.';
    }
    const bankAccount = input.bankAccount
      ? normalizeBankAccount(input.bankAccount)
      : undefined;
    if (input.bankAccount && !bankAccount)
      fields['bankAccount'] = 'La cuenta tiene de 6 a 20 dígitos.';
    if (!idDocument || Object.keys(fields).length > 0)
      return { ok: false, fields };
    return {
      ok: true,
      employee: {
        input,
        idDocument,
        idDocumentHash: this.crypto.hash(
          `${input.idDocumentType}:${idDocument}`,
        ),
        bankAccount: bankAccount ?? undefined,
      },
    };
  }

  /** Hashes of documents that already belong to an active employee of the tenant. */
  async activeDocumentHashes(tx: Tx, hashes: string[]): Promise<Set<string>> {
    if (hashes.length === 0) return new Set();
    const rows = await tx
      .select({ hash: employees.idDocumentHash })
      .from(employees)
      .where(
        and(
          eq(employees.status, 'activo'),
          inArray(employees.idDocumentHash, hashes),
        ),
      );
    return new Set(rows.map((r) => r.hash));
  }

  /** Inserts prepared employees and their starting salary in the caller's transaction. */
  async insertPrepared(
    tx: Tx,
    m: MembershipContext,
    companyId: string,
    createdBy: string,
    list: PreparedEmployee[],
  ): Promise<EmployeeListItem[]> {
    if (list.length === 0) return [];
    const rows = await tx
      .insert(employees)
      .values(
        list.map(({ input, idDocument, idDocumentHash, bankAccount }) => ({
          organizationId: m.organizationId,
          companyId,
          firstName: input.firstName,
          lastName: input.lastName,
          idDocumentType: input.idDocumentType,
          idDocumentEncrypted: this.crypto.encrypt(idDocument),
          idDocumentHash,
          idDocumentLast4: last4(idDocument),
          socialSecurityNumber: input.socialSecurityNumber,
          birthDate: input.birthDate,
          sex: input.sex,
          nationality: input.nationality,
          hireDate: input.hireDate,
          position: input.position,
          department: input.department,
          weeklyHours: input.weeklyHours,
          bankCode: input.bankCode,
          bankAccountType: input.bankAccountType,
          bankAccountEncrypted: bankAccount
            ? this.crypto.encrypt(bankAccount)
            : null,
          bankAccountLast4: bankAccount ? last4(bankAccount) : null,
        })),
      )
      .returning();
    const byHash = new Map(list.map((p) => [p.idDocumentHash, p]));
    await tx.insert(employeeSalaryHistory).values(
      rows.map((row) => {
        const p = byHash.get(row.idDocumentHash) as PreparedEmployee;
        return {
          organizationId: m.organizationId,
          employeeId: row.id,
          monthlySalary: p.input.monthlySalary,
          position: row.position,
          validFrom: row.hireDate,
          reason: 'Salario de ingreso',
          createdBy,
        };
      }),
    );
    const showSalary = can(m.role, 'salarios.ver');
    return rows.map((row) => ({
      id: row.id,
      firstName: row.firstName,
      lastName: row.lastName,
      idDocument: mask(row.idDocumentLast4) ?? '',
      idDocumentType: row.idDocumentType,
      position: row.position,
      department: row.department,
      hireDate: row.hireDate,
      status: row.status,
      monthlySalary: showSalary
        ? Number(
            (byHash.get(row.idDocumentHash) as PreparedEmployee).input
              .monthlySalary,
          ).toFixed(2)
        : null,
      hasBankAccount: row.bankAccountEncrypted !== null,
    }));
  }

  async create(
    m: MembershipContext,
    createdBy: string,
    companyId: string,
    input: CreateEmployeeInput,
  ): Promise<EmployeeListItem> {
    const prepared = this.prepare(input);
    if (!prepared.ok) {
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: 'Revisa los datos marcados.',
        fields: prepared.fields,
      });
    }
    try {
      return await withTenant(this.db, m.organizationId, async (tx) => {
        await assertCompanyAccess(tx, m, companyId);
        const [created] = await this.insertPrepared(
          tx,
          m,
          companyId,
          createdBy,
          [prepared.employee],
        );
        return created;
      });
    } catch (err) {
      if (isUniqueViolation(err)) throw employeeExists();
      throw err;
    }
  }

  async get(
    m: MembershipContext,
    companyId: string,
    employeeId: string,
  ): Promise<EmployeeDetail> {
    return withTenant(this.db, m.organizationId, async (tx) => {
      await assertCompanyAccess(tx, m, companyId);
      return this.detail(tx, m, companyId, employeeId);
    });
  }

  /** Full cédula and account; the controller audits every call. */
  async revealSensitive(
    m: MembershipContext,
    companyId: string,
    employeeId: string,
  ): Promise<EmployeeSensitive> {
    return withTenant(this.db, m.organizationId, async (tx) => {
      await assertCompanyAccess(tx, m, companyId);
      const row = await this.row(tx, companyId, employeeId);
      return {
        idDocument: this.crypto.decrypt(row.idDocumentEncrypted),
        bankAccount: row.bankAccountEncrypted
          ? this.crypto.decrypt(row.bankAccountEncrypted)
          : null,
      };
    });
  }

  /**
   * Replaces the editable data of an active employee (FR-COL-15). Returns the
   * profile before and after, both masked, for the audit log.
   */
  async update(
    m: MembershipContext,
    companyId: string,
    employeeId: string,
    input: UpdateEmployeeInput,
  ): Promise<{
    before: EmployeeDetail;
    after: EmployeeDetail;
    reopenedRunIds: string[];
  }> {
    const prepared = this.prepare(input);
    if (!prepared.ok) {
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: 'Revisa los datos marcados.',
        fields: prepared.fields,
      });
    }
    const { idDocument, idDocumentHash, bankAccount } = prepared.employee;
    try {
      return await withTenant(this.db, m.organizationId, async (tx) => {
        await assertCompanyAccess(tx, m, companyId);
        const before = await this.detail(tx, m, companyId, employeeId);
        if (before.status !== 'activo') throw employeeInactive();
        const reopenedRunIds =
          input.hireDate && input.hireDate !== before.hireDate
            ? await this.moveHireDate(tx, companyId, before, input.hireDate)
            : [];
        await tx
          .update(employees)
          .set({
            firstName: input.firstName,
            lastName: input.lastName,
            idDocumentType: input.idDocumentType,
            idDocumentEncrypted: this.crypto.encrypt(idDocument),
            idDocumentHash,
            idDocumentLast4: last4(idDocument),
            socialSecurityNumber: input.socialSecurityNumber ?? null,
            birthDate: input.birthDate ?? null,
            sex: input.sex ?? null,
            nationality: input.nationality ?? null,
            department: input.department ?? null,
            weeklyHours: input.weeklyHours,
            bankCode: input.bankCode ?? null,
            bankAccountType: input.bankAccountType ?? null,
            bankAccountEncrypted: bankAccount
              ? this.crypto.encrypt(bankAccount)
              : null,
            bankAccountLast4: bankAccount ? last4(bankAccount) : null,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(employees.id, employeeId),
              eq(employees.companyId, companyId),
            ),
          );
        const after = await this.detail(tx, m, companyId, employeeId);
        return { before, after, reopenedRunIds };
      });
    } catch (err) {
      if (isUniqueViolation(err)) throw employeeExists();
      throw err;
    }
  }

  /**
   * Corrects the hire date (#23): only before the employee is in an approved
   * or paid run, and before any later salary change. The first salary entry,
   * which starts on the hire date (FR-COL-04), moves with it, and runs that
   * cover either date go back to draft. Returns their ids.
   */
  private async moveHireDate(
    tx: Tx,
    companyId: string,
    before: EmployeeDetail,
    hireDate: string,
  ): Promise<string[]> {
    if (before.hireDateLocked) {
      throw new ConflictException({
        code: 'HIRE_DATE_LOCKED',
        message:
          'Ya está en una planilla aprobada: su fecha de ingreso no puede cambiar.',
        fields: {
          hireDate: 'No se puede cambiar: ya está en una planilla aprobada.',
        },
      });
    }
    const history = await tx
      .select({
        id: employeeSalaryHistory.id,
        validFrom: employeeSalaryHistory.validFrom,
      })
      .from(employeeSalaryHistory)
      .where(eq(employeeSalaryHistory.employeeId, before.id))
      .orderBy(asc(employeeSalaryHistory.validFrom));
    const [first, next] = history;
    if (next && hireDate >= next.validFrom) {
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: 'Revisa los datos marcados.',
        fields: {
          hireDate: `Debe ser anterior al cambio de salario del ${shortDate(next.validFrom)}.`,
        },
      });
    }
    await tx
      .update(employeeSalaryHistory)
      .set({ validFrom: hireDate })
      .where(eq(employeeSalaryHistory.id, first.id));
    await tx
      .update(employees)
      .set({ hireDate, updatedAt: new Date() })
      .where(eq(employees.id, before.id));
    return reopenRunsEndingFrom(
      tx,
      companyId,
      hireDate < before.hireDate ? hireDate : before.hireDate,
    );
  }

  private async row(tx: Tx, companyId: string, employeeId: string) {
    const [row] = await tx
      .select()
      .from(employees)
      .where(
        and(eq(employees.id, employeeId), eq(employees.companyId, companyId)),
      );
    if (!row) throw employeeNotFound();
    return row;
  }

  private async detail(
    tx: Tx,
    m: MembershipContext,
    companyId: string,
    employeeId: string,
  ): Promise<EmployeeDetail> {
    const row = await this.row(tx, companyId, employeeId);
    const [approved] = await tx
      .select({ id: payrollLines.id })
      .from(payrollLines)
      .innerJoin(payrollRuns, eq(payrollRuns.id, payrollLines.payrollRunId))
      .where(
        and(
          eq(payrollLines.employeeId, employeeId),
          inArray(payrollRuns.status, ['aprobada', 'pagada']),
        ),
      )
      .limit(1);
    const [salary] = can(m.role, 'salarios.ver')
      ? await tx
          .select({
            monthlySalary: employeeSalaryHistory.monthlySalary,
            validFrom: employeeSalaryHistory.validFrom,
          })
          .from(employeeSalaryHistory)
          .where(
            and(
              eq(employeeSalaryHistory.employeeId, employeeId),
              lte(employeeSalaryHistory.validFrom, todayInPanama()),
            ),
          )
          .orderBy(desc(employeeSalaryHistory.validFrom))
          .limit(1)
      : [];
    return {
      id: row.id,
      firstName: row.firstName,
      lastName: row.lastName,
      idDocumentType: row.idDocumentType,
      idDocument: mask(row.idDocumentLast4) ?? '',
      socialSecurityNumber: row.socialSecurityNumber,
      birthDate: row.birthDate,
      sex: row.sex,
      nationality: row.nationality,
      hireDate: row.hireDate,
      position: row.position,
      department: row.department,
      contractType: row.contractType,
      weeklyHours: row.weeklyHours,
      bankCode: row.bankCode,
      bankAccountType: row.bankAccountType,
      bankAccount: mask(row.bankAccountLast4),
      status: row.status,
      terminationDate: row.terminationDate,
      monthlySalary: salary?.monthlySalary ?? null,
      salarySince: salary?.validFrom ?? null,
      hireDateLocked: Boolean(approved),
    };
  }
}

type DocumentFields = Pick<
  CreateEmployeeInput,
  'idDocumentType' | 'idDocument' | 'bankAccount'
>;

export interface PreparedEmployee<
  T extends DocumentFields = CreateEmployeeInput,
> {
  input: T;
  idDocument: string;
  idDocumentHash: string;
  bankAccount?: string;
}

export type PrepareResult<T extends DocumentFields = CreateEmployeeInput> =
  | { ok: true; employee: PreparedEmployee<T> }
  | { ok: false; fields: Record<string, string> };

export function employeeNotFound() {
  return new NotFoundException({
    code: 'EMPLOYEE_NOT_FOUND',
    message: 'No encontramos ese colaborador.',
  });
}

export function employeeInactive() {
  return new ConflictException({
    code: 'EMPLOYEE_INACTIVE',
    message:
      'Este colaborador ya no está activo; sus datos no se pueden cambiar.',
  });
}

export function employeeExists() {
  return new ConflictException({
    code: 'EMPLOYEE_EXISTS',
    message: 'Esta persona ya es colaboradora activa en tu organización.',
    fields: {
      idDocument: 'Ya existe un colaborador activo con este documento.',
    },
  });
}
