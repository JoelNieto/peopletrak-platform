import { shortDate } from './dates';

describe('shortDate', () => {
  it('writes dates as «12 mar 2021»', () => {
    expect(shortDate('2021-03-12')).toBe('12 mar 2021');
    expect(shortDate('2026-12-01')).toBe('1 dic 2026');
  });
});
