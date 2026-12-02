import { findBank, isBankCode } from './banks';

describe('findBank', () => {
  it.each([
    ['Banco General', 'BANCO_GENERAL'],
    ['banco general', 'BANCO_GENERAL'],
    ['BANCO_GENERAL', 'BANCO_GENERAL'],
    ['Banco Nacional de Panama', 'BANCO_NACIONAL'],
    ['bac credomatic', 'BAC'],
  ])('%s → %s', (input, code) => {
    expect(findBank(input)?.code).toBe(code);
  });

  it('returns undefined for unknown banks', () => {
    expect(findBank('Banco Inventado')).toBeUndefined();
    expect(findBank('')).toBeUndefined();
    expect(isBankCode('BAC')).toBe(true);
    expect(isBankCode('XYZ')).toBe(false);
  });
});
