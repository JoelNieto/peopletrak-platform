import { Dec } from './decimal';
import { fmtAmount } from './format';
import { annualIsr } from './isr';
import {
  LegalTableError,
  selectVersion,
  type TableVersion,
} from './legal-tables';
import { PANAMA_TABLES } from './panama-tables';

describe('Dec', () => {
  it('is exact where floats are not', () => {
    expect(Dec.of('0.1').add('0.2').cmp('0.3')).toBe(0);
  });

  it('rounds half away from zero', () => {
    expect(Dec.of('7.125').toFixed2()).toBe('7.13');
    expect(Dec.of('4.655').toFixed2()).toBe('4.66');
    expect(Dec.of('-7.125').toFixed2()).toBe('-7.13');
    expect(Dec.of('90.1875').toFixed2()).toBe('90.19');
    expect(Dec.of('11.5625').toFixed2()).toBe('11.56');
  });

  it('keeps repeating fractions exact until rounding', () => {
    expect(Dec.of(7400).div(12).toFixed2()).toBe('616.67');
    expect(Dec.of(1).div(3).mul(3).cmp(1)).toBe(0);
  });

  it('rejects floats and garbage', () => {
    expect(() => Dec.of(0.1)).toThrow();
    expect(() => Dec.of('1,000')).toThrow();
  });
});

describe('fmtAmount', () => {
  it('formats balboas with comma thousands', () => {
    expect(fmtAmount('45215.6')).toBe('45,215.60');
    expect(fmtAmount('-1234567.891')).toBe('-1,234,567.89');
    expect(fmtAmount('0')).toBe('0.00');
  });
});

describe('annualIsr', () => {
  const t = PANAMA_TABLES.isr[0].data;
  it.each([
    ['0', '0.00'],
    ['11000', '0.00'],
    ['11050', '7.50'],
    ['24050', '1957.50'],
    ['50000', '5850.00'],
    ['60000', '8350.00'],
  ])('%s → %s', (income, tax) => {
    expect(annualIsr(income, t).toFixed2()).toBe(tax);
  });
});

describe('selectVersion', () => {
  const v = (
    version: string,
    validFrom: string,
    validTo: string | null,
    status: 'draft' | 'active' = 'active',
  ): TableVersion<number> => ({
    version,
    validFrom,
    validTo,
    status,
    source: '',
    data: 0,
  });

  it('picks by period date, ignoring drafts', () => {
    const versions = [
      v('A', '2025-04-01', '2027-02-28'),
      v('B', '2027-03-01', null),
      v('C', '2027-03-01', null, 'draft'),
    ];
    expect(selectVersion('css', versions, '2027-02-28').version).toBe('A');
    expect(selectVersion('css', versions, '2027-03-01').version).toBe('B');
  });

  it('fails loudly on gaps and overlaps', () => {
    expect(() =>
      selectVersion('css', [v('A', '2026-01-01', null)], '2025-12-31'),
    ).toThrow(LegalTableError);
    expect(() =>
      selectVersion(
        'css',
        [v('A', '2026-01-01', null), v('B', '2026-06-01', null)],
        '2026-07-01',
      ),
    ).toThrow(/Overlapping/);
  });
});
