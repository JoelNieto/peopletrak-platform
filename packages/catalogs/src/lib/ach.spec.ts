import {
  type AchLayout,
  achLayoutFor,
  achText,
  buildAchFile,
  GENERIC_ACH_LAYOUT,
} from './ach';
import { ACH_ROUTES_VERIFIED, BANKS } from './banks';

const ANA = {
  route: '71',
  bankName: 'Banco General',
  account: '037201123456',
  accountType: 'ahorros' as const,
  amount: '1543.46',
  name: 'Batista Núñez, Ana',
  idDocument: '8-700-1001',
  reference: 'Planilla 2ª quincena ene 2027',
};

describe('buildAchFile', () => {
  it('writes the generic CSV: header, one line per payment, CRLF, plain ASCII', () => {
    const file = buildAchFile(GENERIC_ACH_LAYOUT, [
      ANA,
      {
        ...ANA,
        accountType: 'corriente',
        amount: '988.45',
        name: 'Gerard Martin',
      },
    ]);
    expect(file.content).toBe(
      'RUTA,BANCO,CUENTA,TIPO DE CUENTA,MONTO,NOMBRE,IDENTIFICACION,REFERENCIA\r\n' +
        '71,BANCO GENERAL,037201123456,AHORROS,1543.46,BATISTA NUNEZ ANA,8-700-1001,PLANILLA 2 QUINCENA ENE 2027\r\n' +
        '71,BANCO GENERAL,037201123456,CORRIENTE,988.45,GERARD MARTIN,8-700-1001,PLANILLA 2 QUINCENA ENE 2027\r\n',
    );
    expect(file.count).toBe(2);
    expect(file.totalCents).toBe(253191);
  });

  it('follows a layout given as data: delimiter, no header, cents, codes, cuts', () => {
    const bank: AchLayout = {
      id: 'banco-x',
      name: 'Banco X',
      verified: true,
      delimiter: ';',
      header: false,
      lineEnding: '\n',
      extension: 'txt',
      columns: [
        { title: 'Cuenta', field: 'account' },
        {
          title: 'Tipo',
          field: 'accountType',
          accountTypes: { corriente: '03', ahorros: '04' },
        },
        { title: 'Monto', field: 'amount', amountAs: 'cents' },
        { title: 'Nombre', field: 'name', maxLength: 10 },
      ],
    };
    expect(buildAchFile(bank, [{ ...ANA, name: 'Ana; Batista' }]).content).toBe(
      '037201123456;04;154346;ANA BATIST\n',
    );
  });

  it('refuses an amount without two decimals', () => {
    expect(() =>
      buildAchFile(GENERIC_ACH_LAYOUT, [{ ...ANA, amount: '1543.5' }]),
    ).toThrow(RangeError);
  });

  it('is empty but for the header with no payments', () => {
    const file = buildAchFile(GENERIC_ACH_LAYOUT, []);
    expect(file.count).toBe(0);
    expect(file.totalCents).toBe(0);
    expect(file.content.split('\r\n')).toHaveLength(2);
  });
});

describe('achText', () => {
  it('strips accents, quotes, line breaks and the delimiter', () => {
    expect(achText(' Peña "La Ñ", S.A.\n', ',')).toBe('PENA LA N S.A.');
    expect(achText('a\tb', '\t')).toBe('A B');
  });
});

describe('ACH catalog', () => {
  it('uses the generic layout for every bank until one is added', () => {
    expect(achLayoutFor('BANCO_GENERAL')).toBe(GENERIC_ACH_LAYOUT);
    expect(achLayoutFor(null)).toBe(GENERIC_ACH_LAYOUT);
  });

  it('gives every bank a numeric route, still to verify (#30)', () => {
    for (const b of BANKS) expect(b.achRoute).toMatch(/^\d+$/);
    expect(ACH_ROUTES_VERIFIED).toBe(false);
  });
});
