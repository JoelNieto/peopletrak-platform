import { PANAMA_TABLES } from './panama-tables';
import {
  calculateRegularPayslip,
  type UnpaidAbsenceDay,
  type UnpaidAbsences,
} from './payslip';

const NOV = { start: '2026-11-01', end: '2026-11-15', payDate: '2026-11-15' };
const DEC2 = { start: '2026-12-16', end: '2026-12-31', payDate: '2026-12-31' };

const days = (
  from: number,
  to: number,
  over: Partial<UnpaidAbsenceDay> = {},
  month = '2026-11',
): UnpaidAbsenceDay[] =>
  Array.from({ length: to - from + 1 }, (_, i) => ({
    absenceId: 'a1',
    label: 'Licencia sin sueldo',
    day: `${month}-${String(from + i).padStart(2, '0')}`,
    monthlySalary: '1000.00',
    tableVersion: 'Ausencias 2026',
    ...over,
  }));

const pay = (absences: Partial<UnpaidAbsences>, period = NOV) =>
  calculateRegularPayslip(
    {
      employeeId: 'e1',
      monthlySalary: '1000.00',
      frequency: 'quincenal',
      period,
      employerRiskRate: '0.98',
      absences: { days: [], late: [], wholePeriod: false, ...absences },
    },
    PANAMA_TABLES,
  );

describe('ausencias (FR-AUS-03/04)', () => {
  it('discounts each unpaid day at monthly ÷ 30, and says which days', () => {
    const r = pay({ days: days(3, 5) });
    expect(r.lines[0]).toMatchObject({
      code: 'SALARIO',
      amount: '400.00', // 500 − 33.333… × 3
      formula:
        '1,000.00 ÷ 2 − 1,000.00 ÷ 30 × 3 días (Licencia sin sueldo, 3 nov 2026 al 5 nov 2026)',
      tableVersion: 'Ausencias 2026',
      absences: [
        { id: 'a1', days: ['2026-11-03', '2026-11-04', '2026-11-05'] },
      ],
    });
    expect(r.tableVersions['absenceTypes']).toBe('Ausencias 2026');
    // The CSS is charged on what is paid.
    expect(r.lines.find((l) => l.code === 'CSS')?.base).toBe('400.00');
  });

  it('leaves a payslip without absences as it was', () => {
    const r = pay({});
    expect(r.lines[0].amount).toBe('500.00');
    expect(r.lines[0]).not.toHaveProperty('absences');
    expect(r.tableVersions).not.toHaveProperty('absenceTypes');
  });

  it('prices each day with the salary in force that day', () => {
    const r = pay({
      days: [...days(3, 3, { monthlySalary: '900.00' }), ...days(4, 4)],
    });
    expect(r.lines[0].amount).toBe('436.67'); // 500 − 30 − 33.333…
    expect(r.lines[0].formula).toContain('900.00 ÷ 30 × 1 día (');
  });

  it('pays nothing when the whole period is absent, however short it is', () => {
    const feb = {
      start: '2027-02-16',
      end: '2027-02-28',
      payDate: '2027-02-28',
    };
    // 13 days × 33.33 is less than the 500.00 of the quincena.
    const r = pay(
      { days: days(16, 28, {}, '2027-02'), wholePeriod: true },
      feb,
    );
    expect(r.lines[0].amount).toBe('0.00');
    expect(r.lines[0].formula).toContain('− período completo (');
    expect(r.alerts.map((a) => a.code)).toContain('ZERO_GROSS');
  });

  it('discounts the late days that fit and carries the rest over', () => {
    // 10 own days leave 166.67: 5 late days fit exactly, 2 stay pending.
    const r = pay(
      {
        days: days(16, 25, {}, '2026-12'),
        late: days(1, 7, { absenceId: 'a2' }),
      },
      DEC2,
    );
    expect(r.lines[0].amount).toBe('0.00');
    expect(r.lines[0].absences?.[1]).toEqual({
      id: 'a2',
      days: [
        '2026-11-01',
        '2026-11-02',
        '2026-11-03',
        '2026-11-04',
        '2026-11-05',
      ],
    });
    expect(
      r.alerts.find((a) => a.code === 'ABSENCE_CARRIED_OVER')?.message,
    ).toContain('Quedan 2 días');
  });

  it('carries every late day over when there is no salary left', () => {
    const r = pay({
      days: days(1, 15),
      wholePeriod: true,
      late: days(31, 31, { absenceId: 'a2' }, '2026-10'),
    });
    expect(r.lines[0].absences?.map((a) => a.id)).toEqual(['a1']);
    expect(
      r.alerts.find((a) => a.code === 'ABSENCE_CARRIED_OVER')?.message,
    ).toContain('Queda 1 día');
  });
});
