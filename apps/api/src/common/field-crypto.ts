import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  hkdfSync,
  randomBytes,
} from 'node:crypto';

/**
 * Field-level encryption for cédulas and bank accounts (AES-256-GCM), plus a
 * keyed hash for uniqueness checks without decrypting. Encryption and HMAC
 * use separate keys derived from PEOPLETRAK_DATA_KEY.
 *
 * Ciphertext format: `v1.<iv>.<tag>.<data>` (base64url parts).
 */
export class FieldCrypto {
  private readonly encKey: Buffer;
  private readonly macKey: Buffer;

  constructor(base64Key: string) {
    const master = Buffer.from(base64Key, 'base64');
    if (master.length !== 32)
      throw new Error('FieldCrypto: key must be 32 bytes');
    this.encKey = Buffer.from(
      hkdfSync(
        'sha256',
        master,
        Buffer.alloc(0),
        'peopletrak/field-enc/v1',
        32,
      ),
    );
    this.macKey = Buffer.from(
      hkdfSync(
        'sha256',
        master,
        Buffer.alloc(0),
        'peopletrak/field-mac/v1',
        32,
      ),
    );
  }

  encrypt(plain: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.encKey, iv);
    const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    return ['v1', iv, cipher.getAuthTag(), data]
      .map((p) => (typeof p === 'string' ? p : p.toString('base64url')))
      .join('.');
  }

  decrypt(token: string): string {
    const [v, iv, tag, data] = token.split('.');
    if (v !== 'v1' || !iv || !tag || data === undefined)
      throw new Error('FieldCrypto: unknown format');
    const decipher = createDecipheriv(
      'aes-256-gcm',
      this.encKey,
      Buffer.from(iv, 'base64url'),
    );
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([
      decipher.update(Buffer.from(data, 'base64url')),
      decipher.final(),
    ]).toString('utf8');
  }

  /** Deterministic keyed hash of an already-normalised value. */
  hash(normalised: string): string {
    return createHmac('sha256', this.macKey)
      .update(normalised)
      .digest('base64url');
  }
}

export const FIELD_CRYPTO = Symbol('FIELD_CRYPTO');

/** "8-812-1450" → "•••1450"; shows only the last 4 characters. */
export function mask(last4: string | null | undefined): string | null {
  return last4 ? `•••${last4}` : null;
}
