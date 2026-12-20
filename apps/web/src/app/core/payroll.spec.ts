import {
  nextPeriod,
  periodContaining,
  periodName,
  periodRange,
  previousPeriod,
} from './payroll';

describe('payroll periods', () => {
  it('names quincenas and months as the screens show them', () => {
    expect(periodName('quincenal', '2026-12-01')).toBe(
      '1ª quincena de diciembre 2026',
    );
    expect(periodName('quincenal', '2026-12-16')).toBe(
      '2ª quincena de diciembre 2026',
    );
    expect(periodName('mensual', '2026-02-01')).toBe('Febrero 2026');
    expect(periodRange('2026-02-16', '2026-02-28')).toBe('16–28 feb 2026');
  });

  it('finds the period of a day, as the API defines it', () => {
    expect(periodContaining('quincenal', '2026-12-15')).toEqual({
      start: '2026-12-01',
      end: '2026-12-15',
    });
    expect(periodContaining('quincenal', '2028-02-16')).toEqual({
      start: '2028-02-16',
      end: '2028-02-29',
    });
    expect(periodContaining('mensual', '2026-04-30')).toEqual({
      start: '2026-04-01',
      end: '2026-04-30',
    });
  });

  it('steps forward and back across months and years', () => {
    const q2 = { start: '2026-12-16', end: '2026-12-31' };
    expect(nextPeriod('quincenal', q2)).toEqual({
      start: '2027-01-01',
      end: '2027-01-15',
    });
    expect(
      previousPeriod('quincenal', { start: '2027-01-01', end: '2027-01-15' }),
    ).toEqual(q2);
    expect(previousPeriod('quincenal', q2)).toEqual({
      start: '2026-12-01',
      end: '2026-12-15',
    });
    expect(
      previousPeriod('mensual', { start: '2026-03-01', end: '2026-03-31' }),
    ).toEqual({ start: '2026-02-01', end: '2026-02-28' });
  });
});
