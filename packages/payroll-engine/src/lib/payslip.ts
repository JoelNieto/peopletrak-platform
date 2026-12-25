import { Dec } from './decimal';
import { fmtAmount, fmtDay, fmtPct } from './format';
import {
  marginalWithholding,
  projectAnnualIncome,
  proportionalWithholding,
} from './isr';
import {
  type Amount,
  type IsoDate,
  type LegalTableCode,
  type LegalTables,
  type Percent,
  selectVersion,
  type TableVersion,
} from './legal-tables';
import type { PayAlert, PayLine, PayslipResult } from './result';
import {
  type VacationPayment,
  vacationPay,
  type VacationReturn,
  vacationReturnPay,
} from './vacations';

export type PayFrequency = 'quincenal' | 'mensual';

export interface ExtraEarning {
  code: string;
  label: string;
  amount: Amount;
  /** Defaults: subject to CSS, SE and ISR. */
  subjectToCss?: boolean;
  subjectToSe?: boolean;
  subjectToIsr?: boolean;
  /** How it was calculated, for the payslip; defaults to the label. */
  formula?: string;
  /** Legal table that priced it (e.g. overtime surcharges), kept with the result. */
  table?: { code: LegalTableCode; version: string };
}

export interface OtherDeduction {
  code: string;
  label: string;
  amount: Amount;
  /** Shown on the payslip, e.g. "Saldo pendiente B/. 325.00". */
  detail?: string;
  /** The approved run it corrects; then the amount can be negative: money given back. */
  adjusts?: { runId: string };
}

/**
 * Salary of an approved run paid short (positive) or in excess (negative),
 * settled in this payslip (FR-CIC-11). It is taxed as the salary it corrects.
 */
export interface SalaryAdjustment {
  label: string;
  amount: Amount;
  formula: string;
  adjusts: { runId: string };
}

/**
 * A loan, creditor payment or recurring deduction with a saldo (FR-NOV-02).
 * The engine discounts `min(installment, balance)`, cut down so the net pay
 * does not go below zero and the legal limit (if any) is respected.
 */
export interface RecurringDeduction {
  /** Identifier of the deduction, kept on the payslip line. */
  id: string;
  code: string;
  label: string;
  /** Cuota per payslip. */
  installment: Amount;
  /** Saldo pendiente before this payslip. */
  balance: Amount;
}

/**
 * One day of an approved absence the salary does not cover (FR-AUS-03). A
 * vacation day is one too: it is paid on its own line (FR-VAC-04).
 */
export interface UnpaidAbsenceDay {
  absenceId: string;
  /** What the payslip calls it: «Licencia sin sueldo». */
  label: string;
  day: IsoDate;
  /** Salary in force that day: the day is worth it ÷ 30. */
  monthlySalary: Amount;
  /** Version of the legal table the absence was recorded with. */
  tableVersion: string;
  /** Its table is `vacation`, not `absenceTypes`. */
  vacation?: boolean;
}

/** The unpaid absence days of an employee that enter a payslip, each list oldest first. */
export interface UnpaidAbsences {
  /** Days of this payroll, up to its cut-off. */
  days: UnpaidAbsenceDay[];
  /**
   * Absent every day of this payroll: the whole salary of the period is
   * discounted, whatever its days (a quincena has 13 to 16, not always 15).
   */
  wholePeriod: boolean;
  /**
   * Days of payrolls already closed (RN-AUS-02): only the whole days that fit
   * in what is left of the salary are discounted; the rest stay pending.
   */
  late: UnpaidAbsenceDay[];
}

/** A stretch of the period paid at one monthly salary, both days included. */
export interface SalarySpan {
  monthlySalary: Amount;
  from: IsoDate;
  to: IsoDate;
}

export interface RegularPayslipInput {
  employeeId: string;
  /** Salary in force at the period end: projects the ISR and prices leave and overtime. */
  monthlySalary: Amount;
  /**
   * The days of the period the employee worked, with the salary in force on
   * each (#21, #22). Each span pays its share of the period: period salary ×
   * days ÷ days in the period. Omitted: the whole period at `monthlySalary`.
   */
  salarySpans?: SalarySpan[];
  frequency: PayFrequency;
  period: { start: IsoDate; end: IsoDate; payDate: IsoDate };
  /**
   * Days of the period not paid by the employer: unpaid leave, unjustified
   * absence, sick days paid by the CSS. Each is worth monthly salary ÷ 30.
   * Days before hire or after exit are left out of `salarySpans` instead.
   */
  unpaidDays?: number;
  /** Unpaid days of approved absences (FR-AUS-03), on top of `unpaidDays`. */
  absences?: UnpaidAbsences;
  /** Vacations paid on this payslip, each in full (FR-VAC-04). */
  vacations?: VacationPayment[];
  /** Paid vacation days not taken, taken back here as far as the pay allows (FR-CIC-11). */
  vacationReturns?: VacationReturn[];
  /** Corrections of the salary of approved runs (FR-CIC-11). */
  salaryAdjustments?: SalaryAdjustment[];
  extraEarnings?: ExtraEarning[];
  otherDeductions?: OtherDeduction[];
  /**
   * Loans and recurring deductions, applied after the legal and the manual
   * deductions and in the order given: the first takes what is available
   * first, so the caller orders them (oldest first).
   */
  recurringDeductions?: RecurringDeduction[];
  /** Riesgos profesionales rate assigned to the company by the CSS. */
  employerRiskRate: Percent;
  /** Minimum monthly wage for the employee's region and activity, if known. */
  minimumMonthlyWage?: Amount;
}

const DAYS_PER_MONTH = 30;

/** Days from `from` to `to`, both included. */
function daysInclusive(from: IsoDate, to: IsoDate): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
}

/** The active version valid on `date`, or none: for tables that are optional. */
function tryVersion<T>(
  versions: TableVersion<T>[] | undefined,
  date: IsoDate,
): TableVersion<T> | undefined {
  const covers = (v: TableVersion<T>) =>
    v.status === 'active' &&
    v.validFrom <= date &&
    (v.validTo === null || date <= v.validTo);
  return (versions ?? []).some(covers)
    ? selectVersion('recurringDeductionLimit', versions ?? [], date)
    : undefined;
}

/**
 * Takes the unpaid absence days off the salary earned: the days of this
 * payroll first, then the late ones that fit in what is left.
 */
function discountAbsences(earned: Dec, absences: UnpaidAbsences | undefined) {
  if (!absences) return { salary: earned, formula: '', taken: [], pending: 0 };
  const worth = (days: UnpaidAbsenceDay[]) =>
    Dec.sum(days.map((d) => Dec.of(d.monthlySalary).div(DAYS_PER_MONTH)));
  let salary = absences.wholePeriod
    ? Dec.ZERO
    : Dec.max(earned.sub(worth(absences.days)), 0);
  // Compared in cents: ÷ 30 leaves a remainder that would push out the last day.
  let fit = 0;
  while (
    fit < absences.late.length &&
    !worth(absences.late.slice(0, fit + 1))
      .round2()
      .gt(salary.round2())
  )
    fit++;
  const late = absences.late.slice(0, fit);
  salary = Dec.max(salary.sub(worth(late)), 0);
  return {
    salary,
    formula:
      describeAbsences(absences.days, absences.wholePeriod) +
      describeAbsences(late),
    taken: [...absences.days, ...late],
    pending: absences.late.length - fit,
  };
}

/** « − 1,000.00 ÷ 30 × 3 días (Licencia sin sueldo, 3 nov 2026 al 5 nov 2026)». */
function describeAbsences(days: UnpaidAbsenceDay[], wholePeriod = false) {
  const groups: UnpaidAbsenceDay[][] = [];
  for (const d of days) {
    const last = groups[groups.length - 1];
    const before = last?.[last.length - 1];
    if (
      before?.absenceId === d.absenceId &&
      before.monthlySalary === d.monthlySalary &&
      daysInclusive(before.day, d.day) === 2
    )
      last.push(d);
    else groups.push([d]);
  }
  const text = (g: UnpaidAbsenceDay[]) =>
    `${g[0].label}, ${fmtDay(g[0].day)}` +
    (g.length > 1 ? ` al ${fmtDay(g[g.length - 1].day)}` : '');
  if (wholePeriod)
    return ` − período completo (${groups.map(text).join('; ')})`;
  return groups
    .map(
      (g) =>
        ` − ${fmtAmount(g[0].monthlySalary)} ÷ ${DAYS_PER_MONTH} × ${g.length} ${g.length === 1 ? 'día' : 'días'} (${text(g)})`,
    )
    .join('');
}

/** Calculates one employee's regular (quincenal or mensual) payslip. */
export function calculateRegularPayslip(
  input: RegularPayslipInput,
  tables: LegalTables,
): PayslipResult {
  const date = input.period.end;
  const css = selectVersion('css', tables.css, date);
  const se = selectVersion('seguroEducativo', tables.seguroEducativo, date);
  const isr = selectVersion('isr', tables.isr, date);

  const monthly = Dec.of(input.monthlySalary);
  const periodsPerMonth = input.frequency === 'quincenal' ? 2 : 1;
  const lines: PayLine[] = [];

  // ── Earnings ────────────────────────────────────────────────────────────
  const periodDays = daysInclusive(input.period.start, input.period.end);
  const spans = input.salarySpans ?? [
    {
      monthlySalary: input.monthlySalary,
      from: input.period.start,
      to: input.period.end,
    },
  ];
  const parts = spans.map((s) => {
    if (s.from > s.to || s.from < input.period.start || s.to > input.period.end)
      throw new RangeError(
        `Salary span ${s.from}…${s.to} is outside the period ${input.period.start}…${input.period.end}`,
      );
    const days = daysInclusive(s.from, s.to);
    const m = Dec.of(s.monthlySalary);
    const whole = m.div(periodsPerMonth);
    return {
      amount: days === periodDays ? whole : whole.mul(days).div(periodDays),
      formula:
        (periodsPerMonth === 2
          ? `${fmtAmount(m)} ÷ 2`
          : `${fmtAmount(m)} mensual`) +
        (days === periodDays ? '' : ` × ${days}/${periodDays} días`),
    };
  });
  const unpaidDays = input.unpaidDays ?? 0;
  const unpaidAmount = monthly.div(DAYS_PER_MONTH).mul(unpaidDays);
  const absent = discountAbsences(
    Dec.max(Dec.sum(parts.map((p) => p.amount)).sub(unpaidAmount), 0),
    input.absences,
  );
  const lastVersion = (vacation: boolean) =>
    [...absent.taken].reverse().find((d) => !!d.vacation === vacation)
      ?.tableVersion;
  const absenceVersion = lastVersion(false);
  const vacationVersion =
    input.vacations?.[input.vacations.length - 1]?.tableVersion ??
    input.vacationReturns?.[input.vacationReturns.length - 1]?.tableVersion ??
    lastVersion(true);
  const salaryVersion = absenceVersion ?? lastVersion(true);
  const salary = absent.salary.round2();
  const salaryFormula =
    (parts.length ? parts.map((p) => p.formula).join(' + ') : '0.00') +
    (unpaidDays > 0
      ? ` − ${fmtAmount(monthly)} ÷ ${DAYS_PER_MONTH} × ${unpaidDays} días no remunerados`
      : '') +
    absent.formula;
  lines.push({
    code: 'SALARIO',
    label:
      input.frequency === 'quincenal' ? 'Salario quincenal' : 'Salario mensual',
    kind: 'earning',
    amount: salary.toFixed2(),
    base: monthly.toFixed2(),
    formula: salaryFormula,
    ...(salaryVersion && {
      tableVersion: salaryVersion,
      absences: [...new Set(absent.taken.map((d) => d.absenceId))].map(
        (id) => ({
          id,
          days: absent.taken
            .filter((d) => d.absenceId === id)
            .map((d) => d.day),
        }),
      ),
    }),
  });

  // Vacation pay stands in for the salary of those days, so it is taxed like it.
  let vacationTotal = Dec.ZERO;
  for (const v of input.vacations ?? []) {
    const { base, amount, formula } = vacationPay(v);
    lines.push({
      code: 'VACACIONES',
      label: 'Vacaciones',
      kind: 'earning',
      amount: amount.toFixed2(),
      base: base.toFixed2(),
      formula,
      tableVersion: v.tableVersion,
      vacation: { id: v.absenceId, days: v.days },
    });
    vacationTotal = vacationTotal.add(amount);
  }
  const alerts: PayAlert[] = [];
  // Adjustments are taxed as the salary they correct, in this payslip.
  let adjustments = Dec.ZERO;
  for (const a of input.salaryAdjustments ?? []) {
    const amount = Dec.of(a.amount).round2();
    lines.push({
      code: 'AJUSTE_SALARIO',
      label: a.label,
      kind: 'earning',
      amount: amount.toFixed2(),
      formula: a.formula,
      adjusts: a.adjusts,
    });
    adjustments = adjustments.add(amount);
  }
  let ordinary = salary.add(vacationTotal).add(adjustments);
  for (const r of input.vacationReturns ?? []) {
    const back = vacationReturnPay(r, ordinary);
    if (back.pending > 0) {
      const one = back.pending === 1;
      alerts.push({
        code: 'VACATION_RETURN_CARRIED_OVER',
        message: `${one ? 'Queda 1 día' : `Quedan ${back.pending} días`} de vacaciones pagadas y no tomadas sin descontar porque el pago de este período no alcanza. ${one ? 'Se descuenta' : 'Se descuentan'} en la planilla siguiente.`,
      });
    }
    if (back.days === 0) continue;
    lines.push({
      code: 'VACACIONES_NO_TOMADAS',
      label: 'Vacaciones no tomadas',
      kind: 'earning',
      amount: Dec.ZERO.sub(back.amount).toFixed2(),
      base: r.base,
      formula: back.formula,
      tableVersion: r.tableVersion,
      vacationReturn: { id: r.absenceId, days: back.days },
    });
    ordinary = ordinary.sub(back.amount);
  }

  let cssBase = ordinary;
  let seBase = ordinary;
  let isrExtra = Dec.ZERO;
  const extraTables: Record<string, string> = {};
  for (const e of input.extraEarnings ?? []) {
    const amount = Dec.of(e.amount).round2();
    lines.push({
      code: e.code,
      label: e.label,
      kind: 'earning',
      amount: amount.toFixed2(),
      formula: e.formula ?? e.label,
      ...(e.table && { tableVersion: e.table.version }),
    });
    if (e.table) extraTables[e.table.code] = e.table.version;
    if (e.subjectToCss ?? true) cssBase = cssBase.add(amount);
    if (e.subjectToSe ?? true) seBase = seBase.add(amount);
    if (e.subjectToIsr ?? true) isrExtra = isrExtra.add(amount);
  }
  // An excess larger than the pay leaves nothing to tax, not a negative tax.
  cssBase = Dec.max(cssBase, 0);
  seBase = Dec.max(seBase, 0);
  const gross = Dec.sum(
    lines.filter((l) => l.kind === 'earning').map((l) => l.amount),
  );

  // ── Legal deductions ────────────────────────────────────────────────────
  const cssEmployee = cssBase.mul(Dec.pct(css.data.employee)).round2();
  lines.push({
    code: 'CSS',
    label: 'Seguro Social (CSS)',
    kind: 'deduction',
    amount: cssEmployee.toFixed2(),
    base: cssBase.toFixed2(),
    rate: css.data.employee,
    formula: `${fmtPct(css.data.employee)} × ${fmtAmount(cssBase)}`,
    tableVersion: css.version,
  });

  const seEmployee = seBase.mul(Dec.pct(se.data.employee)).round2();
  lines.push({
    code: 'SE',
    label: 'Seguro Educativo',
    kind: 'deduction',
    amount: seEmployee.toFixed2(),
    base: seBase.toFixed2(),
    rate: se.data.employee,
    formula: `${fmtPct(se.data.employee)} × ${fmtAmount(seBase)}`,
    tableVersion: se.version,
  });

  const projection = projectAnnualIncome(monthly, isr.data);
  const isrOnSalary = proportionalWithholding(ordinary, projection, isr.data);
  const isrOnExtras = marginalWithholding(isrExtra, projection, isr.data);
  const isrAmount = Dec.max(isrOnSalary.add(isrOnExtras), 0).round2();
  lines.push({
    code: 'ISR',
    label: 'Impuesto sobre la renta',
    kind: 'deduction',
    amount: isrAmount.toFixed2(),
    base: projection.toFixed2(),
    formula:
      `Proyección anual ${fmtAmount(projection)} (${fmtAmount(monthly)} × ${isr.data.projectionMonths})` +
      ` · retención proporcional ${fmtAmount(ordinary)} / ${fmtAmount(projection)}` +
      (isrExtra.gt(0)
        ? ` + marginal sobre ${fmtAmount(isrExtra)} adicionales`
        : ''),
    tableVersion: isr.version,
  });

  // ── Other deductions ────────────────────────────────────────────────────
  for (const d of input.otherDeductions ?? []) {
    lines.push({
      code: d.code,
      label: d.label,
      kind: 'deduction',
      amount: Dec.of(d.amount).round2().toFixed2(),
      formula: d.detail ?? d.label,
      ...(d.adjusts && { adjusts: d.adjusts }),
    });
  }

  // ── Loans and recurring deductions (FR-NOV-02) ──────────────────────────
  if (absent.pending > 0) {
    const one = absent.pending === 1;
    alerts.push({
      code: 'ABSENCE_CARRIED_OVER',
      message: `${one ? 'Queda 1 día' : `Quedan ${absent.pending} días`} de ausencia de períodos anteriores sin descontar porque el salario de este período no alcanza. ${one ? 'Se descuenta' : 'Se descuentan'} en la planilla siguiente.`,
    });
  }
  const recurring = input.recurringDeductions ?? [];
  const limit = recurring.length
    ? tryVersion(tables.recurringDeductionLimit, date)
    : undefined;
  const maxPercent = limit?.data.maxPercentOfGross ?? null;
  // The legal limit is a share of the gross pay, and it covers all of them together.
  let limitLeft = maxPercent
    ? gross.mul(Dec.pct(maxPercent)).round2()
    : undefined;
  let netLeft = Dec.max(
    gross.sub(
      Dec.sum(lines.filter((l) => l.kind === 'deduction').map((l) => l.amount)),
    ),
    0,
  );
  for (const r of recurring) {
    const balance = Dec.of(r.balance);
    const wanted = Dec.min(Dec.of(r.installment), balance).round2();
    let amount = wanted;
    let byLimit = false;
    if (limitLeft !== undefined && limitLeft.lt(amount)) {
      amount = limitLeft;
      byLimit = !netLeft.lt(limitLeft);
    }
    if (netLeft.lt(amount)) {
      amount = netLeft;
      byLimit = false;
    }
    amount = Dec.max(amount, 0);
    if (amount.lt(wanted)) {
      alerts.push({
        code: byLimit ? 'DEDUCTION_LIMIT_CAPPED' : 'RECURRING_DEDUCTION_CAPPED',
        message: byLimit
          ? `${r.label}: se descontó B/. ${fmtAmount(amount)} de B/. ${fmtAmount(wanted)} porque los descuentos recurrentes no pueden pasar de ${maxPercent}% del bruto. La diferencia sigue en el saldo.`
          : `${r.label}: se descontó B/. ${fmtAmount(amount)} de B/. ${fmtAmount(wanted)} para que el neto no quede en negativo. La diferencia sigue en el saldo.`,
      });
    }
    if (limitLeft !== undefined) limitLeft = limitLeft.sub(amount);
    netLeft = netLeft.sub(amount);
    // A deduction that takes nothing is explained by its alert, not by a 0.00 line.
    if (amount.isZero()) continue;
    const after = balance.sub(amount);
    lines.push({
      code: r.code,
      label: r.label,
      kind: 'deduction',
      amount: amount.toFixed2(),
      formula:
        `Cuota B/. ${fmtAmount(r.installment)}` +
        (amount.lt(Dec.of(r.installment))
          ? ` · se descuenta B/. ${fmtAmount(amount)}`
          : '') +
        ` · Saldo pendiente B/. ${fmtAmount(after)}`,
      deduction: {
        id: r.id,
        balanceBefore: balance.toFixed2(),
        balanceAfter: after.toFixed2(),
      },
      ...(limit && { tableVersion: limit.version }),
    });
  }

  // ── Employer contributions ──────────────────────────────────────────────
  const cssEmployer = cssBase.mul(Dec.pct(css.data.employer)).round2();
  lines.push({
    code: 'CSS_PATRONAL',
    label: 'CSS patronal',
    kind: 'employer',
    amount: cssEmployer.toFixed2(),
    base: cssBase.toFixed2(),
    rate: css.data.employer,
    formula: `${fmtPct(css.data.employer)} × ${fmtAmount(cssBase)}`,
    tableVersion: css.version,
  });
  const seEmployer = seBase.mul(Dec.pct(se.data.employer)).round2();
  lines.push({
    code: 'SE_PATRONAL',
    label: 'Seguro Educativo patronal',
    kind: 'employer',
    amount: seEmployer.toFixed2(),
    base: seBase.toFixed2(),
    rate: se.data.employer,
    formula: `${fmtPct(se.data.employer)} × ${fmtAmount(seBase)}`,
    tableVersion: se.version,
  });
  const risk = cssBase.mul(Dec.pct(input.employerRiskRate)).round2();
  lines.push({
    code: 'RIESGO_PROFESIONAL',
    label: 'Riesgos profesionales',
    kind: 'employer',
    amount: risk.toFixed2(),
    base: cssBase.toFixed2(),
    rate: input.employerRiskRate,
    formula: `${fmtPct(input.employerRiskRate)} × ${fmtAmount(cssBase)} (tasa asignada por la CSS)`,
  });

  const result = summarize(lines);
  if (gross.isZero()) {
    alerts.push({
      code: 'ZERO_GROSS',
      message: 'El colaborador no tiene ingresos en este período.',
    });
  }
  if (Dec.of(result.net).isNegative()) {
    alerts.push({
      code: 'NET_NEGATIVE',
      message: 'El neto a pagar es negativo. Revisa los descuentos.',
    });
  }
  if (input.minimumMonthlyWage && monthly.lt(input.minimumMonthlyWage)) {
    alerts.push({
      code: 'BELOW_MINIMUM_WAGE',
      message: `El salario mensual ${fmtAmount(monthly)} está por debajo del mínimo vigente ${fmtAmount(input.minimumMonthlyWage)}.`,
    });
  }

  return {
    employeeId: input.employeeId,
    kind: 'regular',
    period: input.period,
    lines,
    totals: result,
    tableVersions: {
      css: css.version,
      seguroEducativo: se.version,
      isr: isr.version,
      ...extraTables,
      ...(limit && { recurringDeductionLimit: limit.version }),
      ...(absenceVersion && { absenceTypes: absenceVersion }),
      ...(vacationVersion && { vacation: vacationVersion }),
    },
    alerts,
  };
}

/** Totals from already-rounded lines, so payslip, report and ACH always agree. */
export function summarize(lines: PayLine[]): PayslipResult['totals'] {
  const sumKind = (kind: PayLine['kind']) =>
    Dec.sum(lines.filter((l) => l.kind === kind).map((l) => l.amount));
  const gross = sumKind('earning');
  const deductions = sumKind('deduction');
  const employer = sumKind('employer');
  return {
    gross: gross.toFixed2(),
    deductions: deductions.toFixed2(),
    net: gross.sub(deductions).toFixed2(),
    employerContributions: employer.toFixed2(),
    employerCost: gross.add(employer).toFixed2(),
  };
}
