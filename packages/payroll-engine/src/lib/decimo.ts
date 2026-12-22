import { Dec } from './decimal';
import { fmtAmount, fmtPct } from './format';
import { projectAnnualIncome, proportionalWithholding } from './isr';
import {
  type Amount,
  type DecimoPartida,
  type DecimoTable,
  type IsoDate,
  type LegalTables,
  type MonthDay,
  selectVersion,
} from './legal-tables';
import { summarize } from './payslip';
import type { PayLine, PayslipResult } from './result';

export interface DecimoWindow {
  partida: 1 | 2 | 3;
  /** Year of the pay date. */
  year: number;
  from: IsoDate;
  to: IsoDate;
  payDate: IsoDate;
}

const iso = (year: number, md: MonthDay) =>
  `${year}-${String(md.month).padStart(2, '0')}-${String(md.day).padStart(2, '0')}`;

/** Earnings window and pay date of a partida whose pay date falls in `year`. */
export function decimoWindow(
  year: number,
  partida: 1 | 2 | 3,
  table: DecimoTable,
): DecimoWindow {
  const p = findPartida(table, partida);
  // A window that starts later in the calendar than it ends begins in the previous year.
  const startsPrevYear =
    p.from.month > p.to.month ||
    (p.from.month === p.to.month && p.from.day > p.to.day);
  return {
    partida,
    year,
    from: iso(startsPrevYear ? year - 1 : year, p.from),
    to: iso(year, p.to),
    payDate: iso(year, p.payDate),
  };
}

/** The partida window that contains `date` (for provisions and settlements). */
export function decimoWindowFor(
  date: IsoDate,
  table: DecimoTable,
): DecimoWindow {
  const year = Number(date.slice(0, 4));
  for (const y of [year, year + 1]) {
    for (const p of table.partidas) {
      const w = decimoWindow(y, p.number, table);
      if (w.from <= date && date <= w.to) return w;
    }
  }
  throw new Error(`No décimo window contains ${date}`);
}

function findPartida(table: DecimoTable, n: 1 | 2 | 3): DecimoPartida {
  const p = table.partidas.find((x) => x.number === n);
  if (!p) throw new Error(`Décimo table has no partida ${n}`);
  return p;
}

export interface DecimoInput {
  employeeId: string;
  year: number;
  partida: 1 | 2 | 3;
  /**
   * Sum of computable earnings in the window (salary, overtime, commissions;
   * which concepts count is configured per earning type).
   */
  computableEarnings: Amount;
  /** Current monthly salary, for the annual ISR projection. */
  monthlySalary: Amount;
}

/**
 * Calculates a décimo tercer mes partida: computable earnings ÷ 12, with the
 * reduced CSS rates, no Seguro Educativo, and ISR per the annual projection.
 */
export function calculateDecimoPartida(
  input: DecimoInput,
  tables: LegalTables,
): PayslipResult {
  // The décimo table itself is chosen by the pay year; the rate tables by the pay date.
  const decimo = selectVersion('decimo', tables.decimo, `${input.year}-01-01`);
  const window = decimoWindow(input.year, input.partida, decimo.data);
  const css = selectVersion('css', tables.css, window.payDate);
  const isr = selectVersion('isr', tables.isr, window.payDate);

  const earnings = Dec.of(input.computableEarnings);
  const amount = earnings.div(decimo.data.divisor).round2();
  const lines: PayLine[] = [];

  lines.push({
    code: 'DECIMO',
    label: `Décimo tercer mes · ${ordinal(input.partida)} partida`,
    kind: 'earning',
    amount: amount.toFixed2(),
    base: earnings.toFixed2(),
    formula: `Ingresos computables ${window.from} – ${window.to}: ${fmtAmount(earnings)} ÷ ${decimo.data.divisor}`,
    tableVersion: decimo.version,
  });

  const cssEmployee = amount.mul(Dec.pct(css.data.decimoEmployee)).round2();
  lines.push({
    code: 'CSS_DECIMO',
    label: 'Seguro Social (CSS) sobre décimo',
    kind: 'deduction',
    amount: cssEmployee.toFixed2(),
    base: amount.toFixed2(),
    rate: css.data.decimoEmployee,
    formula: `${fmtPct(css.data.decimoEmployee)} × ${fmtAmount(amount)}`,
    tableVersion: css.version,
  });

  const projection = projectAnnualIncome(input.monthlySalary, isr.data);
  const isrAmount = proportionalWithholding(
    amount,
    projection,
    isr.data,
  ).round2();
  lines.push({
    code: 'ISR',
    label: 'Impuesto sobre la renta',
    kind: 'deduction',
    amount: isrAmount.toFixed2(),
    base: projection.toFixed2(),
    formula: `Proyección anual ${fmtAmount(projection)} · retención proporcional ${fmtAmount(amount)} / ${fmtAmount(projection)}`,
    tableVersion: isr.version,
  });

  const cssEmployer = amount.mul(Dec.pct(css.data.decimoEmployer)).round2();
  lines.push({
    code: 'CSS_DECIMO_PATRONAL',
    label: 'CSS patronal sobre décimo',
    kind: 'employer',
    amount: cssEmployer.toFixed2(),
    base: amount.toFixed2(),
    rate: css.data.decimoEmployer,
    formula: `${fmtPct(css.data.decimoEmployer)} × ${fmtAmount(amount)}`,
    tableVersion: css.version,
  });

  return {
    employeeId: input.employeeId,
    kind: 'decimo',
    period: { start: window.from, end: window.to, payDate: window.payDate },
    lines,
    totals: summarize(lines),
    tableVersions: {
      decimo: decimo.version,
      css: css.version,
      isr: isr.version,
    },
    alerts: [],
  };
}

/**
 * Earnings that are not salary for the décimo: a bonus the CSS doesn't treat
 * as salary (#25). Everything else the regular payslip pays counts (salary,
 * overtime, bonuses); provisional until the labor advisor confirms (#33).
 */
export const DECIMO_EXCLUDED_EARNINGS: readonly string[] = [
  'BONIFICACION_EXENTA',
];

/** The computable earnings of a regular payslip, for its décimo partida. */
export function decimoComputable(result: PayslipResult): Amount {
  return result.lines
    .filter(
      (l) => l.kind === 'earning' && !DECIMO_EXCLUDED_EARNINGS.includes(l.code),
    )
    .reduce((sum, l) => sum.add(l.amount), Dec.ZERO)
    .toFixed2();
}

/** Accrued décimo liability for the current window: computable earnings so far ÷ divisor. */
export function decimoProvision(
  computableEarningsToDate: Amount,
  table: DecimoTable,
): Amount {
  return Dec.of(computableEarningsToDate).div(table.divisor).toFixed2();
}

function ordinal(n: 1 | 2 | 3): string {
  return n === 1 ? '1ª' : n === 2 ? '2ª' : '3ª';
}
