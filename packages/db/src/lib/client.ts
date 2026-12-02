import { sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool, type PoolConfig } from 'pg';
import { fileURLToPath } from 'node:url';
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

/**
 * Runs `fn` in a transaction scoped to one tenant. RLS policies read
 * `app.organization_id`, set here with `is_local = true` so it never leaks to
 * other requests sharing the pooled connection.
 */
export async function withTenant<T>(
  db: Database,
  organizationId: string,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  if (!UUID.test(organizationId))
    throw new Error('withTenant: invalid organization id');
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`select set_config('app.organization_id', ${organizationId}, true)`,
    );
    return fn(tx);
  });
}

export const MIGRATIONS_FOLDER = fileURLToPath(
  new URL('../../migrations', import.meta.url),
);

/** Applies migrations. Run with an owner/superuser connection, never the app role. */
export async function runMigrations(
  db: Database,
  migrationsFolder = MIGRATIONS_FOLDER,
) {
  await migrate(db, { migrationsFolder });
}
