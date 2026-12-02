import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
} from '@nestjs/common';
import {
  type Database,
  employees,
  employeeSalaryHistory,
  withTenant,
} from '@peopletrak/db';
import {
  and,
  asc,
  count,
  eq,
  ilike,
  isNotNull,
  isNull,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { can } from '../auth/permissions';
import { DB } from '../db/db.module';
import type { MembershipContext } from '../auth/request-context';
import type { Paginated } from '../common/envelope.interceptor';
import { FIELD_CRYPTO, FieldCrypto, mask } from '../common/field-crypto';
import { isUniqueViolation } from '../common/pg-errors';
import { assertCompanyAccess } from '../companies/companies.service';
import type {
  CreateEmployeeInput,
  ListEmployeesQuery,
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

export interface EmployeeListMeta {
  counts: Record<ListEmployeesQuery['status'], number>;
  departments: string[];
}

/** Today in Panamá, `YYYY-MM-DD`. */
export function todayInPanama(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Panama',
  }).format(now);
}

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

  async create(
    m: MembershipContext,
    companyId: string,
    input: CreateEmployeeInput,
  ): Promise<EmployeeListItem> {
    const idDocument = normalizeIdDocument(
      input.idDocumentType,
      input.idDocument,
    );
    if (!idDocument) {
      throw validation(
        'idDocument',
        input.idDocumentType === 'cedula'
          ? 'Usa el formato de cédula, por ejemplo 8-123-4567.'
          : 'El pasaporte tiene de 5 a 20 letras y números.',
      );
    }
    const bankAccount = input.bankAccount
      ? normalizeBankAccount(input.bankAccount)
      : undefined;
    if (input.bankAccount && !bankAccount) {
      throw validation('bankAccount', 'La cuenta tiene de 6 a 20 dígitos.');
    }

    try {
      return await withTenant(this.db, m.organizationId, async (tx) => {
        await assertCompanyAccess(tx, m, companyId);
        const [row] = await tx
          .insert(employees)
          .values({
            organizationId: m.organizationId,
            companyId,
            firstName: input.firstName,
            lastName: input.lastName,
            idDocumentType: input.idDocumentType,
            idDocumentEncrypted: this.crypto.encrypt(idDocument),
            idDocumentHash: this.crypto.hash(
              `${input.idDocumentType}:${idDocument}`,
            ),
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
          })
          .returning();
        await tx.insert(employeeSalaryHistory).values({
          organizationId: m.organizationId,
          employeeId: row.id,
          monthlySalary: input.monthlySalary,
          position: input.position,
          validFrom: input.hireDate,
          reason: 'Salario de ingreso',
          createdBy: 'system',
        });
        return {
          id: row.id,
          firstName: row.firstName,
          lastName: row.lastName,
          idDocument: mask(row.idDocumentLast4) ?? '',
          idDocumentType: row.idDocumentType,
          position: row.position,
          department: row.department,
          hireDate: row.hireDate,
          status: row.status,
          monthlySalary: can(m.role, 'salarios.ver')
            ? Number(input.monthlySalary).toFixed(2)
            : null,
          hasBankAccount: Boolean(bankAccount),
        };
      });
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictException({
          code: 'EMPLOYEE_EXISTS',
          message: 'Esta persona ya es colaboradora activa en tu organización.',
          fields: {
            idDocument: 'Ya existe un colaborador activo con este documento.',
          },
        });
      }
      throw err;
    }
  }
}

function validation(field: string, message: string) {
  return new BadRequestException({
    code: 'VALIDATION_FAILED',
    message: 'Revisa los datos marcados.',
    fields: { [field]: message },
  });
}
