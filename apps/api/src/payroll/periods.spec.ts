import {
  daysBetween,
  salarySpans,
  lastDayOfMonth,
  periodStartingOn,
} from './periods';

describe('pay periods (RN-CIC-03)', () => {
  it('knows month lengths, leap years included', () => {
    expect(lastDayOfMonth(2026, 2)).toBe(28);
    expect(lastDayOfMonth(2028, 2)).toBe(29);
    expect(lastDayOfMonth(2026, 12)).toBe(31);
    expect(lastDayOfMonth(2026, 4)).toBe(30);
  });

  it('builds quincenas that never cross months', () => {
    expect(periodStartingOn('quincenal', '2026-12-01')).toEqual({
      start: '2026-12-01',
      end: '2026-12-15',
    });
    expect(periodStartingOn('quincenal', '2026-12-16')).toEqual({
      start: '2026-12-16',
      end: '2026-12-31',
    });
    expect(periodStartingOn('quincenal', '2027-02-16')).toEqual({
      start: '2027-02-16',
      end: '2027-02-28',
    });
  });

  it('builds monthly periods from the 1st to the last day', () => {
    expect(periodStartingOn('mensual', '2026-11-01')).toEqual({
      start: '2026-11-01',
      end: '2026-11-30',
    });
    expect(periodStartingOn('mensual', '2026-11-16')).toBeNull();
  });

  it('rejects days no period starts on and malformed dates', () => {
    expect(periodStartingOn('quincenal', '2026-12-02')).toBeNull();
    expect(periodStartingOn('quincenal', '2026-13-01')).toBeNull();
    expect(periodStartingOn('quincenal', '01/12/2026')).toBeNull();
  });

  it('counts days between dates', () => {
    expect(daysBetween('2026-12-16', '2026-12-20')).toBe(4);
    expect(daysBetween('2026-12-31', '2026-12-31')).toBe(0);
  });

  it('splits the days worked by the salary in force on each (#21, #22)', () => {
    const q1 = { start: '2026-12-01', end: '2026-12-15' };
    const raise = [
      { validFrom: '2021-03-12', monthlySalary: '1000.00' },
      { validFrom: '2026-12-10', monthlySalary: '1300.00' },
    ];
    expect(salarySpans(q1, '2021-03-12', null, raise)).toEqual([
      { monthlySalary: '1000.00', from: '2026-12-01', to: '2026-12-09' },
      { monthlySalary: '1300.00', from: '2026-12-10', to: '2026-12-15' },
    ]);
    // Hired in the period, leaving in it: the exit day is worked.
    const one = [{ validFrom: '2026-12-03', monthlySalary: '900.00' }];
    expect(salarySpans(q1, '2026-12-03', '2026-12-12', one)).toEqual([
      { monthlySalary: '900.00', from: '2026-12-03', to: '2026-12-12' },
    ]);
    // A change of position with the same salary does not split the period.
    const same = [
      { validFrom: '2020-01-01', monthlySalary: '900.00' },
      { validFrom: '2026-12-05', monthlySalary: '900' },
    ];
    expect(salarySpans(q1, '2020-01-01', null, same)).toEqual([
      { monthlySalary: '900.00', from: '2026-12-01', to: '2026-12-15' },
    ]);
    // A change after the period does not count.
    const later = [
      { validFrom: '2020-01-01', monthlySalary: '900.00' },
      { validFrom: '2026-12-16', monthlySalary: '950.00' },
    ];
    expect(salarySpans(q1, '2020-01-01', null, later)).toEqual([
      { monthlySalary: '900.00', from: '2026-12-01', to: '2026-12-15' },
    ]);
  });
});
