/**
 * Versioned legal tables.
 *
 * "La ley vive en datos, no en código": every rate and bracket the law can
 * change is a dated version. The engine picks the version whose validity
 * covers the period being calculated (not the date it is calculated on), and
 * every result records which versions it used.
 */

/** ISO calendar date, `YYYY-MM-DD`. */
export type IsoDate = string;

/** A percentage as a decimal string: "9.75" means 9.75%. */
export type Percent = string;

/** A money amount as a decimal string in balboas: "11000.00". */
export type Amount = string;

export interface TableVersion<T> {
  /** Stable identifier shown on payslips, e.g. "CSS 2025-04". */
  version: string;
  validFrom: IsoDate;
  /** Inclusive; `null` means open-ended. */
  validTo: IsoDate | null;
  /** Only `active` versions are used by the engine; `draft` ones are for testing. */
  status: 'draft' | 'active';
  /** Legal source or note, for traceability. */
  source: string;
  data: T;
}

export interface CssRates {
  employee: Percent;
  employer: Percent;
  /** Reduced rates that apply to the décimo tercer mes. */
  decimoEmployee: Percent;
  decimoEmployer: Percent;
}

export interface SeguroEducativoRates {
  employee: Percent;
  employer: Percent;
}

export interface IsrBracket {
  /** Annual taxable income lower bound (exclusive of the previous bracket's top). */
  from: Amount;
  /** Upper bound, `null` for the last bracket. */
  to: Amount | null;
  /** Rate applied to the excess over `from`. */
  rate: Percent;
  /** Fixed tax accumulated from previous brackets. */
  fixed: Amount;
}

export interface IsrTable {
  brackets: IsrBracket[];
  /**
   * Months of salary used to project annual income (12 + décimo).
   * Pending validation with the tax advisor (PRD open question).
   */
  projectionMonths: number;
}

export interface MonthDay {
  month: number; // 1–12
  day: number; // 1–31
}

export interface DecimoPartida {
  number: 1 | 2 | 3;
  /** First day of the earnings window (in the previous calendar year for partida 1). */
  from: MonthDay;
  to: MonthDay;
  payDate: MonthDay;
}

export interface DecimoTable {
  partidas: DecimoPartida[];
  /** Computable earnings ÷ divisor = amount of the partida. */
  divisor: number;
}

export type OvertimeKind = 'diurna' | 'nocturna' | 'mixta_nocturna';

export interface OvertimeTable {
  /** Surcharge over the ordinary hourly rate, by kind. */
  surcharges: Record<OvertimeKind, Percent>;
}

export interface RecurringDeductionLimit {
  /**
   * Most the recurring deductions (loans, creditors) of a payslip may add up
   * to, as a percentage of its gross pay. `null`: no limit — the default until
   * the labour advisor confirms the legal one (open question #34).
   */
  maxPercentOfGross: Percent | null;
}

/** Who pays the days of an absence (RN-AUS-01). */
export type AbsencePayer = 'empleador' | 'empleador_css' | 'css' | 'nadie';

export interface AbsenceType {
  /** Stable identifier kept on the absence, e.g. `incapacidad`. */
  code: string;
  label: string;
  paidBy: AbsencePayer;
  /**
   * First calendar days the employer pays; the rest are discounted at monthly
   * salary ÷ 30. `null`: every day is paid.
   */
  employerDays: number | null;
  /** The employer days may be changed on each absence, as its certificate says. */
  employerDaysByCertificate: boolean;
  /** A certificate number is required. */
  requiresCertificate: boolean;
  /** Days the law grants, for a warning when exceeded; `null` until confirmed. */
  entitledDays: number | null;
}

export interface AbsenceTypesTable {
  types: AbsenceType[];
}

/** Vacations (Código de Trabajo, arts. 54 and following). */
export interface VacationTable {
  /** Days earned by each full period… */
  daysPerPeriod: number;
  /** …of this many months of continuous work. */
  periodMonths: number;
  /** Months averaged to compare with the last salary (FR-VAC-04). */
  averageMonths: number;
  /** Pending days from which HR is warned, and the most that may pile up (FR-VAC-05). */
  alertDays: number;
  maxDays: number;
}

export interface LegalTables {
  css: TableVersion<CssRates>[];
  seguroEducativo: TableVersion<SeguroEducativoRates>[];
  isr: TableVersion<IsrTable>[];
  decimo: TableVersion<DecimoTable>[];
  overtime: TableVersion<OvertimeTable>[];
  recurringDeductionLimit: TableVersion<RecurringDeductionLimit>[];
  absenceTypes: TableVersion<AbsenceTypesTable>[];
  vacation: TableVersion<VacationTable>[];
}

export type LegalTableCode = keyof LegalTables;

export class LegalTableError extends Error {}

/** Picks the single active version valid on `date`. Throws on none or overlap. */
export function selectVersion<T>(
  code: LegalTableCode,
  versions: TableVersion<T>[],
  date: IsoDate,
): TableVersion<T> {
  const matches = versions.filter(
    (v) =>
      v.status === 'active' &&
      v.validFrom <= date &&
      (v.validTo === null || date <= v.validTo),
  );
  if (matches.length === 0) {
    throw new LegalTableError(
      `No active ${code} table version valid on ${date}`,
    );
  }
  if (matches.length > 1) {
    throw new LegalTableError(
      `Overlapping ${code} table versions on ${date}: ${matches.map((m) => m.version).join(', ')}`,
    );
  }
  return matches[0];
}
