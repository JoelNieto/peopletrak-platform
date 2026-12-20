import {
  addDays,
  addMonths,
  addYears,
  clampDate,
  formatTyping,
  isoToDisplay,
  longDate,
  monthGrid,
  parseDate,
  rangeProblem,
  seniority,
  shortDate,
  todayInPanama,
  weekday,
} from './dates';

describe('dates', () => {
  it('formats typing: digits only, slashes on their own (FR-FEC-02)', () => {
    expect(formatTyping('15122026')).toBe('15/12/2026');
    expect(formatTyping('151')).toBe('15/1');
    expect(formatTyping('15/')).toBe('15/');
    expect(formatTyping('5/3/2026')).toBe('5/3/2026');
    expect(formatTyping('15-12-2026')).toBe('15/12/2026');
    expect(formatTyping('15.12.2026')).toBe('15/12/2026');
    expect(formatTyping('2026-12-15')).toBe('15/12/2026');
    expect(formatTyping('1a5x')).toBe('15');
    expect(formatTyping('15/12/20261')).toBe('15/12/2026');
    expect(formatTyping('/')).toBe('');
  });

  it('parses DD/MM/AAAA and AAAA-MM-DD, never guessing (RN-FEC-04)', () => {
    expect(parseDate('')).toBeNull();
    expect(parseDate('5/3/2026')).toEqual({ iso: '2026-03-05' });
    expect(parseDate('2026-12-15')).toEqual({ iso: '2026-12-15' });
    expect(parseDate('15/12')).toEqual({ problem: 'incomplete' });
    expect(parseDate('12-15-26')).toEqual({ problem: 'incomplete' });
    expect(parseDate('31/02/2026')).toEqual({ problem: 'invalid' });
    expect(parseDate('29/02/2025')).toEqual({ problem: 'invalid' });
    expect(parseDate('29/02/2024')).toEqual({ iso: '2024-02-29' });
    expect(parseDate('01/13/2026')).toEqual({ problem: 'invalid' });
  });

  it('formats for fields, read-only text and screen readers', () => {
    expect(isoToDisplay('2026-03-05')).toBe('05/03/2026');
    expect(shortDate('2026-12-19')).toBe('19 dic 2026');
    expect(longDate('2026-12-15')).toBe('martes, 15 de diciembre de 2026');
  });

  it('is today in Panama, not in UTC (RN-FEC-02)', () => {
    // 11 p. m. in Panama on 19 dic is already 20 dic in UTC.
    expect(todayInPanama(new Date('2026-12-20T04:00:00Z'))).toBe('2026-12-19');
  });

  it('does calendar arithmetic without leaving the day', () => {
    expect(weekday('2026-12-01')).toBe(1); // martes
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2026-01-15', -1)).toBe('2025-12-15');
    expect(addYears('2024-02-29', 1)).toBe('2025-02-28');
    expect(clampDate('2026-12-19', '2027-01-01')).toBe('2027-01-01');
    expect(clampDate('2026-12-19', null, '2026-01-01')).toBe('2026-01-01');
    expect(clampDate('2026-12-19')).toBe('2026-12-19');
  });

  it('lays out a month Monday first with neighbouring days', () => {
    const weeks = monthGrid(2026, 12);
    expect(weeks).toHaveLength(5);
    expect(weeks[0][0]).toEqual({ iso: '2026-11-30', day: 30, inMonth: false });
    expect(weeks[0][1].iso).toBe('2026-12-01');
    expect(weeks[4][6]).toEqual({ iso: '2027-01-03', day: 3, inMonth: false });
  });

  it('names the range limit (FR-FEC-04)', () => {
    expect(rangeProblem('1949-12-31', '1950-01-01')).toBe(
      'La fecha debe ser desde el 1 ene 1950.',
    );
    expect(rangeProblem('2027-01-01', null, '2026-12-19')).toBe(
      'La fecha debe ser hasta el 19 dic 2026.',
    );
    expect(rangeProblem('2026-06-01', '1950-01-01', '2026-12-19')).toBeNull();
  });

  it('says how long someone has worked', () => {
    expect(seniority('2021-03-12', '2026-12-19')).toBe('5 años, 9 meses');
    expect(seniority('2025-12-01', '2026-12-01')).toBe('1 año');
    expect(seniority('2026-09-20', '2026-12-19')).toBe('2 meses');
    expect(seniority('2026-11-19', '2026-12-19')).toBe('1 mes');
    expect(seniority('2026-12-01', '2026-12-19')).toBe('menos de un mes');
  });
});
