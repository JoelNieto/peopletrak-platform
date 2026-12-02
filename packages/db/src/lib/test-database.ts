import { sql } from 'drizzle-orm';
import { createDb, runMigrations } from './client';

export interface TestDatabase {
  /** Superuser connection to the test database (fixtures, inspection). */
  adminUrl: string;
  /** Connection as the API's role: member of peopletrak_app, subject to RLS. */
  appUrl: string;
}

const OWNER = 'pt_test_owner';

/**
 * Recreates a disposable test database the way production runs it: the
 * schema and every object are owned by a NON-superuser role, so FORCE RLS
 * applies to SECURITY DEFINER functions too, and the app connects as a
 * member of `peopletrak_app`.
 */
export async function prepareTestDatabase(
  superuserUrl: string,
  opts: { database: string; appRole: string; migrationsFolder: string },
): Promise<TestDatabase> {
  const server = createDb(superuserUrl);
  try {
    const exists = await server.db.execute(
      sql`select 1 from pg_database where datname = ${opts.database}`,
    );
    if (exists.rows.length === 0)
      await server.db.execute(sql.raw(`create database "${opts.database}"`));
    await server.db.execute(
      sql.raw(`do $$ begin
        create role ${OWNER} login password '${OWNER}' nosuperuser createrole;
      exception when duplicate_object or unique_violation then null; end $$`),
    );
    await server.db.execute(
      sql.raw(`do $$ begin
        create role ${opts.appRole} login password '${opts.appRole}' nosuperuser;
      exception when duplicate_object or unique_violation then null; end $$`),
    );
  } finally {
    await server.pool.end();
  }

  const at = (user?: string) => {
    const u = new URL(superuserUrl);
    u.pathname = `/${opts.database}`;
    if (user) {
      u.username = user;
      u.password = user;
    }
    return u.toString();
  };

  const admin = createDb(at());
  try {
    await admin.db.execute(sql`drop schema if exists public cascade`);
    await admin.db.execute(sql`drop schema if exists drizzle cascade`);
    await admin.db.execute(
      sql.raw(`create schema public authorization ${OWNER}`),
    );
    await admin.db.execute(
      sql.raw(`grant create on database "${opts.database}" to ${OWNER}`),
    );
  } finally {
    await admin.pool.end();
  }

  const owner = createDb(at(OWNER));
  try {
    await runMigrations(owner.db, opts.migrationsFolder);
  } finally {
    await owner.pool.end();
  }

  const grant = createDb(at());
  try {
    await grant.db.execute(sql.raw(`grant peopletrak_app to ${opts.appRole}`));
  } finally {
    await grant.pool.end();
  }

  return { adminUrl: at(), appUrl: at(opts.appRole) };
}
