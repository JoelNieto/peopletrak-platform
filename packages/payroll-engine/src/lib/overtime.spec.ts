import { hourlyRate, overtimeEarning } from './overtime';
import { fmtAmount } from './format';
import { LegalTableError, type LegalTables } from './legal-tables';
import { PANAMA_TABLES } from './panama-tables';

const base = {
  monthlySalary: '1300.00',
  weeklyHours: 48,
  date: '2026-06-15',
};

describe('hourlyRate', () => {
  it('is monthly × 12 ÷ 52 ÷ weekly hours', () => {
    // 1300 × 12 = 15600; ÷ 52 = 300; ÷ 48 = 6.25
    expect(hourlyRate('1300.00', 48).toFixed2()).toBe('6.25');
    // 1300 × 12 ÷ 52 = 300; ÷ 40 = 7.50
    expect(hourlyRate('1300.00', 40).toFixed2()).toBe('7.50');
  });

  it('stays exact until rounding', () => {
    // 1000 × 12 ÷ 52 ÷ 48 = 12000 / 2496 = 4.80769230…
    expect(hourlyRate('1000.00', 48).toFixed2()).toBe('4.81');
    // 3 h at the exact rate: 3 × 12000 / 2496 = 14.423076… → 14.42
    expect(hourlyRate('1000.00', 48).mul(3).toFixed2()).toBe('14.42');
  });
});

describe('overtimeEarning', () => {
  it('diurna pays +25%', () => {
    // 6.25 × 1.25 = 7.8125 × 8 h = 62.50
    const r = overtimeEarning(
      { ...base, hours: '8', kind: 'diurna' },
      PANAMA_TABLES,
    );
    expect(r.amount).toBe('62.50');
    expect(r.code).toBe('HE_DIURNA');
    expect(r.label).toBe('Horas extra diurnas');
    expect(r.tableVersion).toBe('Horas extra 2026');
  });

  it('nocturna pays +50%', () => {
    // 6.25 × 1.50 = 9.375 × 8 h = 75.00
    const r = overtimeEarning(
      { ...base, hours: '8', kind: 'nocturna' },
      PANAMA_TABLES,
    );
    expect(r.amount).toBe('75.00');
    expect(r.code).toBe('HE_NOCTURNA');
  });

  it('mixta prolongada a nocturna pays +75%', () => {
    // 6.25 × 1.75 = 10.9375 × 8 h = 87.50
    const r = overtimeEarning(
      { ...base, hours: '8', kind: 'mixta_nocturna' },
      PANAMA_TABLES,
    );
    expect(r.amount).toBe('87.50');
    expect(r.code).toBe('HE_MIXTA_NOCTURNA');
    expect(r.label).toBe('Horas extra mixtas nocturnas');
  });

  it('accepts fractional hours and rounds only at the end', () => {
    // diurna 2.5 h: 7.8125 × 2.5 = 19.53125 → 19.53
    expect(
      overtimeEarning({ ...base, hours: '2.5', kind: 'diurna' }, PANAMA_TABLES)
        .amount,
    ).toBe('19.53');
    // nocturna 3 h: 9.375 × 3 = 28.125 → half away from zero → 28.13
    expect(
      overtimeEarning({ ...base, hours: '3', kind: 'nocturna' }, PANAMA_TABLES)
        .amount,
    ).toBe('28.13');
    // salary 1000, diurna 1 h: 12000/2496 × 1.25 = 6.0096153… → 6.01
    expect(
      overtimeEarning(
        { ...base, monthlySalary: '1000.00', hours: '1', kind: 'diurna' },
        PANAMA_TABLES,
      ).amount,
    ).toBe('6.01');
  });

  it('pays zero for zero hours', () => {
    expect(
      overtimeEarning({ ...base, hours: '0', kind: 'diurna' }, PANAMA_TABLES)
        .amount,
    ).toBe('0.00');
  });

  it('uses weekly hours: a 40 h jornada has a higher rate', () => {
    // 7.50 × 1.25 = 9.375 × 2 h = 18.75
    expect(
      overtimeEarning(
        { ...base, weeklyHours: 40, hours: '2', kind: 'diurna' },
        PANAMA_TABLES,
      ).amount,
    ).toBe('18.75');
  });

  it('documents the formula with the rate and surcharge used', () => {
    const r = overtimeEarning(
      { ...base, hours: '8', kind: 'nocturna' },
      PANAMA_TABLES,
    );
    expect(r.formula).toBe(`8 h × ${fmtAmount('6.25')} × (1 + 50%)`);
  });

  it('rejects an unknown kind', () => {
    expect(() =>
      overtimeEarning(
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        { ...base, hours: '1', kind: 'feriado' as any },
        PANAMA_TABLES,
      ),
    ).toThrow();
  });

  it('picks the table version valid on the date', () => {
    const tables: LegalTables = {
      ...PANAMA_TABLES,
      overtime: [
        {
          version: 'Horas extra 2025',
          validFrom: '2025-01-01',
          validTo: '2025-12-31',
          status: 'active',
          source: 'test',
          data: {
            surcharges: { diurna: '20', nocturna: '40', mixta_nocturna: '60' },
          },
        },
        ...PANAMA_TABLES.overtime,
      ],
    };
    // 2025: 6.25 × 1.20 = 7.50 × 8 h = 60.00
    const old = overtimeEarning(
      { ...base, date: '2025-12-31', hours: '8', kind: 'diurna' },
      tables,
    );
    expect(old.amount).toBe('60.00');
    expect(old.tableVersion).toBe('Horas extra 2025');
    // 2026: 62.50
    const current = overtimeEarning(
      { ...base, date: '2026-01-01', hours: '8', kind: 'diurna' },
      tables,
    );
    expect(current.amount).toBe('62.50');
    expect(current.tableVersion).toBe('Horas extra 2026');
  });

  it('fails when no active version covers the date', () => {
    expect(() =>
      overtimeEarning(
        { ...base, date: '2020-01-01', hours: '1', kind: 'diurna' },
        PANAMA_TABLES,
      ),
    ).toThrow(LegalTableError);
  });
});
