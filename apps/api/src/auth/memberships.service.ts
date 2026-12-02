import { Inject, Injectable } from '@nestjs/common';
import {
  memberships,
  organizations,
  withScope,
  type Database,
} from '@peopletrak/db';
import { asc, eq } from 'drizzle-orm';
import { DB } from '../db/db.module';
import type { MembershipContext } from './request-context';

@Injectable()
export class MembershipsService {
  constructor(@Inject(DB) private readonly db: Database) {}

  /** The user's memberships, visible through the `own_memberships` RLS policy. */
  forUser(userId: string): Promise<MembershipContext[]> {
    return withScope(this.db, { userId }, (tx) =>
      tx
        .select({
          organizationId: memberships.organizationId,
          organizationName: organizations.name,
          role: memberships.role,
          companyIds: memberships.companyIds,
        })
        .from(memberships)
        .innerJoin(
          organizations,
          eq(organizations.id, memberships.organizationId),
        )
        .where(eq(memberships.userId, userId))
        .orderBy(asc(organizations.createdAt)),
    );
  }
}
