const MONTHS = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];

/** «1ª quincena de enero 2027», or «Enero 2027» for a monthly run. */
export function periodName(
  frequency: 'quincenal' | 'mensual',
  start: string,
): string {
  const [y, m, d] = start.split('-').map(Number);
  const month = MONTHS[m - 1];
  if (frequency === 'mensual')
    return `${month[0].toUpperCase()}${month.slice(1)} ${y}`;
  return `${d === 1 ? '1ª' : '2ª'} quincena de ${month} ${y}`;
}

/** «1,234.56». */
export function fmtAmount(amount: string | number): string {
  return Number(amount).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

/** «B/. 1,234.56» (FR-COM-02). */
export function fmtBalboas(amount: string | number): string {
  return `B/. ${fmtAmount(amount)}`;
}

/** «batista-ana»: for file names inside the ZIP. */
export function slug(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/** «12345» in cents, exactly, from a two-decimal amount. */
export function cents(amount: string): number {
  const [whole, dec = ''] = amount.split('.');
  const sign = whole.startsWith('-') ? -1 : 1;
  return (
    sign *
    (Math.abs(Number(whole)) * 100 + Number(dec.padEnd(2, '0').slice(0, 2)))
  );
}
