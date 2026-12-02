import { sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool, type PoolConfig } from 'pg';
import * as schema from './schema';

export type Database = NodePgDatabase<typeof schema>;
export type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];

export function createDb(config: string | PoolConfig): {
  db: Database;
  pool: Pool;
} {
  const pool = new Pool(
    typeof config === 'string' ? { connectionString: config } : config,
  );
  return { db: drizzle(pool, { schema }), pool };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface RequestScope {
  /** Better Auth user id: lets RLS show the user's own memberships. */
  userId?: string;
  /** Tenant: lets RLS show that organization's rows. */
  organizationId?: string;
}

/**
 * Runs `fn` in a transaction scoped to a user and/or tenant. RLS policies read
 * `app.user_id` and `app.organization_id`, set here with `is_local = true` so
 * they never leak to other requests sharing the pooled connection.
 */
export async function withScope<T>(
  db: Database,
  scope: RequestScope,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  if (scope.organizationId !== undefined && !UUID.test(scope.organizationId)) {
    throw new Error('withScope: invalid organization id');
  }
  return db.transaction(async (tx) => {
    if (scope.organizationId) {
      await tx.execute(
        sql`select set_config('app.organization_id', ${scope.organizationId}, true)`,
      );
    }
    if (scope.userId) {
      await tx.execute(
        sql`select set_config('app.user_id', ${scope.userId}, true)`,
      );
    }
    return fn(tx);
  });
}

/** Shorthand for {@link withScope} with only a tenant. */
export function withTenant<T>(
  db: Database,
  organizationId: string,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  if (!UUID.test(organizationId)) {
    return Promise.reject(new Error('withTenant: invalid organization id'));
  }
  return withScope(db, { organizationId }, fn);
}

export function isUuid(value: string): boolean {
  return UUID.test(value);
}

/** Applies migrations. Run with an owner/superuser connection, never the app role. */
/** `migrationsFolder` is packages/db/migrations (shipped next to the build in deployments). */
export async function runMigrations(db: Database, migrationsFolder: string) {
  await migrate(db, { migrationsFolder });
}
