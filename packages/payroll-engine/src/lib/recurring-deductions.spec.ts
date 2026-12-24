/**
 * Loans and recurring deductions in the payslip (FR-NOV-02): the cuota, the
 * net-pay floor, the configurable legal limit and the order they are applied in.
 */
import type { LegalTables } from './legal-tables';
import { PANAMA_TABLES } from './panama-tables';
import {
  calculateRegularPayslip,
  type RecurringDeduction,
  type RegularPayslipInput,
} from './payslip';
import type { PayslipResult } from './result';

const period = {
  start: '2026-12-01',
  end: '2026-12-15',
  payDate: '2026-12-15',
};

const loan = (
  id: string,
  installment: string,
  balance: string,
  label = `Préstamo ${id}`,
): RecurringDeduction => ({
  id,
  code: 'PRESTAMO',
  label,
  installment,
  balance,
});

function payslip(
  salary: string,
  extra: Partial<RegularPayslipInput> = {},
  tables: LegalTables = PANAMA_TABLES,
): PayslipResult {
  return calculateRegularPayslip(
    {
      employeeId: 'e1',
      monthlySalary: salary,
      frequency: 'quincenal',
      period,
      employerRiskRate: '0.98',
      ...extra,
    },
    tables,
  );
}

const withLimit = (maxPercentOfGross: string | null): LegalTables => ({
  ...PANAMA_TABLES,
  recurringDeductionLimit: [
    {
      ...PANAMA_TABLES.recurringDeductionLimit[0],
      data: { maxPercentOfGross },
    },
  ],
});

const amountOf = (r: PayslipResult, code: string) =>
  r.lines.find((l) => l.code === code)?.amount;

describe('recurring deductions', () => {
  it('has no legal limit until the advisor confirms one (#34)', () => {
    expect(
      PANAMA_TABLES.recurringDeductionLimit[0].data.maxPercentOfGross,
    ).toBeNull();
  });

  it('discounts the cuota, explains it and leaves the saldo', () => {
    const base = payslip('1850.00');
    const r = payslip('1850.00', {
      recurringDeductions: [
        loan('d1', '100.00', '325.00', 'Préstamo · Caja de Ahorros'),
      ],
    });
    const l = r.lines.find((x) => x.code === 'PRESTAMO');
    expect(l).toMatchObject({
      amount: '100.00',
      kind: 'deduction',
      label: 'Préstamo · Caja de Ahorros',
      formula: 'Cuota B/. 100.00 · Saldo pendiente B/. 225.00',
      deduction: { id: 'd1', balanceBefore: '325.00', balanceAfter: '225.00' },
    });
    expect(r.alerts).toEqual([]);
    expect(r.totals.net).toBe((Number(base.totals.net) - 100).toFixed(2));
  });

  it('takes only what is left of the saldo on the last cuota', () => {
    const r = payslip('1850.00', {
      recurringDeductions: [loan('d1', '100.00', '40.00')],
    });
    expect(amountOf(r, 'PRESTAMO')).toBe('40.00');
    expect(r.lines.find((l) => l.code === 'PRESTAMO')?.deduction).toMatchObject(
      {
        balanceAfter: '0.00',
      },
    );
    expect(r.alerts).toEqual([]);
  });

  it('caps at the available net and alerts, instead of going negative', () => {
    // Net before the loan is 377.96 (Itzel Morán, 850.00).
    const r = payslip('850.00', {
      recurringDeductions: [loan('d1', '500.00', '900.00')],
    });
    expect(amountOf(r, 'PRESTAMO')).toBe('377.96');
    expect(r.totals.net).toBe('0.00');
    expect(r.alerts.map((a) => a.code)).toEqual(['RECURRING_DEDUCTION_CAPPED']);
    expect(r.alerts[0].message).toContain('B/. 377.96 de B/. 500.00');
    expect(r.lines.find((l) => l.code === 'PRESTAMO')?.deduction).toMatchObject(
      {
        balanceBefore: '900.00',
        balanceAfter: '522.04',
      },
    );
  });

  it('applies them in order: the later ones take the cap first', () => {
    const r = payslip('850.00', {
      recurringDeductions: [
        loan('old', '300.00', '900.00'),
        loan('new', '300.00', '900.00'),
      ],
    });
    const byId = (id: string) =>
      r.lines.find((l) => l.deduction?.id === id)?.amount;
    expect(byId('old')).toBe('300.00');
    expect(byId('new')).toBe('77.96');
    expect(r.totals.net).toBe('0.00');
    expect(r.alerts).toHaveLength(1);
  });

  it('omits a deduction that finds no net left, keeping its alert', () => {
    const r = payslip('850.00', {
      recurringDeductions: [
        loan('a', '1000.00', '2000.00'),
        loan('b', '50.00', '100.00'),
      ],
    });
    expect(r.lines.filter((l) => l.code === 'PRESTAMO')).toHaveLength(1);
    expect(r.alerts.map((a) => a.code)).toEqual([
      'RECURRING_DEDUCTION_CAPPED',
      'RECURRING_DEDUCTION_CAPPED',
    ]);
  });

  it('applies them after the manual deductions, which keep their own warning', () => {
    const r = payslip('850.00', {
      otherDeductions: [
        { code: 'DESCUENTO', label: 'Faltante', amount: '500' },
      ],
      recurringDeductions: [loan('d1', '100.00', '100.00')],
    });
    expect(amountOf(r, 'DESCUENTO')).toBe('500.00');
    // Net is already negative before the loan: it takes nothing more.
    expect(r.lines.some((l) => l.code === 'PRESTAMO')).toBe(false);
    expect(r.alerts.map((a) => a.code)).toEqual([
      'RECURRING_DEDUCTION_CAPPED',
      'NET_NEGATIVE',
    ]);
  });

  describe('legal limit (% of gross)', () => {
    it('does not limit when the table says null', () => {
      const r = payslip(
        '1850.00',
        { recurringDeductions: [loan('d1', '700.00', '2000.00')] },
        withLimit(null),
      );
      expect(amountOf(r, 'PRESTAMO')).toBe('700.00');
      expect(r.tableVersions['recurringDeductionLimit']).toBe(
        'Descuentos recurrentes 2026',
      );
    });

    it('does not limit when no version of the table exists', () => {
      const r = payslip(
        '1850.00',
        { recurringDeductions: [loan('d1', '700.00', '2000.00')] },
        { ...PANAMA_TABLES, recurringDeductionLimit: [] },
      );
      expect(amountOf(r, 'PRESTAMO')).toBe('700.00');
      expect(r.tableVersions['recurringDeductionLimit']).toBeUndefined();
    });

    it('limits the total of all of them to the % of the gross', () => {
      // 20% × 925.00 = 185.00 between the two.
      const r = payslip(
        '1850.00',
        {
          recurringDeductions: [
            loan('a', '150.00', '900.00'),
            loan('b', '100.00', '900.00'),
          ],
        },
        withLimit('20'),
      );
      const byId = (id: string) =>
        r.lines.find((l) => l.deduction?.id === id)?.amount;
      expect(byId('a')).toBe('150.00');
      expect(byId('b')).toBe('35.00');
      expect(r.alerts.map((a) => a.code)).toEqual(['DEDUCTION_LIMIT_CAPPED']);
      expect(r.alerts[0].message).toContain('20% del bruto');
    });

    it('is not touched by manual deductions or the legal ones', () => {
      const r = payslip(
        '1850.00',
        {
          otherDeductions: [{ code: 'DESCUENTO', label: 'x', amount: '50' }],
          recurringDeductions: [loan('a', '180.00', '900.00')],
        },
        withLimit('20'),
      );
      expect(amountOf(r, 'PRESTAMO')).toBe('180.00');
      expect(r.alerts).toEqual([]);
    });

    it('reports the net floor when it binds before the limit', () => {
      const r = payslip(
        '850.00',
        { recurringDeductions: [loan('a', '500.00', '900.00')] },
        withLimit('90'),
      );
      expect(amountOf(r, 'PRESTAMO')).toBe('377.96');
      expect(r.alerts.map((a) => a.code)).toEqual([
        'RECURRING_DEDUCTION_CAPPED',
      ]);
    });
  });
});
