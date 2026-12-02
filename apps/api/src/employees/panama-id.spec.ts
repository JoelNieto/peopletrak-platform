import {
  normalizeBankAccount,
  normalizeCedula,
  normalizePassport,
} from './panama-id';

describe('normalizeCedula', () => {
  it.each([
    ['8-812-1450', '8-812-1450'],
    [' 8-0812-01450 ', '8-812-1450'],
    ['08-812-1450', '8-812-1450'],
    ['2-718-904', '2-718-904'],
    ['1av-12-345', '1AV-12-345'],
    ['4PI-1-22', '4PI-1-22'],
    ['PE-12-345', 'PE-12-345'],
    ['e-8-123456', 'E-8-123456'],
    ['N-19-1234', 'N-19-1234'],
    ['13-1-1', '13-1-1'],
  ])('%s → %s', (input, out) => {
    expect(normalizeCedula(input)).toBe(out);
  });

  it.each([
    '8-1234',
    '14-1-1',
    '0-1-1',
    'X-1-1',
    '8-12345-1',
    '8-1-1234567',
    '',
  ])('rejects %s', (input) => {
    expect(normalizeCedula(input)).toBeNull();
  });
});

describe('other documents', () => {
  it('normalises passports and accounts', () => {
    expect(normalizePassport('ab 12345')).toBe('AB12345');
    expect(normalizePassport('A1')).toBeNull();
    expect(normalizeBankAccount('04-01-99-123456-7')).toBe(
      '040199123456' + '7',
    );
    expect(normalizeBankAccount('12a45')).toBeNull();
  });
});
