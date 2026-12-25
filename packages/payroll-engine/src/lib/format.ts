import { Dec, type DecLike } from './decimal';

/** "1850" → "1,850.00" (rounded, comma thousands, no currency symbol). */
export function fmtAmount(value: DecLike): string {
  const s = Dec.of(value).toFixed2();
  const neg = s.startsWith('-');
  const [int, frac] = (neg ? s.slice(1) : s).split('.');
  return `${neg ? '-' : ''}${int.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${frac}`;
}

/** "B/. 1,850.00" */
export function fmtBalboas(value: DecLike): string {
  return `B/. ${fmtAmount(value)}`;
}

/** "9.75" → "9.75%" */
export function fmtPct(value: string): string {
  return `${value}%`;
}

const MONTHS = 'ene feb mar abr may jun jul ago sep oct nov dic'.split(' ');

/** "2026-11-03" → "3 nov 2026" */
export function fmtDay(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}
