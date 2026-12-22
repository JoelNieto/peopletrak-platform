/**
 * Legal test suite: sample payrolls with expected results to the cent.
 *
 * Expected values come from the worked examples in the "Pantallas clave"
 * mockups (1ª quincena de diciembre 2026, Comercial Las Brisas). Before launch
 * these cases are to be re-derived and signed by the labour lawyer and the tax
 * advisor (PRD: "casos de prueba firmados por ellos").
 */
import {
  calculateDecimoPartida,
  decimoComputable,
  decimoWindow,
  decimoWindowFor,
} from './decimo';
import { overtimeEarning } from './overtime';
import { PANAMA_TABLES } from './panama-tables';
import { calculateRegularPayslip, type RegularPayslipInput } from './payslip';
import type { PayslipResult } from './result';

const period = {
  start: '2026-12-01',
  end: '2026-12-15',
  payDate: '2026-12-15',
};

function quincena(
  employeeId: string,
  monthlySalary: string,
  extra: Partial<RegularPayslipInput> = {},
): PayslipResult {
  return calculateRegularPayslip(
    {
      employeeId,
      monthlySalary,
      frequency: 'quincenal',
      period,
      employerRiskRate: '0.98',
      ...extra,
    },
    PANAMA_TABLES,
  );
}

const line = (r: PayslipResult, code: string) =>
  r.lines.find((l) => l.code === code)?.amount;

describe('quincena regular — planilla 1ª quincena dic 2026', () => {
  // [name, monthly salary, gross, CSS 9.75%, SE 1.25%, ISR, other, net]
  const cases: [
    string,
    string,
    string,
    string,
    string,
    string,
    string,
    string,
  ][] = [
    [
      'María González',
      '1850.00',
      '925.00',
      '90.19',
      '11.56',
      '75.29',
      '0',
      '747.96',
    ],
    [
      'Ana Rodríguez',
      '2400.00',
      '1200.00',
      '117.00',
      '15.00',
      '116.54',
      '0',
      '951.46',
    ],
    [
      'Carlos Pérez',
      '950.00',
      '475.00',
      '46.31',
      '5.94',
      '7.79',
      '25.00',
      '389.96',
    ],
    // Ties (exactly half a cent) round half-up: 9.75% × 390.00 = 38.025 → 38.03
    // and 1.25% × 450.00 = 5.625 → 5.63. The mockup shows 38.02 / 5.62
    // (half-even). Rounding rule pending — see docs/open-questions.md.
    [
      'Yariela Castillo',
      '780.00',
      '390.00',
      '38.03',
      '4.88',
      '0.00',
      '0',
      '347.09',
    ],
    [
      'Marcos Saldaña',
      '900.00',
      '450.00',
      '43.88',
      '5.63',
      '4.04',
      '0',
      '396.45',
    ],
    [
      'Daniela Ho',
      '2950.00',
      '1475.00',
      '143.81',
      '18.44',
      '157.79',
      '0',
      '1154.96',
    ],
    [
      'Rubén Quintero',
      '720.00',
      '360.00',
      '35.10',
      '4.50',
      '0.00',
      '0',
      '320.40',
    ],
    ['Itzel Morán', '850.00', '425.00', '41.44', '5.31', '0.29', '0', '377.96'],
  ];

  it.each(cases)('%s', (name, salary, gross, css, se, isr, other, net) => {
    const r = quincena(name, salary, {
      otherDeductions:
        other === '0'
          ? []
          : [{ code: 'PRESTAMO', label: 'Préstamo', amount: other }],
    });
    expect(r.totals.gross).toBe(gross);
    expect(line(r, 'CSS')).toBe(css);
    expect(line(r, 'SE')).toBe(se);
    expect(line(r, 'ISR')).toBe(isr);
    expect(r.totals.net).toBe(net);
  });

  it('María González: employer contributions and traceability', () => {
    const r = quincena('maria', '1850.00');
    expect(line(r, 'CSS_PATRONAL')).toBe('122.56'); // 13.25% × 925.00
    expect(line(r, 'SE_PATRONAL')).toBe('13.88'); // 1.50% × 925.00
    expect(r.tableVersions).toEqual({
      css: 'CSS 2025-04',
      seguroEducativo: 'SE 2026',
      isr: 'ISR 2026',
    });
    const css = r.lines.find((l) => l.code === 'CSS');
    expect(css).toMatchObject({
      base: '925.00',
      rate: '9.75',
      formula: '9.75% × 925.00',
    });
    expect(r.lines.find((l) => l.code === 'SALARIO')?.formula).toBe(
      '1,850.00 ÷ 2',
    );
  });

  it('Carlos Pérez payslip: employer contributions', () => {
    const r = quincena('carlos', '950.00', {
      otherDeductions: [
        {
          code: 'PRESTAMO',
          label: 'Préstamo · Caja de Ahorros',
          amount: '25.00',
        },
      ],
    });
    expect(r.totals.deductions).toBe('85.04');
    expect(line(r, 'CSS_PATRONAL')).toBe('62.94');
    expect(line(r, 'RIESGO_PROFESIONAL')).toBe('4.66');
    // 1.50% × 475.00 = 7.125 exactly. Half-up rounding gives 7.13; the
    // payslip mockup shows 7.12 (half-even). Rounding rule to confirm with the
    // tax advisor — see docs/open-questions.md.
    expect(line(r, 'SE_PATRONAL')).toBe('7.13');
  });
});

describe('prorrateo y alertas', () => {
  it('discounts unpaid days at monthly ÷ 30', () => {
    const r = quincena('x', '900.00', { unpaidDays: 2 });
    expect(line(r, 'SALARIO')).toBe('390.00'); // 450 − 30 × 2
  });

  it('pays only the days worked when hired mid-period (#22)', () => {
    // Quincena of 16 days (16–31 dic); hired on the 17th: 15 of 16 days.
    const q2 = {
      start: '2026-12-16',
      end: '2026-12-31',
      payDate: '2026-12-31',
    };
    const r = quincena('x', '1000.00', {
      period: q2,
      salarySpans: [
        { monthlySalary: '1000.00', from: '2026-12-17', to: q2.end },
      ],
    });
    expect(line(r, 'SALARIO')).toBe('468.75'); // 500 × 15 / 16
    expect(r.lines[0].formula).toBe('1,000.00 ÷ 2 × 15/16 días');

    // 16–28 feb is 13 days; hired on the 28th: 1 day.
    const feb = {
      start: '2027-02-16',
      end: '2027-02-28',
      payDate: '2027-02-28',
    };
    const late = quincena('x', '1300.00', {
      period: feb,
      salarySpans: [{ monthlySalary: '1300.00', from: feb.end, to: feb.end }],
    });
    expect(line(late, 'SALARIO')).toBe('50.00'); // 650 × 1 / 13
  });

  it('splits the period between the old and the new salary (#21)', () => {
    // Raise from 1,000 to 1,300 effective on the 10th of the 1–15 quincena.
    const r = quincena('x', '1300.00', {
      salarySpans: [
        { monthlySalary: '1000.00', from: period.start, to: '2026-12-09' },
        { monthlySalary: '1300.00', from: '2026-12-10', to: period.end },
      ],
    });
    // 500 × 9/15 + 650 × 6/15 = 300 + 260
    expect(line(r, 'SALARIO')).toBe('560.00');
    expect(r.lines[0].formula).toBe(
      '1,000.00 ÷ 2 × 9/15 días + 1,300.00 ÷ 2 × 6/15 días',
    );
    // A span that covers the whole period pays the period salary exactly.
    const whole = quincena('x', '1000.00', {
      salarySpans: [
        { monthlySalary: '1000.00', from: period.start, to: period.end },
      ],
    });
    expect(line(whole, 'SALARIO')).toBe('500.00');
    expect(whole.lines[0].formula).toBe('1,000.00 ÷ 2');
  });

  it('prorates a monthly salary over the days of the month', () => {
    const nov = {
      start: '2026-11-01',
      end: '2026-11-30',
      payDate: '2026-11-30',
    };
    const r = quincena('x', '900.00', {
      frequency: 'mensual',
      period: nov,
      salarySpans: [
        { monthlySalary: '900.00', from: '2026-11-11', to: nov.end },
      ],
      unpaidDays: 2,
    });
    // 900 × 20/30 − 900 ÷ 30 × 2
    expect(line(r, 'SALARIO')).toBe('540.00');
    expect(r.lines[0].formula).toBe(
      '900.00 mensual × 20/30 días − 900.00 ÷ 30 × 2 días no remunerados',
    );
  });

  it('refuses a span outside the period', () => {
    expect(() =>
      quincena('x', '900.00', {
        salarySpans: [
          { monthlySalary: '900.00', from: '2026-11-30', to: period.end },
        ],
      }),
    ).toThrow(RangeError);
  });

  it('never pays a negative salary', () => {
    const r = quincena('x', '900.00', { unpaidDays: 20 });
    expect(line(r, 'SALARIO')).toBe('0.00');
    expect(r.alerts.map((a) => a.code)).toContain('ZERO_GROSS');
  });

  it('flags negative net and salary below the minimum', () => {
    const r = quincena('x', '700.00', {
      minimumMonthlyWage: '750.00',
      otherDeductions: [
        { code: 'ACREEDOR', label: 'Acreedor', amount: '400.00' },
      ],
    });
    expect(r.alerts.map((a) => a.code).sort()).toEqual([
      'BELOW_MINIMUM_WAGE',
      'NET_NEGATIVE',
    ]);
  });

  it('applies marginal ISR to extra taxable earnings', () => {
    const base = quincena('x', '1850.00');
    const withBonus = quincena('x', '1850.00', {
      extraEarnings: [
        { code: 'BONO', label: 'Bonificación', amount: '200.00' },
      ],
    });
    // 15% marginal on 200.00 = 30.00 more ISR
    expect(
      Number(line(withBonus, 'ISR')) - Number(line(base, 'ISR')),
    ).toBeCloseTo(30, 2);
    expect(line(withBonus, 'CSS')).toBe('109.69'); // 9.75% × 1,125.00
  });

  it('keeps the formula and table version of overtime on the payslip', () => {
    const he = overtimeEarning(
      {
        monthlySalary: '1300.00',
        weeklyHours: 48,
        hours: '8',
        kind: 'diurna',
        date: '2026-12-15',
      },
      PANAMA_TABLES,
    );
    const r = quincena('x', '1300.00', { extraEarnings: [he] });
    const l = r.lines.find((x) => x.code === 'HE_DIURNA');
    expect(l).toMatchObject({
      label: 'Horas extra diurnas',
      amount: '62.50',
      formula: he.formula,
      tableVersion: 'Horas extra 2026',
    });
    expect(r.tableVersions['overtime']).toBe('Horas extra 2026');
    expect(r.totals.gross).toBe('712.50');
  });
});

describe('décimo tercer mes', () => {
  it('counts salary, overtime and bonuses, not an exempt bonus (#33)', () => {
    const r = calculateRegularPayslip(
      {
        employeeId: 'e1',
        monthlySalary: '1850',
        frequency: 'quincenal',
        period: {
          start: '2026-12-01',
          end: '2026-12-15',
          payDate: '2026-12-15',
        },
        extraEarnings: [
          { code: 'HE_DIURNA', label: 'Horas extra', amount: '40.00' },
          { code: 'BONIFICACION', label: 'Bono', amount: '100.00' },
          {
            code: 'BONIFICACION_EXENTA',
            label: 'Reparto',
            amount: '500.00',
            subjectToCss: false,
            subjectToSe: false,
          },
        ],
        otherDeductions: [
          { code: 'DESCUENTO', label: 'Adelanto', amount: '50.00' },
        ],
        employerRiskRate: '0.98',
      },
      PANAMA_TABLES,
    );
    // 925.00 + 40.00 + 100.00; deductions and employer lines never count.
    expect(decimoComputable(r)).toBe('1065.00');
  });

  it('3ª partida 2026 window', () => {
    expect(decimoWindow(2026, 3, PANAMA_TABLES.decimo[0].data)).toEqual({
      partida: 3,
      year: 2026,
      from: '2026-08-16',
      to: '2026-12-15',
      payDate: '2026-12-15',
    });
  });

  it('1ª partida starts in the previous year', () => {
    const w = decimoWindow(2027, 1, PANAMA_TABLES.decimo[0].data);
    expect([w.from, w.to, w.payDate]).toEqual([
      '2026-12-16',
      '2027-04-15',
      '2027-04-15',
    ]);
  });

  it('finds the window for a date', () => {
    expect(
      decimoWindowFor('2026-12-20', PANAMA_TABLES.decimo[0].data).partida,
    ).toBe(1);
    expect(
      decimoWindowFor('2026-12-15', PANAMA_TABLES.decimo[0].data).partida,
    ).toBe(3);
  });

  it('María González, 3ª partida: reduced CSS, no SE, proportional ISR', () => {
    const r = calculateDecimoPartida(
      {
        employeeId: 'maria',
        year: 2026,
        partida: 3,
        computableEarnings: '7400.00',
        monthlySalary: '1850.00',
      },
      PANAMA_TABLES,
    );
    expect(line(r, 'DECIMO')).toBe('616.67'); // 7,400 ÷ 12
    expect(line(r, 'CSS_DECIMO')).toBe('44.71'); // 7.25%
    expect(line(r, 'CSS_DECIMO_PATRONAL')).toBe('66.29'); // 10.75%
    expect(line(r, 'ISR')).toBe('50.19'); // 1,957.50 × 616.67 / 24,050
    expect(r.lines.some((l) => l.code.startsWith('SE'))).toBe(false);
    expect(r.totals.net).toBe('521.77');
  });
});

describe('determinism', () => {
  it('recalculating with the same tables gives the same result', () => {
    const a = quincena('maria', '1850.00');
    const b = quincena('maria', '1850.00');
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
});
