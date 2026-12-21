import { loadConfig } from './config';

const KEY = Buffer.alloc(32, 7).toString('base64');
const valid = {
  DATABASE_URL: 'postgres://u:p@localhost:5432/db',
  BETTER_AUTH_SECRET: 'x'.repeat(32),
  BETTER_AUTH_URL: 'http://localhost:4200',
  PEOPLETRAK_DATA_KEY: KEY,
};

describe('loadConfig', () => {
  it('parses a valid env with defaults', () => {
    const c = loadConfig({ ...valid });
    expect(c.PORT).toBe(3000);
    expect(c.WEB_ORIGINS).toBe('http://localhost:4200');
    expect(c.AUTH_RATE_LIMIT).toBe(true);
    expect(c.RESEND_API_KEY).toBeUndefined();
  });

  it('coerces PORT and honors AUTH_RATE_LIMIT=false', () => {
    const c = loadConfig({ ...valid, PORT: '4000', AUTH_RATE_LIMIT: 'false' });
    expect(c.PORT).toBe(4000);
    expect(c.AUTH_RATE_LIMIT).toBe(false);
  });

  it('fails naming DATABASE_URL when missing', () => {
    const { DATABASE_URL: _omit, ...env } = valid;
    expect(() => loadConfig(env)).toThrow(/DATABASE_URL/);
  });

  it('fails naming BETTER_AUTH_SECRET when shorter than 32', () => {
    expect(() =>
      loadConfig({ ...valid, BETTER_AUTH_SECRET: 'x'.repeat(31) }),
    ).toThrow(/BETTER_AUTH_SECRET/);
  });

  it('fails naming PEOPLETRAK_DATA_KEY when not 32 bytes base64', () => {
    expect(() =>
      loadConfig({
        ...valid,
        PEOPLETRAK_DATA_KEY: Buffer.alloc(16).toString('base64'),
      }),
    ).toThrow(/PEOPLETRAK_DATA_KEY/);
  });

  it('requires EMAIL_FROM when RESEND_API_KEY is set', () => {
    expect(() => loadConfig({ ...valid, RESEND_API_KEY: 're_123' })).toThrow(
      /EMAIL_FROM/,
    );
    expect(
      loadConfig({
        ...valid,
        RESEND_API_KEY: 're_123',
        EMAIL_FROM: 'Peopletrak <n@example.com>',
      }).EMAIL_FROM,
    ).toBe('Peopletrak <n@example.com>');
  });

  it('accepts MAILPIT_URL in development and rejects it in production', () => {
    expect(
      loadConfig({ ...valid, MAILPIT_URL: 'http://localhost:8026' })
        .MAILPIT_URL,
    ).toBe('http://localhost:8026');
    expect(() =>
      loadConfig({
        ...valid,
        MAILPIT_URL: 'http://localhost:8026',
        NODE_ENV: 'production',
      }),
    ).toThrow(/MAILPIT_URL/);
  });

  it('reads the S3 storage settings, with R2 defaults (#27)', () => {
    const off = loadConfig({ ...valid });
    expect(off.S3_BUCKET).toBeUndefined();
    expect(off.S3_REGION).toBe('auto');
    expect(off.S3_FORCE_PATH_STYLE).toBe(false);
    const on = loadConfig({
      ...valid,
      S3_ENDPOINT: 'http://localhost:8334',
      S3_BUCKET: 'peopletrak-files',
      S3_ACCESS_KEY_ID: 'peopletrak',
      S3_SECRET_ACCESS_KEY: 'secret',
      S3_FORCE_PATH_STYLE: 'true',
    });
    expect(on.S3_FORCE_PATH_STYLE).toBe(true);
    expect(on.S3_BUCKET).toBe('peopletrak-files');
  });

  it('requires the endpoint and keys when S3_BUCKET is set', () => {
    expect(() =>
      loadConfig({ ...valid, S3_BUCKET: 'peopletrak-files' }),
    ).toThrow(/S3_BUCKET: needs S3_ENDPOINT/);
  });
});
