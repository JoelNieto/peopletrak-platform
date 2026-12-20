/**
 * Calendar dates for forms (FRD-09). A date is a day in Panama, held as ISO
 * `AAAA-MM-DD` (RN-FEC-01/02): never a Date object, never shifted to UTC.
 * Internally, arithmetic uses UTC midnights so no time zone can move the day.
 */

export type DateProblem = 'incomplete' | 'invalid';

export const DATE_MESSAGES: Record<DateProblem, string> = {
  incomplete: 'Completa la fecha: DD/MM/AAAA.',
  invalid: 'Esa fecha no existe. Revisa el día y el mes.',
};

const WEEKDAYS = ['lu', 'ma', 'mi', 'ju', 'vi', 'sá', 'do'] as const;
const WEEKDAY_NAMES = [
  'lunes',
  'martes',
  'miércoles',
  'jueves',
  'viernes',
  'sábado',
  'domingo',
] as const;
export const MONTH_NAMES = [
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
] as const;
const MONTH_SHORT = MONTH_NAMES.map((m) => m.slice(0, 3));

export { WEEKDAYS, WEEKDAY_NAMES };

const pad = (n: number, width = 2) => String(n).padStart(width, '0');

function parts(iso: string): [number, number, number] {
  const [y, m, d] = iso.split('-').map(Number);
  return [y, m, d];
}

function toUtc(iso: string): Date {
  const [y, m, d] = parts(iso);
  return new Date(Date.UTC(y, m - 1, d));
}

function fromUtc(date: Date): string {
  return `${pad(date.getUTCFullYear(), 4)}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

/** Days in a month (month 1–12). */
export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** A real calendar day? `2026-02-31` is not. */
export function isRealDate(year: number, month: number, day: number): boolean {
  return (
    Number.isInteger(year) &&
    year >= 1 &&
    year <= 9999 &&
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    day <= daysInMonth(year, month)
  );
}

/** `AAAA-MM-DD` → `DD/MM/AAAA`. */
export function isoToDisplay(iso: string): string {
  const [y, m, d] = parts(iso);
  return `${pad(d)}/${pad(m)}/${pad(y, 4)}`;
}

/** `AAAA-MM-DD` → `15 dic 2026` (read-only text: tables, messages). */
export function shortDate(iso: string): string {
  const [y, m, d] = parts(iso);
  return `${d} ${MONTH_SHORT[m - 1]} ${y}`;
}

/** `AAAA-MM-DD` → `lunes, 15 de diciembre de 2026` (screen readers). */
export function longDate(iso: string): string {
  const [y, m, d] = parts(iso);
  return `${WEEKDAY_NAMES[weekday(iso)]}, ${d} de ${MONTH_NAMES[m - 1]} de ${y}`;
}

/**
 * What a person typed or pasted → ISO, or why not. Accepts `DD/MM/AAAA`
 * (also with `-` or `.`, and 1-digit day or month) and `AAAA-MM-DD`.
 * Anything else is rejected, never guessed (RN-FEC-04). Empty → null.
 */
export function parseDate(
  text: string,
): { iso: string } | { problem: DateProblem } | null {
  const t = text.trim();
  if (!t) return null;
  let y: number, m: number, d: number;
  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t);
  const ymd = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  if (dmy) [d, m, y] = [Number(dmy[1]), Number(dmy[2]), Number(dmy[3])];
  else if (ymd) [y, m, d] = [Number(ymd[1]), Number(ymd[2]), Number(ymd[3])];
  else return { problem: 'incomplete' };
  if (!isRealDate(y, m, d)) return { problem: 'invalid' };
  return { iso: `${pad(y, 4)}-${pad(m)}-${pad(d)}` };
}

/**
 * Formats text while typing (FR-FEC-02): only digits are kept and slashes
 * appear on their own (`15122026` → `15/12/2026`); a typed `/`, `-` or `.`
 * closes the current part (`5/3` stays `5/3`). A pasted `AAAA-MM-DD` is
 * turned around to `DD/MM/AAAA`. Padding (`05/03/2026`) happens on blur.
 */
export function formatTyping(raw: string): string {
  const t = raw.trim();
  const ymd = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  if (ymd) return `${ymd[3]}/${ymd[2]}/${ymd[1]}`;
  const max = [2, 2, 4];
  const out = ['', '', ''];
  let seg = 0;
  for (const ch of t) {
    if (ch >= '0' && ch <= '9') {
      if (out[seg].length === max[seg]) {
        if (seg === 2) break;
        seg++;
      }
      out[seg] += ch;
    } else if ('/.-'.includes(ch) && out[seg] && seg < 2) {
      seg++;
    }
  }
  return out.slice(0, seg + 1).join('/');
}

/** Today in Panama (America/Panama), whatever the device's time zone. */
export function todayInPanama(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Panama',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** 0 = Monday … 6 = Sunday. */
export function weekday(iso: string): number {
  return (toUtc(iso).getUTCDay() + 6) % 7;
}

export function addDays(iso: string, days: number): string {
  const date = toUtc(iso);
  date.setUTCDate(date.getUTCDate() + days);
  return fromUtc(date);
}

/** Moves by whole months, keeping the day when it exists (31 ene + 1 → 28 feb). */
export function addMonths(iso: string, months: number): string {
  const [y, m, d] = parts(iso);
  const index = y * 12 + (m - 1) + months;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  return `${pad(year, 4)}-${pad(month)}-${pad(Math.min(d, daysInMonth(year, month)))}`;
}

export function addYears(iso: string, years: number): string {
  return addMonths(iso, years * 12);
}

/** Keeps a date inside [min, max]; either bound may be missing. */
export function clampDate(
  iso: string,
  min?: string | null,
  max?: string | null,
): string {
  if (min && iso < min) return min;
  if (max && iso > max) return max;
  return iso;
}

export interface CalendarDay {
  iso: string;
  day: number;
  inMonth: boolean;
}

/** The weeks shown for a month, Monday first, with the neighbouring days that fill them. */
export function monthGrid(year: number, month: number): CalendarDay[][] {
  const first = `${pad(year, 4)}-${pad(month)}-01`;
  const start = addDays(first, -weekday(first));
  const last = `${pad(year, 4)}-${pad(month)}-${pad(daysInMonth(year, month))}`;
  const end = addDays(last, 6 - weekday(last));
  const weeks: CalendarDay[][] = [];
  for (let iso = start; iso <= end; iso = addDays(iso, 7)) {
    weeks.push(
      Array.from({ length: 7 }, (_, i) => {
        const day = addDays(iso, i);
        const [, m, d] = parts(day);
        return { iso: day, day: d, inMonth: m === month };
      }),
    );
  }
  return weeks;
}

/** Range message for a date outside [min, max] (FR-FEC-04), or null. */
export function rangeProblem(
  iso: string,
  min?: string | null,
  max?: string | null,
): string | null {
  if (min && iso < min) return `La fecha debe ser desde el ${shortDate(min)}.`;
  if (max && iso > max) return `La fecha debe ser hasta el ${shortDate(max)}.`;
  return null;
}

/**
 * Time worked between two dates, for the profile: «5 años, 8 meses»,
 * «1 año», «3 meses», «menos de un mes».
 */
export function seniority(from: string, to: string): string {
  const [fy, fm, fd] = from.split('-').map(Number);
  const [ty, tm, td] = to.split('-').map(Number);
  let months = (ty - fy) * 12 + (tm - fm) - (td < fd ? 1 : 0);
  if (months < 1) return 'menos de un mes';
  const years = Math.floor(months / 12);
  months %= 12;
  const parts = [
    years ? `${years} ${years === 1 ? 'año' : 'años'}` : '',
    months ? `${months} ${months === 1 ? 'mes' : 'meses'}` : '',
  ];
  return parts.filter(Boolean).join(', ');
}
