import { PANAMA_TABLES, type LegalTables } from '@peopletrak/payroll-engine';
import type { Database } from './client';
import { legalTableVersions } from './schema';

/** Loads the engine's legal tables into `legal_table_versions` (idempotent). */
export async function seedLegalTables(
  db: Database,
  createdBy: string,
  tables: LegalTables = PANAMA_TABLES,
): Promise<number> {
  const rows = Object.entries(tables).flatMap(([code, versions]) =>
    versions.map((v: LegalTables[keyof LegalTables][number]) => ({
      code,
      version: v.version,
      validFrom: v.validFrom,
      validTo: v.validTo,
      status: v.status,
      source: v.source,
      data: v.data,
      createdBy,
    })),
  );
  const inserted = await db
    .insert(legalTableVersions)
    .values(rows)
    .onConflictDoNothing({
      target: [legalTableVersions.code, legalTableVersions.version],
    })
    .returning({ id: legalTableVersions.id });
  return inserted.length;
}

/** Reads active legal tables back into the engine's shape. */
export async function loadLegalTables(db: Database): Promise<LegalTables> {
  const rows = await db.select().from(legalTableVersions);
  const out: LegalTables = {
    css: [],
    seguroEducativo: [],
    isr: [],
    decimo: [],
    overtime: [],
    recurringDeductionLimit: [],
    absenceTypes: [],
    vacation: [],
  };
  for (const r of rows) {
    const list = out[r.code as keyof LegalTables] as unknown[] | undefined;
    if (!list) continue;
    list.push({
      version: r.version,
      validFrom: r.validFrom,
      validTo: r.validTo,
      status: r.status,
      source: r.source,
      data: r.data,
    });
  }
  return out;
}
