import type {
  AdjustmentKind,
  PayrollRunLine,
  PayrollStatus,
} from './api.types';
import { MONTH_NAMES, daysInMonth } from './dates';

/** The cycle, in order (FRD-05 FR-CIC-06/08). */
export const PAYROLL_STEPS: { status: PayrollStatus; label: string }[] = [
  { status: 'borrador', label: 'Borrador' },
  { status: 'calculada', label: 'Calculada' },
  { status: 'en_revision', label: 'En revisión' },
  { status: 'aprobada', label: 'Aprobada' },
  { status: 'pagada', label: 'Pagada' },
];

export const STATUS_LABEL: Record<PayrollStatus, string> = Object.fromEntries(
  PAYROLL_STEPS.map((s) => [s.status, s.label]),
) as Record<PayrollStatus, string>;

/** Badge colour per status: waiting on someone reads as warning, closed as success. */
export const STATUS_BADGE: Record<PayrollStatus, string> = {
  borrador: '',
  calculada: 'pt-badge-info',
  en_revision: 'pt-badge-warning',
  aprobada: 'pt-badge-success',
  pagada: 'pt-badge-success',
};

export type Frequency = 'quincenal' | 'mensual';

export interface Period {
  start: string;
  end: string;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** `2026-12-01` (quincenal) → «1ª quincena de diciembre 2026»; mensual → «Diciembre 2026». */
export function periodName(frequency: Frequency, start: string): string {
  const [y, m, d] = start.split('-').map(Number);
  const month = MONTH_NAMES[m - 1];
  if (frequency === 'mensual') {
    return `${month.charAt(0).toUpperCase()}${month.slice(1)} ${y}`;
  }
  return `${d === 1 ? '1ª' : '2ª'} quincena de ${month} ${y}`;
}

/** «1–15 dic 2026»; a décimo window crosses months: «16 ago – 15 dic 2026». */
export function periodRange(start: string, end: string): string {
  const [y1, m1, d1] = start.split('-').map(Number);
  const [y2, m2, d2] = end.split('-').map(Number);
  const mon = (m: number) => MONTH_NAMES[m - 1].slice(0, 3);
  if (y1 === y2 && m1 === m2) return `${d1}–${d2} ${mon(m1)} ${y1}`;
  if (y1 === y2) return `${d1} ${mon(m1)} – ${d2} ${mon(m2)} ${y2}`;
  return `${d1} ${mon(m1)} ${y1} – ${d2} ${mon(m2)} ${y2}`;
}

const ORDINAL = ['1ª', '2ª', '3ª'] as const;

/** A décimo tercer mes partida: the earnings window and the legal pay date. */
export interface DecimoPartida {
  year: number;
  partida: 1 | 2 | 3;
  start: string;
  end: string;
  payDate: string;
}

/**
 * The three partidas paid in `year` (PRD «Décimo tercer mes»): 16 dic – 15 abr,
 * 16 abr – 15 ago and 16 ago – 15 dic, each paid on its last day. The API
 * takes them from the legal table; the screen only lists them.
 */
export function decimoPartidas(year: number): DecimoPartida[] {
  return [
    { partida: 1, start: `${year - 1}-12-16`, end: `${year}-04-15` },
    { partida: 2, start: `${year}-04-16`, end: `${year}-08-15` },
    { partida: 3, start: `${year}-08-16`, end: `${year}-12-15` },
  ].map((p) => ({ ...p, year, payDate: p.end }) as DecimoPartida);
}

/** «Décimo tercer mes · 3ª partida 2026». */
export function decimoName(p: Pick<DecimoPartida, 'year' | 'partida'>): string {
  return `Décimo tercer mes · ${ORDINAL[p.partida - 1]} partida ${p.year}`;
}

/** A run's name, regular or décimo (whose window ends in Apr, Aug or Dec). */
export function runName(r: {
  kind: 'regular' | 'decimo';
  frequency: Frequency;
  periodStart: string;
  periodEnd: string;
}): string {
  if (r.kind === 'decimo') {
    const [y, m] = r.periodEnd.split('-').map(Number);
    return decimoName({ year: y, partida: m <= 4 ? 1 : m <= 8 ? 2 : 3 });
  }
  return periodName(r.frequency, r.periodStart);
}

/** The period that contains `iso`, as the API defines it (day 1/16, or the month). */
export function periodContaining(frequency: Frequency, iso: string): Period {
  const [y, m, d] = iso.split('-').map(Number);
  const last = daysInMonth(y, m);
  const ym = `${y}-${pad(m)}`;
  if (frequency === 'mensual')
    return { start: `${ym}-01`, end: `${ym}-${last}` };
  return d <= 15
    ? { start: `${ym}-01`, end: `${ym}-15` }
    : { start: `${ym}-16`, end: `${ym}-${last}` };
}

/** The period right after `period`. */
export function nextPeriod(frequency: Frequency, period: Period): Period {
  const [y, m, d] = period.end.split('-').map(Number);
  const last = daysInMonth(y, m);
  const next =
    d < last
      ? `${y}-${pad(m)}-${pad(d + 1)}`
      : m === 12
        ? `${y + 1}-01-01`
        : `${y}-${pad(m + 1)}-01`;
  return periodContaining(frequency, next);
}

/** The period right before `period`. */
export function previousPeriod(frequency: Frequency, period: Period): Period {
  const [y, m, d] = period.start.split('-').map(Number);
  const prev =
    d > 1
      ? `${y}-${pad(m)}-${pad(d - 1)}`
      : m === 1
        ? `${y - 1}-12-31`
        : `${y}-${pad(m - 1)}-${daysInMonth(y, m - 1)}`;
  return periodContaining(frequency, prev);
}

/** Adjustments of an approved run (FR-CIC-11), and which way each one goes. */
export const ADJUSTMENTS: Record<
  AdjustmentKind | 'vacaciones_no_tomadas',
  { label: string; minus: boolean }
> = {
  ajuste_salario_faltante: { label: 'Salario que faltó pagar', minus: false },
  ajuste_salario_de_mas: { label: 'Salario pagado de más', minus: true },
  ajuste_descuento_de_mas: { label: 'Descuento cobrado de más', minus: false },
  ajuste_descuento_faltante: {
    label: 'Descuento que faltó hacer',
    minus: true,
  },
  vacaciones_no_tomadas: { label: 'Vacaciones no tomadas', minus: true },
};

export function isAdjustment(kind: string): kind is AdjustmentKind {
  return kind.startsWith('ajuste_');
}

/** The amounts the run table shows per employee, from the engine's payslip lines. */
export function lineBreakdown(line: PayrollRunLine) {
  const amount = (code: string) =>
    line.result.lines
      .filter((l) => l.code === code && l.kind === 'deduction')
      .reduce((sum, l) => sum + Number(l.amount), 0);
  // A décimo payslip has its own CSS line and no Seguro Educativo.
  const css = amount('CSS') + amount('CSS_DECIMO');
  const se = amount('SE');
  const isr = amount('ISR');
  // Can be negative: an adjustment that gives back a deduction (FR-CIC-11).
  const other =
    Math.round((Number(line.deductions) - css - se - isr) * 100) / 100 || 0;
  return { css, se, isr, other };
}
