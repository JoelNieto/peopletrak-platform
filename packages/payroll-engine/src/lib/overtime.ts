import { Dec } from './decimal';
import { fmtAmount, fmtPct } from './format';
import {
  type Amount,
  type IsoDate,
  type LegalTables,
  type OvertimeKind,
  selectVersion,
} from './legal-tables';
import type { ExtraEarning } from './payslip';

export interface OvertimeInput {
  monthlySalary: Amount;
  /** Contracted weekly hours, e.g. 48 for a full diurnal jornada. */
  weeklyHours: number;
  hours: string;
  kind: OvertimeKind;
  date: IsoDate;
}

/** Ordinary hourly rate: monthly × 12 ÷ 52 ÷ weekly hours. */
export function hourlyRate(monthlySalary: Amount, weeklyHours: number): Dec {
  return Dec.of(monthlySalary).mul(12).div(52).div(weeklyHours);
}

const LABEL: Record<OvertimeKind, string> = {
  diurna: 'Horas extra diurnas',
  nocturna: 'Horas extra nocturnas',
  mixta_nocturna: 'Horas extra mixtas nocturnas',
};

/**
 * Overtime pay with the surcharge from the overtime table, as an
 * {@link ExtraEarning} ready to feed a regular payslip.
 * Surcharges pending validation with the labour advisor.
 */
export function overtimeEarning(
  input: OvertimeInput,
  tables: LegalTables,
): ExtraEarning & {
  formula: string;
  tableVersion: string;
} {
  if (!(input.kind in LABEL))
    throw new RangeError(`Unknown overtime kind: ${input.kind}`);
  const table = selectVersion('overtime', tables.overtime, input.date);
  const surcharge = table.data.surcharges[input.kind];
  const rate = hourlyRate(input.monthlySalary, input.weeklyHours);
  const amount = rate
    .mul(Dec.ONE.add(Dec.pct(surcharge)))
    .mul(input.hours)
    .round2();
  return {
    code: `HE_${input.kind.toUpperCase()}`,
    label: LABEL[input.kind],
    amount: amount.toFixed2(),
    formula: `${input.hours} h × ${fmtAmount(rate)} × (1 + ${fmtPct(surcharge)})`,
    tableVersion: table.version,
    table: { code: 'overtime', version: table.version },
  };
}
