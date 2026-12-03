/** Pure helpers of the dev seed (`seed.ts`), kept apart so they can be tested. */
import { createHmac } from 'node:crypto';

/** Dev-only TOTP secret (Better Auth uses the raw string as the HMAC key). */
export const TOTP_SECRET = 'peopletrak-dev-totp-secret-00001';
export const BACKUP_CODES = Array.from(
  { length: 10 },
  (_, i) => `devbk-${String(i + 1).padStart(5, '0')}`,
);
export const ISSUER = 'Peopletrak';

// RFC 4648 base32 (no padding) and RFC 6238 TOTP (SHA-1, 6 digits, 30 s), as Better Auth does.
export function base32(input: string): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const byte of Buffer.from(input))
    bits += byte.toString(2).padStart(8, '0');
  let out = '';
  for (let i = 0; i < bits.length; i += 5) {
    out += alphabet[parseInt(bits.slice(i, i + 5).padEnd(5, '0'), 2)];
  }
  return out;
}

export function totp(secret: string, now = Date.now()): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(now / 1000 / 30)));
  const hmac = createHmac('sha1', secret).update(counter).digest();
  const offset = hmac[hmac.length - 1] & 0xf;
  const code = (hmac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return String(code).padStart(6, '0');
}

export function otpauthUri(email: string): string {
  const label = encodeURIComponent(`${ISSUER}:${email}`);
  return `otpauth://totp/${label}?secret=${base32(TOTP_SECRET)}&issuer=${ISSUER}&digits=6&period=30`;
}

export function assertLocal(databaseUrl: string) {
  const host = new URL(databaseUrl).hostname;
  const local = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(host);
  if (!local && process.env['SEED_ALLOW_REMOTE'] !== '1') {
    throw new Error(
      `Refusing to seed non-local database host "${host}". Set SEED_ALLOW_REMOTE=1 to override.`,
    );
  }
}
