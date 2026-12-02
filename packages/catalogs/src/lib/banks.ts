/**
 * Banks available for employee accounts and the ACH file. Codes are stable
 * identifiers stored in the database; ACH routing details per bank are added
 * with each bank's layout (PRD: "Layouts de ACH como datos por banco").
 */
export const BANKS = [
  { code: 'BANCO_GENERAL', name: 'Banco General' },
  { code: 'BANISTMO', name: 'Banistmo' },
  { code: 'BAC', name: 'BAC Credomatic' },
  { code: 'BANCO_NACIONAL', name: 'Banco Nacional de Panamá' },
  { code: 'CAJA_AHORROS', name: 'Caja de Ahorros' },
  { code: 'GLOBAL_BANK', name: 'Global Bank' },
  { code: 'MULTIBANK', name: 'Multibank' },
  { code: 'CREDICORP', name: 'Credicorp Bank' },
] as const;

export type BankCode = (typeof BANKS)[number]['code'];

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

/** Finds a bank by code or name, ignoring case, accents and punctuation. */
export function findBank(input: string): (typeof BANKS)[number] | undefined {
  const key = fold(input);
  if (!key) return undefined;
  return BANKS.find((b) => fold(b.code) === key || fold(b.name) === key);
}

export function isBankCode(code: string): code is BankCode {
  return BANKS.some((b) => b.code === code);
}
