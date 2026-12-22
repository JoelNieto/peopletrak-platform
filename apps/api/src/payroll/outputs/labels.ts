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

const ORDINAL = ['1ª', '2ª', '3ª'];

/**
 * A run's name: «1ª quincena de enero 2027», «Enero 2027», or for a décimo
 * run «Décimo tercer mes · 3ª partida 2026» (partidas end in April, August
 * and December).
 */
export function runName(run: {
  kind: 'regular' | 'decimo';
  frequency: 'quincenal' | 'mensual';
  periodStart: string;
  periodEnd: string;
}): string {
  if (run.kind === 'decimo') {
    const [y, m] = run.periodEnd.split('-').map(Number);
    const partida = m <= 4 ? 0 : m <= 8 ? 1 : 2;
    return `Décimo tercer mes · ${ORDINAL[partida]} partida ${y}`;
  }
  return periodName(run.frequency, run.periodStart);
}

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
