import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { companies, type Database, type Tx, withTenant } from '@peopletrak/db';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { MembershipContext } from '../auth/request-context';
import { DB } from '../db/db.module';
import { isUniqueViolation } from '../common/pg-errors';
import type { CreateCompanyInput } from './companies.schemas';

export interface CompanySummary {
  id: string;
  legalName: string;
  ruc: string;
  dv: string;
  cssEmployerNumber: string;
  payFrequency: 'quincenal' | 'mensual';
  riskRate: string;
}

const summaryColumns = {
  id: companies.id,
  legalName: companies.legalName,
  ruc: companies.ruc,
  dv: companies.dv,
  cssEmployerNumber: companies.cssEmployerNumber,
  payFrequency: companies.payFrequency,
  riskRate: companies.riskRate,
};

@Injectable()
export class CompaniesService {
  constructor(@Inject(DB) private readonly db: Database) {}

  list(m: MembershipContext): Promise<CompanySummary[]> {
    return withTenant(this.db, m.organizationId, (tx) =>
      tx
        .select(summaryColumns)
        .from(companies)
        .where(m.companyIds ? inArray(companies.id, m.companyIds) : undefined)
        .orderBy(asc(companies.legalName)),
    );
  }

  async create(
    m: MembershipContext,
    input: CreateCompanyInput,
  ): Promise<CompanySummary> {
    try {
      const [row] = await withTenant(this.db, m.organizationId, (tx) =>
        tx
          .insert(companies)
          .values({ organizationId: m.organizationId, ...input })
          .returning(summaryColumns),
      );
      return row;
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictException({
          code: 'COMPANY_EXISTS',
          message: 'Ya registraste una empresa con ese RUC.',
          fields: { ruc: 'Ya existe una empresa con este RUC.' },
        });
      }
      throw err;
    }
  }
}

/**
 * Ensures the company exists in the tenant (RLS) and is within the
 * membership's company scope. 404 otherwise, so ids from other tenants are
 * indistinguishable from missing ones.
 */
export async function assertCompanyAccess(
  tx: Tx,
  m: MembershipContext,
  companyId: string,
): Promise<void> {
  if (m.companyIds && !m.companyIds.includes(companyId))
    throw companyNotFound();
  const [row] = await tx
    .select({ id: companies.id })
    .from(companies)
    .where(and(eq(companies.id, companyId)));
  if (!row) throw companyNotFound();
}

function companyNotFound() {
  return new NotFoundException({
    code: 'COMPANY_NOT_FOUND',
    message: 'No encontramos esa empresa.',
  });
}
