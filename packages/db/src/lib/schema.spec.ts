/**
 * Schema invariants that need no database: the tenant tables RLS relies on,
 * and the shape of the novedades table (FRD-05).
 */
import { getTableName } from 'drizzle-orm';
import { getTableConfig, type PgTable } from 'drizzle-orm/pg-core';
import * as schema from './schema';

const tables = Object.values(schema).filter(
  (v): v is PgTable =>
    typeof v === 'object' &&
    v !== null &&
    Symbol.for('drizzle:IsDrizzleTable') in v,
);
const byName = new Map(tables.map((t) => [getTableName(t), t]));

/** Referenced table of each foreign key, by local column. */
function references(table: PgTable): Record<string, string> {
  return Object.fromEntries(
    getTableConfig(table).foreignKeys.map((fk) => {
      const ref = fk.reference();
      return [ref.columns[0].name, getTableName(ref.foreignTable)];
    }),
  );
}

describe('schema', () => {
  it.each(schema.TENANT_TABLES)(
    '%s carries organization_id, the column its RLS policy filters on',
    (name) => {
      const table = byName.get(name);
      expect(table, `table ${name} in schema.ts`).toBeDefined();
      const config = getTableConfig(table as PgTable);
      const org = config.columns.find((c) => c.name === 'organization_id');
      expect(org?.notNull).toBe(true);
      expect(references(table as PgTable)['organization_id']).toBe(
        'organizations',
      );
    },
  );

  it('ties each novedad to a run and an employee, with one shape per kind', () => {
    const config = getTableConfig(schema.payrollNovelties);
    expect(references(schema.payrollNovelties)).toEqual({
      organization_id: 'organizations',
      payroll_run_id: 'payroll_runs',
      employee_id: 'employees',
      adjusts_run_id: 'payroll_runs',
    });
    expect(config.checks.map((c) => c.name)).toEqual([
      'payroll_novelties_adjusts',
      'payroll_novelties_shape',
    ]);
    expect(config.indexes.map((i) => i.config.name)).toEqual([
      'payroll_novelties_run_idx',
      'payroll_novelties_adjusts_idx',
    ]);
    const nullable = config.columns
      .filter((c) => !c.notNull)
      .map((c) => c.name)
      .sort();
    expect(nullable).toEqual([
      'adjusts_run_id',
      'amount',
      'hours',
      'overtime_kind',
      'work_date',
    ]);
  });
});
