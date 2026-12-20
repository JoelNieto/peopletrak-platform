import { Dec } from './decimal';
import { fmtAmount, fmtPct } from './format';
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
} from './legal-tables';
import type { PayAlert, PayLine, PayslipResult } from './result';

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
}

export interface RegularPayslipInput {
  employeeId: string;
  monthlySalary: Amount;
  frequency: PayFrequency;
  period: { start: IsoDate; end: IsoDate; payDate: IsoDate };
  /**
   * Days of the period not paid by the employer: unpaid leave, unjustified
   * absence, sick days paid by the CSS, days before hire or after exit.
   * Each is worth monthly salary ÷ 30.
   */
  unpaidDays?: number;
  extraEarnings?: ExtraEarning[];
  otherDeductions?: OtherDeduction[];
  /** Riesgos profesionales rate assigned to the company by the CSS. */
  employerRiskRate: Percent;
  /** Minimum monthly wage for the employee's region and activity, if known. */
  minimumMonthlyWage?: Amount;
}

const DAYS_PER_MONTH = 30;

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
  const fullPeriodSalary = monthly.div(periodsPerMonth);
  const unpaidDays = input.unpaidDays ?? 0;
  const unpaidAmount = monthly.div(DAYS_PER_MONTH).mul(unpaidDays);
  const salary = Dec.max(fullPeriodSalary.sub(unpaidAmount), 0).round2();
  const salaryFormula =
    unpaidDays > 0
      ? `${fmtAmount(monthly)} ÷ ${periodsPerMonth} − ${fmtAmount(monthly)} ÷ ${DAYS_PER_MONTH} × ${unpaidDays} días no remunerados`
      : periodsPerMonth === 2
        ? `${fmtAmount(monthly)} ÷ 2`
        : `${fmtAmount(monthly)} mensual`;
  lines.push({
    code: 'SALARIO',
    label:
      input.frequency === 'quincenal' ? 'Salario quincenal' : 'Salario mensual',
    kind: 'earning',
    amount: salary.toFixed2(),
    base: monthly.toFixed2(),
    formula: salaryFormula,
  });

  let cssBase = salary;
  let seBase = salary;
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
  const isrOnSalary = proportionalWithholding(salary, projection, isr.data);
  const isrOnExtras = marginalWithholding(isrExtra, projection, isr.data);
  const isrAmount = isrOnSalary.add(isrOnExtras).round2();
  lines.push({
    code: 'ISR',
    label: 'Impuesto sobre la renta',
    kind: 'deduction',
    amount: isrAmount.toFixed2(),
    base: projection.toFixed2(),
    formula:
      `Proyección anual ${fmtAmount(projection)} (${fmtAmount(monthly)} × ${isr.data.projectionMonths})` +
      ` · retención proporcional ${fmtAmount(salary)} / ${fmtAmount(projection)}` +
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
  const alerts: PayAlert[] = [];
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
