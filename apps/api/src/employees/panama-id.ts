/**
 * Panamanian cédula: province (1–13), optionally AV/PI, or the prefixes
 * PE / E / N, then "tomo" and "asiento": 8-812-1450, 2-718-904, 1AV-12-345,
 * PE-12-345, E-8-123456, N-19-1234.
 */
const CEDULA = /^(?:0?(1[0-3]|[1-9])(AV|PI)?|PE|E|N)-(\d{1,4})-(\d{1,6})$/;

/** Uppercases, trims, drops spaces and leading zeros in each number. Null if invalid. */
export function normalizeCedula(input: string): string | null {
  const compact = input.trim().toUpperCase().replace(/\s+/g, '');
  const m = CEDULA.exec(compact);
  if (!m) return null;
  const [, province, suffix = '', tomo, asiento] = m;
  const prefix = province
    ? `${Number(province)}${suffix}`
    : compact.split('-')[0];
  return `${prefix}-${Number(tomo)}-${Number(asiento)}`;
}

/** Passports: 5–20 letters and digits. */
export function normalizePassport(input: string): string | null {
  const compact = input
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '');
  return /^[A-Z0-9]{5,20}$/.test(compact) ? compact : null;
}

export function normalizeIdDocument(
  type: 'cedula' | 'pasaporte',
  input: string,
): string | null {
  return type === 'cedula' ? normalizeCedula(input) : normalizePassport(input);
}

export function last4(value: string): string {
  return value.replace(/[^0-9A-Z]/gi, '').slice(-4);
}

/** Bank account numbers: digits, 6–20 (hyphens and spaces ignored). */
export function normalizeBankAccount(input: string): string | null {
  const digits = input.replace(/[\s-]/g, '');
  return /^\d{6,20}$/.test(digits) ? digits : null;
}
