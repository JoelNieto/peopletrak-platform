import { Dec } from './decimal';
import { fmtAmount, fmtDay } from './format';
import type { Amount, IsoDate, VacationTable } from './legal-tables';

/** Commercial month: 11 months × 30 days ÷ 11 = 30 days of vacation, exactly. */
const DAYS_PER_MONTH = 30;

const pad = (n: number, w = 2) => String(n).padStart(w, '0');

/** Moves by whole months, keeping the day when it exists (31 ene + 1 → 28 feb). */
export function addMonths(iso: IsoDate, months: number): IsoDate {
  const [y, m, d] = iso.split('-').map(Number);
  const index = y * 12 + (m - 1) + months;
  const year = Math.floor(index / 12);
  const month = index - year * 12 + 1;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${pad(year, 4)}-${pad(month)}-${pad(Math.min(d, last))}`;
}

/**
 * Vacation days earned from `hireDate` to the end of `date` (art. 54): one per
 * 11 days of service, in months of 30 days, so 11 full months give 30 days.
 * Two decimals; 0 before the hire date.
 */
export function vacationAccrued(
  hireDate: IsoDate,
  date: IsoDate,
  table: VacationTable,
): number {
  if (date < hireDate) return 0;
  // The day after `date`: its own day counts as worked.
  const end = new Date(Date.parse(date) + 86_400_000)
    .toISOString()
    .slice(0, 10);
  const [y1, m1, d1] = hireDate.split('-').map(Number);
  const [y2, m2, d2] = end.split('-').map(Number);
  const months = (y2 - y1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0);
  const rest = Math.round(
    (Date.parse(end) - Date.parse(addMonths(hireDate, months))) / 86_400_000,
  );
  // A 31st day adds nothing: the month is complete the day after.
  const service = months * DAYS_PER_MONTH + Math.min(rest, DAYS_PER_MONTH - 1);
  return Number(
    Dec.of(service)
      .mul(table.daysPerPeriod)
      .div(table.periodMonths * DAYS_PER_MONTH)
      .toFixed2(),
  );
}

/** The next day, after `date`, on which a full period of work is completed. */
export function nextVacationPeriod(
  hireDate: IsoDate,
  date: IsoDate,
  table: VacationTable,
): IsoDate {
  for (let n = 1; ; n++) {
    const day = addMonths(hireDate, n * table.periodMonths);
    if (day > date) return day;
  }
}

/** Approved vacations paid on a payslip, in full, before they start (FR-VAC-04). */
export interface VacationPayment {
  /** The absence record the vacations are. */
  absenceId: string;
  from: IsoDate;
  to: IsoDate;
  /** Calendar days, both ends included. */
  days: number;
  /** Salary in force on the first day. */
  monthlySalary: Amount;
  /** Earnings of the last months paid, or null if there are none. */
  average: { earnings: Amount; months: number } | null;
  tableVersion: string;
}

/** Paid vacation days the employee did not take, to take back (FR-CIC-11). */
export interface VacationReturn {
  absenceId: string;
  /** Days still owed back. */
  days: number;
  /** What the vacations were paid on: average or salary, a month. */
  base: Amount;
  /** Period of the run that paid them. */
  paidIn: { start: IsoDate; end: IsoDate };
  tableVersion: string;
}

/**
 * Takes back the whole days that fit in `available`, at the price they were
 * paid; the rest waits for the next payroll.
 */
export function vacationReturnPay(r: VacationReturn, available: Dec) {
  const worth = (days: number) =>
    Dec.of(r.base).div(DAYS_PER_MONTH).mul(days).round2();
  let days = r.days;
  while (days > 0 && worth(days).gt(available)) days--;
  return {
    days,
    pending: r.days - days,
    amount: worth(days),
    formula: `− ${fmtAmount(r.base)} ÷ ${DAYS_PER_MONTH} × ${days} ${days === 1 ? 'día no tomado' : 'días no tomados'} · se pagaron en la planilla del ${fmtDay(r.paidIn.start)} al ${fmtDay(r.paidIn.end)}`,
  };
}

/**
 * Pay of some vacations: the higher of the average monthly earnings and the
 * last salary, ÷ 30, per day.
 */
export function vacationPay(v: VacationPayment) {
  const average = v.average
    ? Dec.of(v.average.earnings).div(String(v.average.months)).round2()
    : Dec.ZERO;
  const byAverage = average.gt(v.monthlySalary);
  const base = byAverage ? average : Dec.of(v.monthlySalary);
  const dates =
    v.from === v.to ? fmtDay(v.from) : `${fmtDay(v.from)} al ${fmtDay(v.to)}`;
  return {
    base,
    amount: base.div(DAYS_PER_MONTH).mul(v.days).round2(),
    formula:
      `${fmtAmount(base)} ÷ ${DAYS_PER_MONTH} × ${v.days} ${v.days === 1 ? 'día' : 'días'} (${dates})` +
      (byAverage
        ? ` · promedio de los últimos ${v.average?.months} meses`
        : ' · último salario'),
  };
}
