import {
  daysBetween,
  daysOutsideEmployment,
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

  it('counts days before hire and after exit, capped at the paid days', () => {
    const q2 = { start: '2026-12-16', end: '2026-12-31' };
    expect(daysOutsideEmployment('quincenal', q2, '2020-01-01', null)).toBe(0);
    expect(daysOutsideEmployment('quincenal', q2, '2026-12-20', null)).toBe(4);
    expect(
      daysOutsideEmployment('quincenal', q2, '2020-01-01', '2026-12-25'),
    ).toBe(6);
    expect(daysOutsideEmployment('quincenal', q2, '2026-12-31', null)).toBe(15);
    const nov = { start: '2026-11-01', end: '2026-11-30' };
    expect(daysOutsideEmployment('mensual', nov, '2026-11-11', null)).toBe(10);
  });
});
