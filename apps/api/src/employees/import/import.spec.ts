import ExcelJS from 'exceljs';
import { IMPORT_COLUMNS } from './columns';
import { toAmount, toIsoDate } from './import.service';
import { parseCsv, readSpreadsheet, SpreadsheetError } from './spreadsheet';
import { buildTemplate } from './template';

describe('toIsoDate', () => {
  it.each([
    ['12/03/2021', '2021-03-12'],
    ['1/12/2026', '2026-12-01'],
    ['2021-03-12', '2021-03-12'],
    [new Date(Date.UTC(2021, 2, 12)), '2021-03-12'],
    [44267, '2021-03-12'], // Excel serial
  ])('%s → %s', (input, out) => {
    expect(toIsoDate(input)).toBe(out);
  });

  it.each(['31/02/2021', '12-2021', 'mañana', '03/12/21'])(
    'rejects %s',
    (input) => {
      expect(toIsoDate(input)).toBeNull();
    },
  );
});

describe('toAmount', () => {
  it.each([
    [950, '950.00'],
    ['950', '950.00'],
    ['B/. 1,850.00', '1850.00'],
    ['1850.5', '1850.50'],
    ['900,00', '900.00'],
    ['900,5', '900.50'],
    ['1,250', '1250.00'],
    ['1.850,00', '1850.00'],
  ])('%s → %s', (input, out) => {
    expect(toAmount(input)).toBe(out);
  });

  it.each(['mil', '-5', '1.234', '1,25,0', '1.850.00'])(
    'rejects %s',
    (input) => {
      expect(toAmount(input)).toBeNull();
    },
  );
});

describe('parseCsv', () => {
  it('handles quotes, escaped quotes, newlines and blank lines', () => {
    expect(
      parseCsv('a,b\n"x, y","he said ""hola"""\r\n\n"multi\nline",z\n'),
    ).toEqual([
      ['a', 'b'],
      ['x, y', 'he said "hola"'],
      ['multi\nline', 'z'],
    ]);
    expect(parseCsv('a;b\n1;2', ';')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });
});

describe('readSpreadsheet', () => {
  it('reads the generated template back, ignoring blank rows', async () => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(
      (await buildTemplate(
        'Comercial Las Brisas, S.A.',
      )) as unknown as ArrayBuffer,
    );
    const ws = wb.getWorksheet('Colaboradores') as ExcelJS.Worksheet;
    expect(ws.getRow(1).values).toContain('Nombre *');
    ws.addRow(
      IMPORT_COLUMNS.map((c) =>
        c.field === 'hireDate' ? new Date(Date.UTC(2021, 2, 12)) : c.example,
      ),
    );
    ws.addRow([]);
    const sheet = await readSpreadsheet(
      Buffer.from(await wb.xlsx.writeBuffer()),
      'colaboradores.xlsx',
    );
    expect(sheet.rows).toHaveLength(1);
    const byField = Object.fromEntries(
      [...sheet.rows[0].values].map(([c, v]) => [c.field, v]),
    );
    expect(byField).toMatchObject({
      firstName: 'María',
      idDocument: '8-812-1450',
      bankCode: 'Banco General',
    });
    expect(byField['hireDate']).toBeInstanceOf(Date);
  });

  it('accepts headers with other spellings and reports missing required columns', async () => {
    const ok = await readSpreadsheet(
      Buffer.from(
        'nombres;APELLIDOS;Cédula;Fecha de ingreso;Puesto;Sueldo\nAna;Ruiz;8-1-1;01/01/2026;Cajera;800\n',
      ),
      'lista.csv',
    );
    expect(ok.rows).toHaveLength(1);
    await expect(
      readSpreadsheet(Buffer.from('Nombre,Apellido\nAna,Ruiz\n'), 'x.csv'),
    ).rejects.toThrow(
      /Faltan columnas obligatorias: Cédula o pasaporte, Fecha de ingreso, Cargo, Salario mensual/,
    );
    await expect(
      readSpreadsheet(Buffer.from('%PDF-1.7'), 'x.pdf'),
    ).rejects.toBeInstanceOf(SpreadsheetError);
  });
});
