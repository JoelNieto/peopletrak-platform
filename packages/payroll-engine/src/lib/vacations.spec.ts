import { PANAMA_TABLES } from './panama-tables';
import { calculateRegularPayslip } from './payslip';
import {
  addMonths,
  nextVacationPeriod,
  vacationAccrued,
  type VacationPayment,
} from './vacations';
import { decimoComputable } from './decimo';

const TABLE = PANAMA_TABLES.vacation[0].data;
const JAN1 = { start: '2027-01-01', end: '2027-01-15', payDate: '2027-01-15' };

const vacation = (over: Partial<VacationPayment> = {}): VacationPayment => ({
  absenceId: 'v1',
  from: '2027-01-16',
  to: '2027-01-30',
  days: 15,
  monthlySalary: '1000.00',
  average: null,
  tableVersion: 'Vacaciones 2026',
  ...over,
});
const pay = (vacations: VacationPayment[], absences?: object) =>
  calculateRegularPayslip(
    {
      employeeId: 'e1',
      monthlySalary: '1000.00',
      frequency: 'quincenal',
      period: JAN1,
      employerRiskRate: '0.98',
      vacations,
      ...absences,
    },
    PANAMA_TABLES,
  );
const line = (r: ReturnType<typeof pay>, code: string) =>
  r.lines.find((l) => l.code === code);

describe('vacationAccrued (FR-VAC-01)', () => {
  it('gives one day per 11 worked: 30 days per 11 months', () => {
    expect(vacationAccrued('2026-01-01', '2026-11-30', TABLE)).toBe(30);
    expect(vacationAccrued('2026-01-15', '2026-12-14', TABLE)).toBe(30);
    expect(vacationAccrued('2026-01-01', '2026-01-11', TABLE)).toBe(1);
    expect(vacationAccrued('2024-01-01', '2027-08-31', TABLE)).toBe(120);
  });

  it('starts on the hire date', () => {
    expect(vacationAccrued('2026-06-01', '2026-05-31', TABLE)).toBe(0);
    expect(vacationAccrued('2026-06-01', '2026-06-01', TABLE)).toBe(0.09);
  });

  it('never goes down from one day to the next', () => {
    let last = 0;
    for (let i = 0; i < 800; i++) {
      const day = new Date(Date.UTC(2027, 0, 31 + i))
        .toISOString()
        .slice(0, 10);
      const now = vacationAccrued('2027-01-31', day, TABLE);
      expect(now).toBeGreaterThanOrEqual(last);
      last = now;
    }
  });

  it('knows when the next full period is completed (FR-VAC-02)', () => {
    expect(nextVacationPeriod('2026-03-12', '2026-12-24', TABLE)).toBe(
      '2027-02-12',
    );
    expect(nextVacationPeriod('2026-03-12', '2027-02-12', TABLE)).toBe(
      '2028-01-12',
    );
    expect(addMonths('2027-01-31', -11)).toBe('2026-02-28');
  });
});

describe('vacation pay (FR-VAC-04)', () => {
  it('pays the last salary ÷ 30 per day, on its own line', () => {
    const r = pay([vacation()]);
    expect(line(r, 'SALARIO')?.amount).toBe('500.00');
    expect(line(r, 'VACACIONES')).toMatchObject({
      kind: 'earning',
      amount: '500.00',
      base: '1000.00',
      formula:
        '1,000.00 ÷ 30 × 15 días (16 ene 2027 al 30 ene 2027) · último salario',
      tableVersion: 'Vacaciones 2026',
      vacation: { id: 'v1', days: 15 },
    });
    expect(r.tableVersions['vacation']).toBe('Vacaciones 2026');
    // CSS, SE, ISR and décimo treat it as the salary it replaces.
    expect(line(r, 'CSS')?.base).toBe('1000.00');
    expect(line(r, 'SE')?.base).toBe('1000.00');
    expect(Number(line(r, 'ISR')?.amount)).toBeCloseTo(
      2 * Number(line(pay([]), 'ISR')?.amount),
      1,
    );
    expect(decimoComputable(r)).toBe('1000.00');
  });

  it('uses the average when it is higher, never less than the last salary', () => {
    const better = pay([
      vacation({ average: { earnings: '13200.00', months: 11 } }),
    ]);
    expect(line(better, 'VACACIONES')).toMatchObject({
      amount: '600.00',
      base: '1200.00',
    });
    expect(line(better, 'VACACIONES')?.formula).toContain(
      'promedio de los últimos 11 meses',
    );
    const worse = pay([
      vacation({ average: { earnings: '5000.00', months: 5.5 } }),
    ]);
    expect(line(worse, 'VACACIONES')?.amount).toBe('500.00');
  });

  it('takes the vacation days off the salary, recorded with their own table', () => {
    const days = Array.from({ length: 15 }, (_, i) => ({
      absenceId: 'v1',
      label: 'Vacaciones',
      day: `2027-01-${String(i + 1).padStart(2, '0')}`,
      monthlySalary: '1000.00',
      tableVersion: 'Vacaciones 2026',
      vacation: true,
    }));
    const r = pay([], { absences: { days, late: [], wholePeriod: false } });
    expect(line(r, 'SALARIO')).toMatchObject({
      amount: '0.00',
      tableVersion: 'Vacaciones 2026',
    });
    expect(r.tableVersions).toMatchObject({ vacation: 'Vacaciones 2026' });
    expect(r.tableVersions).not.toHaveProperty('absenceTypes');
  });
});
