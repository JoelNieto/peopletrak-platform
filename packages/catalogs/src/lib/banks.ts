/**
 * Banks available for employee accounts and the ACH file. Codes are stable
 * identifiers stored in the database.
 *
 * `achRoute` is the bank's routing number (número de ruta) in ACH Panamá,
 * which the ACH file uses to send each payment to the right bank.
 * **To verify** against the current ACH Panamá list before the first real
 * payment (FRD-08, open question #30): while `ACH_ROUTES_VERIFIED` is false,
 * the app says so where the file is downloaded.
 */
export const BANKS = [
  { code: 'BANCO_GENERAL', name: 'Banco General', achRoute: '71' },
  { code: 'BANISTMO', name: 'Banistmo', achRoute: '26' },
  { code: 'BAC', name: 'BAC Credomatic', achRoute: '1384' },
  { code: 'BANCO_NACIONAL', name: 'Banco Nacional de Panamá', achRoute: '13' },
  { code: 'CAJA_AHORROS', name: 'Caja de Ahorros', achRoute: '770' },
  { code: 'GLOBAL_BANK', name: 'Global Bank', achRoute: '1151' },
  { code: 'MULTIBANK', name: 'Multibank', achRoute: '372' },
  { code: 'CREDICORP', name: 'Credicorp Bank', achRoute: '1106' },
] as const;

/** False until someone checks `achRoute` against ACH Panamá's list. */
export const ACH_ROUTES_VERIFIED = false;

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
