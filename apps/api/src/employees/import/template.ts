import { BANKS } from '@peopletrak/catalogs';
import ExcelJS from 'exceljs';
import { IMPORT_COLUMNS, MAX_IMPORT_ROWS } from './columns';

const PETROL = 'FF11333F';
const TEAL_SOFT = 'FFE6F4F1';

/** The Excel template: a data sheet with dropdowns and an instructions sheet. */
export async function buildTemplate(companyName: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Peopletrak';
  wb.created = new Date();

  const ws = wb.addWorksheet('Colaboradores', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  ws.columns = IMPORT_COLUMNS.map((c) => ({
    header: c.required ? `${c.label} *` : c.label,
    key: c.field,
    width: c.width,
    style:
      c.kind === 'date'
        ? { numFmt: 'dd/mm/yyyy' }
        : c.field === 'monthlySalary'
          ? { numFmt: '#,##0.00' }
          : c.kind === 'text'
            ? { numFmt: '@' }
            : {},
  }));
  const header = ws.getRow(1);
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: PETROL },
  };
  header.alignment = { vertical: 'middle' };
  header.height = 22;

  IMPORT_COLUMNS.forEach((c, i) => {
    ws.getCell(1, i + 1).note = c.help;
    if (!c.options) return;
    const letter = ws.getColumn(i + 1).letter;
    for (let r = 2; r <= MAX_IMPORT_ROWS + 1; r++) {
      ws.getCell(`${letter}${r}`).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: [`"${c.options.join(',')}"`],
        showErrorMessage: true,
        errorTitle: c.label,
        error: `Elige un valor de la lista: ${c.options.join(', ')}.`,
      };
    }
  });

  const help = wb.addWorksheet('Instrucciones');
  help.columns = [
    { header: 'Columna', key: 'label', width: 26 },
    { header: 'Obligatoria', key: 'required', width: 12 },
    { header: 'Cómo llenarla', key: 'help', width: 70 },
    { header: 'Ejemplo', key: 'example', width: 22 },
  ];
  help.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  help.getRow(1).fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: PETROL },
  };
  for (const c of IMPORT_COLUMNS) {
    help.addRow({
      label: c.label,
      required: c.required ? 'Sí' : 'No',
      help: c.help,
      example: c.example,
    });
  }
  help.addRow({});
  const note = help.addRow({ label: `Empresa: ${companyName}` });
  note.font = { bold: true };
  help.addRow({ label: 'Bancos', help: BANKS.map((b) => b.name).join(', ') });
  const tip = help.addRow({
    label: 'Consejo',
    help: 'Llena una fila por colaborador en la hoja «Colaboradores». Peopletrak valida cada fila antes de importar y te muestra qué corregir.',
  });
  tip.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: TEAL_SOFT },
  };

  return Buffer.from(await wb.xlsx.writeBuffer());
}
