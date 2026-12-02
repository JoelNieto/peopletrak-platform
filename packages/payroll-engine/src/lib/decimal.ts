/**
 * Exact rational arithmetic on bigint.
 *
 * Payroll math must be reproducible to the cent, so the engine never uses
 * floating point. Every intermediate value is an exact fraction; rounding
 * happens once per concept, via {@link Dec.round2}.
 */
export class Dec {
  private constructor(
    readonly num: bigint,
    readonly den: bigint,
  ) {}

  static readonly ZERO = new Dec(0n, 1n);
  static readonly ONE = new Dec(1n, 1n);

  /** Parses a plain decimal string such as "1850", "9.75" or "-0.5". */
  static of(value: string | number | bigint | Dec): Dec {
    if (value instanceof Dec) return value;
    if (typeof value === 'bigint') return new Dec(value, 1n);
    if (typeof value === 'number') {
      if (!Number.isInteger(value)) {
        throw new Error(
          `Dec.of: pass non-integer numbers as strings (${value})`,
        );
      }
      return new Dec(BigInt(value), 1n);
    }
    const match = /^(-)?(\d+)(?:\.(\d+))?$/.exec(value.trim());
    if (!match) throw new Error(`Dec.of: invalid decimal "${value}"`);
    const [, sign, int, frac = ''] = match;
    const num = BigInt(int + frac) * (sign ? -1n : 1n);
    return Dec.make(num, 10n ** BigInt(frac.length));
  }

  /** A percentage such as "9.75" becomes 0.0975. */
  static pct(value: string): Dec {
    return Dec.of(value).div(100);
  }

  private static make(num: bigint, den: bigint): Dec {
    if (den === 0n) throw new Error('Dec: division by zero');
    if (den < 0n) {
      num = -num;
      den = -den;
    }
    const g = gcd(num < 0n ? -num : num, den);
    return new Dec(num / g, den / g);
  }

  add(o: DecLike): Dec {
    const b = Dec.of(o);
    return Dec.make(this.num * b.den + b.num * this.den, this.den * b.den);
  }
  sub(o: DecLike): Dec {
    const b = Dec.of(o);
    return Dec.make(this.num * b.den - b.num * this.den, this.den * b.den);
  }
  mul(o: DecLike): Dec {
    const b = Dec.of(o);
    return Dec.make(this.num * b.num, this.den * b.den);
  }
  div(o: DecLike): Dec {
    const b = Dec.of(o);
    return Dec.make(this.num * b.den, this.den * b.num);
  }
  neg(): Dec {
    return new Dec(-this.num, this.den);
  }
  cmp(o: DecLike): -1 | 0 | 1 {
    const b = Dec.of(o);
    const l = this.num * b.den;
    const r = b.num * this.den;
    return l < r ? -1 : l > r ? 1 : 0;
  }
  lt(o: DecLike): boolean {
    return this.cmp(o) < 0;
  }
  gt(o: DecLike): boolean {
    return this.cmp(o) > 0;
  }
  isZero(): boolean {
    return this.num === 0n;
  }
  isNegative(): boolean {
    return this.num < 0n;
  }
  static max(a: DecLike, b: DecLike): Dec {
    const x = Dec.of(a);
    const y = Dec.of(b);
    return x.cmp(y) >= 0 ? x : y;
  }
  static min(a: DecLike, b: DecLike): Dec {
    const x = Dec.of(a);
    const y = Dec.of(b);
    return x.cmp(y) <= 0 ? x : y;
  }
  static sum(values: DecLike[]): Dec {
    return values.reduce<Dec>((acc, v) => acc.add(v), Dec.ZERO);
  }

  /**
   * Rounds to two decimals, half away from zero (commercial rounding).
   * This is the single rounding rule used for every concept, payslip and file.
   */
  round2(): Dec {
    const scaled = this.num * 100n;
    const abs = scaled < 0n ? -scaled : scaled;
    let q = abs / this.den;
    const r = abs % this.den;
    if (r * 2n >= this.den) q += 1n;
    return Dec.make(scaled < 0n ? -q : q, 100n);
  }

  /** Fixed two-decimal string, e.g. "1850.00". Rounds first. */
  toFixed2(): string {
    const r = this.round2();
    const cents = r.num * (100n / r.den);
    const neg = cents < 0n;
    const abs = neg ? -cents : cents;
    const int = abs / 100n;
    const frac = (abs % 100n).toString().padStart(2, '0');
    return `${neg ? '-' : ''}${int}.${frac}`;
  }

  /** Exact string with up to `digits` decimals (for display of rates and bases). */
  toString(digits = 6): string {
    const neg = this.num < 0n;
    const abs = neg ? -this.num : this.num;
    const scale = 10n ** BigInt(digits);
    const scaled = (abs * scale) / this.den;
    const int = scaled / scale;
    let frac = (scaled % scale)
      .toString()
      .padStart(digits, '0')
      .replace(/0+$/, '');
    if (frac) frac = `.${frac}`;
    return `${neg ? '-' : ''}${int}${frac}`;
  }
}

export type DecLike = string | number | bigint | Dec;

function gcd(a: bigint, b: bigint): bigint {
  while (b !== 0n) [a, b] = [b, a % b];
  return a === 0n ? 1n : a;
}
