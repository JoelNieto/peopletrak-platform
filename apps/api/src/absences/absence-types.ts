import type { AbsenceType, LegalTables } from '@peopletrak/payroll-engine';

/** The type of an absence, as the table version it was recorded with defines it. */
export function findAbsenceType(
  tables: LegalTables,
  absence: { type: string; tableVersion: string },
): AbsenceType | undefined {
  return tables.absenceTypes
    .find((v) => v.version === absence.tableVersion)
    ?.data.types.find((t) => t.code === absence.type);
}
