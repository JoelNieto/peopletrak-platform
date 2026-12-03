import { fmtBalboas, fmtDate, fmtInt } from './format';

describe('fmtBalboas', () => {
  it.each([
    ['1850', 'B/. 1,850.00'],
    [1234.56, 'B/. 1,234.56'],
    ['0', 'B/. 0.00'],
    [0, 'B/. 0.00'],
    ['950.5', 'B/. 950.50'],
    ['1234567.89', 'B/. 1,234,567.89'],
    ['0.005', 'B/. 0.01'],
    ['10.994', 'B/. 10.99'],
  ])('formats %s as %s', (input, expected) => {
    expect(fmtBalboas(input)).toBe(expected);
  });

  it('keeps the sign for negative amounts', () => {
    expect(fmtBalboas('-1234.5')).toBe('B/. -1,234.50');
  });
});

describe('fmtDate', () => {
  it('formats an ISO date as «12 mar 2021»', () => {
    expect(fmtDate('2021-03-12').replace('.', '')).toBe('12 mar 2021');
  });

  it('does not shift the day with the local time zone', () => {
    expect(fmtDate('2021-01-01')).toContain('1');
    expect(fmtDate('2021-12-31')).toContain('31');
    expect(fmtDate('2021-12-31')).toContain('2021');
  });

  it('uses Spanish month names', () => {
    expect(fmtDate('2022-08-05')).toMatch(/^5 ago\.? 2022$/);
    expect(fmtDate('2022-01-20')).toMatch(/^20 ene\.? 2022$/);
  });
});

describe('fmtInt', () => {
  it('groups thousands', () => {
    expect(fmtInt(1234567)).toBe('1,234,567');
    expect(fmtInt(0)).toBe('0');
  });
});
