import type { AbsenceType, LegalTables } from '@peopletrak/payroll-engine';

/** Vacations are an absence whose days are paid on their own line (FR-VAC-03). */
export const VACATION = 'vacaciones';

/**
 * The type vacations are recorded with. Its rules are in the `vacation` legal
 * table, not in `absenceTypes`: the salary covers none of its days, and
 * vacation pay takes its place.
 */
export const VACATION_TYPE: AbsenceType = {
  code: VACATION,
  label: 'Vacaciones',
  paidBy: 'empleador',
  employerDays: 0,
  employerDaysByCertificate: false,
  requiresCertificate: false,
  entitledDays: null,
};

/** The type of an absence, as the table version it was recorded with defines it. */
export function findAbsenceType(
  tables: LegalTables,
  absence: { type: string; tableVersion: string },
): AbsenceType | undefined {
  if (absence.type === VACATION) return VACATION_TYPE;
  return tables.absenceTypes
    .find((v) => v.version === absence.tableVersion)
    ?.data.types.find((t) => t.code === absence.type);
}
