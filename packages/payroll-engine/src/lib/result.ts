import type { Amount, IsoDate, Percent } from './legal-tables';

export type LineKind = 'earning' | 'deduction' | 'employer';

/**
 * One line of a payslip. "Cada línea, en orden": every amount carries the
 * base it was computed on, the rate, a human-readable formula and the legal
 * table version that supplied the rate.
 */
export interface PayLine {
  code: string;
  label: string;
  kind: LineKind;
  /**
   * Rounded to two decimals. Deductions are positive numbers; only an
   * adjustment is negative: pay taken back, or a deduction given back.
   */
  amount: Amount;
  base?: Amount;
  rate?: Percent;
  formula: string;
  tableVersion?: string;
  /** Set on loan and recurring-deduction lines: which one, and its saldo around this payslip. */
  deduction?: {
    id: string;
    balanceBefore: Amount;
    balanceAfter: Amount;
  };
  /** Set on the salary line: the unpaid days it discounts, by absence (FR-AUS-03). */
  absences?: { id: string; days: IsoDate[] }[];
  /** Set on a vacation line: the vacations it pays, in full (FR-VAC-04). */
  vacation?: { id: string; days: number };
  /**
   * Set on the line that takes back paid vacation days not taken
   * (FR-CIC-11): a negative earning.
   */
  vacationReturn?: { id: string; days: number };
  /** Set on an adjustment: the approved run it corrects (FR-CIC-11). */
  adjusts?: { runId: string };
}

export type AlertCode =
  | 'NET_NEGATIVE'
  | 'BELOW_MINIMUM_WAGE'
  | 'ZERO_GROSS'
  /** A recurring deduction was cut so the net pay does not go below zero. */
  | 'RECURRING_DEDUCTION_CAPPED'
  /** A recurring deduction was cut by the legal limit on recurring deductions. */
  | 'DEDUCTION_LIMIT_CAPPED'
  /** Unpaid days of closed periods that did not fit in this salary: they stay for the next payroll. */
  | 'ABSENCE_CARRIED_OVER'
  /** Vacations that began before the first payroll: discounted here, but paid outside. */
  | 'VACATION_PAID_OUTSIDE'
  /** Paid vacation days not taken that did not fit in this pay: they stay for the next payroll. */
  | 'VACATION_RETURN_CARRIED_OVER';

export interface PayAlert {
  code: AlertCode;
  message: string;
}

export interface PayTotals {
  gross: Amount;
  deductions: Amount;
  net: Amount;
  employerContributions: Amount;
  /** Gross + employer contributions. */
  employerCost: Amount;
}

export interface PayslipResult {
  employeeId: string;
  kind: 'regular' | 'decimo';
  period: { start: IsoDate; end: IsoDate; payDate: IsoDate };
  lines: PayLine[];
  totals: PayTotals;
  /** Table code → version used. Stored with the payroll so it can be recalculated exactly. */
  tableVersions: Record<string, string>;
  alerts: PayAlert[];
  /** Pending vacation days at the period end; set when the run is approved (FR-VAC-07). */
  vacationBalance?: { days: number; date: IsoDate };
}
