import {
  assertLocal,
  BACKUP_CODES,
  base32,
  otpauthUri,
  totp,
  TOTP_SECRET,
} from './seed-helpers';

describe('totp (RFC 6238, SHA-1)', () => {
  const secret = '12345678901234567890';

  it.each([
    [59, '287082'], // 94287082
    [1111111109, '081804'], // 07081804
    [1234567890, '005924'], // 89005924
  ])('at T=%i s gives %s', (seconds, code) => {
    expect(totp(secret, seconds * 1000)).toBe(code);
  });

  it('is stable within a 30 s window and changes in the next', () => {
    expect(totp(secret, 30_000)).toBe(totp(secret, 59_999));
    expect(totp(secret, 59_999)).not.toBe(totp(secret, 60_000));
  });
});

describe('base32 (RFC 4648, no padding)', () => {
  it.each([
    ['', ''],
    ['f', 'MY'],
    ['fo', 'MZXQ'],
    ['foo', 'MZXW6'],
    ['foob', 'MZXW6YQ'],
    ['fooba', 'MZXW6YTB'],
    ['foobar', 'MZXW6YTBOI'],
  ])('encodes %j as %s', (input, out) => {
    expect(base32(input)).toBe(out);
  });
});

describe('dev seed constants', () => {
  it('has 10 unique backup codes devbk-00001..devbk-00010', () => {
    expect(BACKUP_CODES).toHaveLength(10);
    expect(new Set(BACKUP_CODES).size).toBe(10);
    expect(BACKUP_CODES[0]).toBe('devbk-00001');
    expect(BACKUP_CODES[9]).toBe('devbk-00010');
  });

  it('builds the otpauth link from the fixed secret', () => {
    expect(otpauthUri('admin@peopletrak.local')).toBe(
      `otpauth://totp/Peopletrak%3Aadmin%40peopletrak.local?secret=${base32(TOTP_SECRET)}&issuer=Peopletrak&digits=6&period=30`,
    );
  });
});

describe('assertLocal', () => {
  const saved = process.env['SEED_ALLOW_REMOTE'];
  beforeEach(() => delete process.env['SEED_ALLOW_REMOTE']);
  afterEach(() => {
    if (saved === undefined) delete process.env['SEED_ALLOW_REMOTE'];
    else process.env['SEED_ALLOW_REMOTE'] = saved;
  });

  it.each([
    'postgres://u:p@localhost:5432/db',
    'postgres://u:p@127.0.0.1:5432/db',
    'postgres://u:p@[::1]:5432/db',
  ])('accepts %s', (url) => {
    expect(() => assertLocal(url)).not.toThrow();
  });

  it('rejects a remote host', () => {
    expect(() => assertLocal('postgres://u:p@db.example.com:5432/db')).toThrow(
      /non-local database host "db.example.com"/,
    );
  });

  it('accepts a remote host with SEED_ALLOW_REMOTE=1', () => {
    process.env['SEED_ALLOW_REMOTE'] = '1';
    expect(() =>
      assertLocal('postgres://u:p@db.example.com:5432/db'),
    ).not.toThrow();
  });
});
