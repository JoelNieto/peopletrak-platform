import {
  nextPeriod,
  periodContaining,
  periodName,
  decimoPartidas,
  periodRange,
  previousPeriod,
  runName,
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
    expect(periodRange('2026-08-16', '2026-12-15')).toBe(
      '16 ago – 15 dic 2026',
    );
    expect(periodRange('2026-12-16', '2027-04-15')).toBe(
      '16 dic 2026 – 15 abr 2027',
    );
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

  it('lists the décimo partidas of a year and names décimo runs (FR-DTM-01)', () => {
    expect(decimoPartidas(2027)).toEqual([
      {
        year: 2027,
        partida: 1,
        start: '2026-12-16',
        end: '2027-04-15',
        payDate: '2027-04-15',
      },
      {
        year: 2027,
        partida: 2,
        start: '2027-04-16',
        end: '2027-08-15',
        payDate: '2027-08-15',
      },
      {
        year: 2027,
        partida: 3,
        start: '2027-08-16',
        end: '2027-12-15',
        payDate: '2027-12-15',
      },
    ]);
    const run = { frequency: 'quincenal' as const, periodStart: '2026-12-16' };
    expect(runName({ ...run, kind: 'decimo', periodEnd: '2027-04-15' })).toBe(
      'Décimo tercer mes · 1ª partida 2027',
    );
    expect(runName({ ...run, kind: 'regular', periodEnd: '2026-12-31' })).toBe(
      '2ª quincena de diciembre 2026',
    );
  });
});
