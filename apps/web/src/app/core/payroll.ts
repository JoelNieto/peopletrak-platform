import type { PayrollRunLine, PayrollStatus } from './api.types';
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

/** «1–15 dic 2026»; across months is not possible, so one month name is enough. */
export function periodRange(start: string, end: string): string {
  const [y, m, d1] = start.split('-').map(Number);
  const d2 = Number(end.split('-')[2]);
  return `${d1}–${d2} ${MONTH_NAMES[m - 1].slice(0, 3)} ${y}`;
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

/** The amounts the run table shows per employee, from the engine's payslip lines. */
export function lineBreakdown(line: PayrollRunLine) {
  const amount = (code: string) =>
    line.result.lines
      .filter((l) => l.code === code && l.kind === 'deduction')
      .reduce((sum, l) => sum + Number(l.amount), 0);
  const css = amount('CSS');
  const se = amount('SE');
  const isr = amount('ISR');
  const other = Math.max(0, Number(line.deductions) - css - se - isr);
  return { css, se, isr, other };
}
