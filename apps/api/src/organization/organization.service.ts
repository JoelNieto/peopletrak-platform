import { Inject, Injectable } from '@nestjs/common';
import {
  companies,
  type Database,
  memberships,
  organizations,
  type Tx,
  withTenant,
} from '@peopletrak/db';
import { count, eq } from 'drizzle-orm';
import type { MembershipContext } from '../auth/request-context';
import type { UpdateOrganizationInput } from '../companies/companies.schemas';
import { DB } from '../db/db.module';

export interface OrganizationDetail {
  id: string;
  name: string;
  companyCount: number;
  memberCount: number;
  createdAt: Date;
}

/** The caller's organization: its name and size (FR-ORG-01/02). */
@Injectable()
export class OrganizationService {
  constructor(@Inject(DB) private readonly db: Database) {}

  get(m: MembershipContext): Promise<OrganizationDetail> {
    return withTenant(this.db, m.organizationId, (tx) =>
      this.detail(tx, m.organizationId),
    );
  }

  rename(
    m: MembershipContext,
    input: UpdateOrganizationInput,
  ): Promise<{ before: OrganizationDetail; after: OrganizationDetail }> {
    return withTenant(this.db, m.organizationId, async (tx) => {
      const before = await this.detail(tx, m.organizationId);
      await tx
        .update(organizations)
        .set({ name: input.name })
        .where(eq(organizations.id, m.organizationId));
      return { before, after: { ...before, name: input.name } };
    });
  }

  private async detail(tx: Tx, id: string): Promise<OrganizationDetail> {
    // RLS limits every table to the tenant, so the counts need no filter.
    const [org] = await tx
      .select()
      .from(organizations)
      .where(eq(organizations.id, id));
    const [{ companyCount }] = await tx
      .select({ companyCount: count() })
      .from(companies);
    const [{ memberCount }] = await tx
      .select({ memberCount: count() })
      .from(memberships);
    return {
      id: org.id,
      name: org.name,
      companyCount,
      memberCount,
      createdAt: org.createdAt,
    };
  }
}
