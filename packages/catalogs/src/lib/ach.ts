/**
 * ACH file layouts as data (FR-ACH-02): each bank's upload format is a list
 * of columns, so a new bank is a new entry here, not new code. The MVP ships
 * a generic CSV; each bank's own layout is added once its spec is in hand.
 */

export type AchAccountType = 'corriente' | 'ahorros';

/** One salary payment, already checked: digits-only account, 2-decimal amount. */
export interface AchPayment {
  route: string;
  bankName: string;
  account: string;
  accountType: AchAccountType;
  /** «1543.46»: two decimals, no thousands separator. */
  amount: string;
  /** «Batista Ana». */
  name: string;
  idDocument: string;
  reference: string;
}

export type AchField = keyof AchPayment;

export interface AchColumn {
  title: string;
  field: AchField;
  /** Longer values are cut (names, references). */
  maxLength?: number;
  /** `cents`: «154346» instead of «1543.46». */
  amountAs?: 'decimal' | 'cents';
  /** How the bank writes each account type. */
  accountTypes?: Record<AchAccountType, string>;
}

export interface AchLayout {
  id: string;
  name: string;
  /** Checked against the bank's spec; the generic layout is not a bank's. */
  verified: boolean;
  delimiter: ',' | ';' | '\t';
  /** First line with the column titles. */
  header: boolean;
  lineEnding: '\r\n' | '\n';
  extension: 'csv' | 'txt';
  columns: AchColumn[];
}

export const GENERIC_ACH_LAYOUT: AchLayout = {
  id: 'generico-csv',
  name: 'Genérico (CSV)',
  verified: false,
  delimiter: ',',
  header: true,
  lineEnding: '\r\n',
  extension: 'csv',
  columns: [
    { title: 'Ruta', field: 'route' },
    { title: 'Banco', field: 'bankName', maxLength: 40 },
    { title: 'Cuenta', field: 'account' },
    {
      title: 'Tipo de cuenta',
      field: 'accountType',
      accountTypes: { corriente: 'CORRIENTE', ahorros: 'AHORROS' },
    },
    { title: 'Monto', field: 'amount', amountAs: 'decimal' },
    { title: 'Nombre', field: 'name', maxLength: 40 },
    { title: 'Identificacion', field: 'idDocument' },
    { title: 'Referencia', field: 'reference', maxLength: 30 },
  ],
};

export const ACH_LAYOUTS: readonly AchLayout[] = [GENERIC_ACH_LAYOUT];

/**
 * The layout for a company's origin bank. Only the generic one exists until
 * a bank's spec is added (FRD-08 §6).
 */
export function achLayoutFor(_bankCode: string | null): AchLayout {
  return GENERIC_ACH_LAYOUT;
}

/** Bank files expect plain ASCII capitals: no accents, no delimiters, no quotes. */
export function achText(value: string, delimiter: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/[ñÑ]/g, 'N')
    .replace(
      new RegExp(`[${delimiter === '\t' ? '\\t' : delimiter}"'\\r\\n]`, 'g'),
      ' ',
    )
    .replace(/[^\x20-\x7e]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

function toCents(amount: string): number {
  if (!/^\d+\.\d{2}$/.test(amount))
    throw new RangeError(`ACH amount must have two decimals: ${amount}`);
  const [whole, dec] = amount.split('.');
  return Number(whole) * 100 + Number(dec);
}

function cell(column: AchColumn, p: AchPayment, delimiter: string): string {
  const raw =
    column.field === 'amount'
      ? column.amountAs === 'cents'
        ? String(toCents(p.amount))
        : p.amount
      : column.field === 'accountType' && column.accountTypes
        ? column.accountTypes[p.accountType]
        : p[column.field];
  const text = achText(raw, delimiter);
  return column.maxLength ? text.slice(0, column.maxLength).trim() : text;
}

export interface AchFile {
  content: string;
  count: number;
  /** Sum of the amounts, in cents, to check against the run's net (FR-ACH-03). */
  totalCents: number;
}

/** Writes the file. Same payments, same bytes (RN-SAL-03). */
export function buildAchFile(
  layout: AchLayout,
  payments: readonly AchPayment[],
): AchFile {
  const rows = payments.map((p) =>
    layout.columns
      .map((c) => cell(c, p, layout.delimiter))
      .join(layout.delimiter),
  );
  const lines = layout.header
    ? [
        layout.columns
          .map((c) => achText(c.title, layout.delimiter))
          .join(layout.delimiter),
        ...rows,
      ]
    : rows;
  return {
    content: lines.map((l) => l + layout.lineEnding).join(''),
    count: payments.length,
    totalCents: payments.reduce((sum, p) => sum + toCents(p.amount), 0),
  };
}
