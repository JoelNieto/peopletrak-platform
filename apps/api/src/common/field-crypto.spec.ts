import { randomBytes } from 'node:crypto';
import { FieldCrypto, mask } from './field-crypto';

describe('FieldCrypto', () => {
  const crypto = new FieldCrypto(randomBytes(32).toString('base64'));

  it('round-trips and never repeats ciphertext', () => {
    const a = crypto.encrypt('8-812-1450');
    const b = crypto.encrypt('8-812-1450');
    expect(a).not.toBe(b);
    expect(a).not.toContain('1450');
    expect(crypto.decrypt(a)).toBe('8-812-1450');
  });

  it('detects tampering', () => {
    const [v, iv, tag, data] = crypto.encrypt('040199482100').split('.');
    const flipped = Buffer.from(data, 'base64url');
    flipped[0] ^= 1;
    expect(() =>
      crypto.decrypt([v, iv, tag, flipped.toString('base64url')].join('.')),
    ).toThrow();
  });

  it('hashes deterministically per key', () => {
    const other = new FieldCrypto(randomBytes(32).toString('base64'));
    expect(crypto.hash('cedula:8-812-1450')).toBe(
      crypto.hash('cedula:8-812-1450'),
    );
    expect(crypto.hash('cedula:8-812-1450')).not.toBe(
      other.hash('cedula:8-812-1450'),
    );
  });

  it('rejects short keys and masks', () => {
    expect(() => new FieldCrypto(randomBytes(16).toString('base64'))).toThrow();
    expect(mask('1450')).toBe('•••1450');
    expect(mask(null)).toBeNull();
  });
});
