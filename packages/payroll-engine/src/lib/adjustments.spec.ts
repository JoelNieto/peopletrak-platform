import { decimoComputable } from './decimo';
import { PANAMA_TABLES } from './panama-tables';
import { calculateRegularPayslip, type RegularPayslipInput } from './payslip';
import type { VacationReturn } from './vacations';

/** Adjustments of approved payrolls, settled in a later payslip (FR-CIC-11). */
const pay = (over: Partial<RegularPayslipInput> = {}) =>
  calculateRegularPayslip(
    {
      employeeId: 'e1',
      monthlySalary: '1500.00',
      frequency: 'quincenal',
      period: {
        start: '2027-01-01',
        end: '2027-01-15',
        payDate: '2027-01-15',
      },
      employerRiskRate: '0.98',
      ...over,
    },
    PANAMA_TABLES,
  );
const line = (r: ReturnType<typeof pay>, code: string) =>
  r.lines.find((l) => l.code === code);
const salary = (amount: string) => ({
  label: 'Ajuste',
  amount,
  formula: 'Corrige una planilla',
  adjusts: { runId: 'r1' },
});

describe('salary adjustments', () => {
  it('taxes what was missing as the salary it corrects', () => {
    const r = pay({ salaryAdjustments: [salary('150.00')] });
    expect(line(r, 'AJUSTE_SALARIO')).toMatchObject({
      kind: 'earning',
      amount: '150.00',
      adjusts: { runId: 'r1' },
    });
    expect(r.totals.gross).toBe('900.00');
    // Exactly what a quincena of 900 pays in CSS, SE and employer's share.
    expect(line(r, 'CSS')?.amount).toBe('87.75');
    expect(line(r, 'SE')?.amount).toBe('11.25');
    expect(line(r, 'CSS_PATRONAL')?.base).toBe('900.00');
    expect(decimoComputable(r)).toBe('900.00');
  });

  it('takes an excess back with its deductions, so both runs add up', () => {
    const plain = pay();
    const over = pay({ salaryAdjustments: [salary('150.00')] });
    const under = pay({ salaryAdjustments: [salary('-150.00')] });
    expect(under.totals.gross).toBe('600.00');
    expect(line(under, 'CSS')?.amount).toBe('58.50');
    // Paid 150 in excess, then taken back: the same net as two right payslips.
    expect(Number(over.totals.net) + Number(under.totals.net)).toBeCloseTo(
      2 * Number(plain.totals.net),
      1,
    );
  });

  it('never makes a tax negative when the excess is larger than the pay', () => {
    const r = pay({ salaryAdjustments: [salary('-900.00')] });
    for (const code of ['CSS', 'SE', 'ISR', 'CSS_PATRONAL'])
      expect(line(r, code)?.amount).toBe('0.00');
    expect(r.totals.net).toBe('-150.00');
    expect(r.alerts.map((a) => a.code)).toContain('NET_NEGATIVE');
  });
});

describe('deduction adjustments', () => {
  it('gives a deduction back in the net, without touching the taxes', () => {
    const plain = pay();
    const r = pay({
      otherDeductions: [
        {
          code: 'AJUSTE_DESCUENTO',
          label: 'Devolución de descuento: Uniforme',
          amount: '-25.00',
          adjusts: { runId: 'r1' },
        },
      ],
    });
    expect(r.totals.gross).toBe(plain.totals.gross);
    expect(line(r, 'CSS')?.amount).toBe(line(plain, 'CSS')?.amount);
    expect(Number(r.totals.net)).toBeCloseTo(Number(plain.totals.net) + 25, 2);
    expect(line(r, 'AJUSTE_DESCUENTO')?.adjusts).toEqual({ runId: 'r1' });
  });
});

describe('paid vacations not taken', () => {
  const back = (over: Partial<VacationReturn> = {}): VacationReturn => ({
    absenceId: 'v1',
    days: 5,
    base: '1500.00',
    paidIn: { start: '2026-12-01', end: '2026-12-15' },
    tableVersion: 'Vacaciones 2026',
    ...over,
  });

  it('takes the days back at the price they were paid', () => {
    const r = pay({ vacationReturns: [back()] });
    expect(line(r, 'VACACIONES_NO_TOMADAS')).toMatchObject({
      kind: 'earning',
      amount: '-250.00',
      formula:
        '− 1,500.00 ÷ 30 × 5 días no tomados · se pagaron en la planilla del 1 dic 2026 al 15 dic 2026',
      vacationReturn: { id: 'v1', days: 5 },
    });
    expect(line(r, 'CSS')?.base).toBe('500.00');
    expect(r.tableVersions['vacation']).toBe('Vacaciones 2026');
    expect(r.alerts).toEqual([]);
  });

  it('takes only the whole days that fit in the pay, and says how many are left', () => {
    const r = pay({ vacationReturns: [back({ days: 20 })] });
    expect(line(r, 'VACACIONES_NO_TOMADAS')?.vacationReturn).toEqual({
      id: 'v1',
      days: 15,
    });
    expect(r.totals.net).toBe('0.00');
    expect(
      r.alerts.find((a) => a.code === 'VACATION_RETURN_CARRIED_OVER')?.message,
    ).toContain('Quedan 5 días');

    // Nothing left to take it from: no 0.00 line.
    const none = pay({ salarySpans: [], vacationReturns: [back({ days: 1 })] });
    expect(line(none, 'VACACIONES_NO_TOMADAS')).toBeUndefined();
    expect(none.alerts.map((a) => a.message).join()).toContain('Queda 1 día');
  });
});
