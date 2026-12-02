import ExcelJS from 'exceljs';
import {
  COLUMN_BY_HEADER,
  foldHeader,
  IMPORT_COLUMNS,
  type ImportColumn,
  MAX_IMPORT_ROWS,
} from './columns';

export type CellValue = string | number | Date | null;

export interface SheetRow {
  /** Row number as the user sees it in Excel (header = 1). */
  row: number;
  values: Map<ImportColumn, CellValue>;
}

export interface ParsedSheet {
  columns: ImportColumn[];
  rows: SheetRow[];
}

export class SpreadsheetError extends Error {}

/** Reads the first worksheet of an .xlsx, or a CSV (comma or semicolon). */
export async function readSpreadsheet(
  buffer: Buffer,
  filename: string,
): Promise<ParsedSheet> {
  const isXlsx = buffer.subarray(0, 2).toString('latin1') === 'PK';
  const grid = isXlsx ? await readXlsx(buffer) : readCsv(buffer, filename);
  return mapGrid(grid);
}

async function readXlsx(
  buffer: Buffer,
): Promise<{ row: number; cells: CellValue[] }[]> {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buffer as unknown as ArrayBuffer);
  } catch {
    throw new SpreadsheetError(
      'No pudimos leer el archivo. Súbelo como Excel (.xlsx) o CSV.',
    );
  }
  const ws =
    wb.worksheets.find(
      (w) => w.state === 'visible' && w.name !== 'Instrucciones',
    ) ?? wb.worksheets[0];
  if (!ws) throw new SpreadsheetError('El archivo no tiene hojas.');
  if (ws.actualRowCount > MAX_IMPORT_ROWS + 1) throw tooManyRows();
  const out: { row: number; cells: CellValue[] }[] = [];
  ws.eachRow({ includeEmpty: false }, (r, rowNumber) => {
    const cells: CellValue[] = [];
    for (let c = 1; c <= ws.columnCount; c++)
      cells.push(cellValue(r.getCell(c).value));
    out.push({ row: rowNumber, cells });
  });
  return out;
}

function cellValue(v: ExcelJS.CellValue): CellValue {
  if (v === null || v === undefined) return null;
  if (typeof v === 'string' || typeof v === 'number' || v instanceof Date)
    return v;
  if (typeof v === 'boolean') return String(v);
  if (typeof v === 'object') {
    if ('result' in v) return cellValue(v.result as ExcelJS.CellValue);
    if ('richText' in v) return v.richText.map((t) => t.text).join('');
    if ('text' in v) return String(v.text);
    if ('error' in v) return null;
  }
  return String(v);
}

function readCsv(
  buffer: Buffer,
  filename: string,
): { row: number; cells: CellValue[] }[] {
  if (!/\.(csv|txt)$/i.test(filename)) {
    throw new SpreadsheetError('Sube el archivo como Excel (.xlsx) o CSV.');
  }
  let text = buffer.toString('utf8');
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  const delimiter =
    (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0)
      ? ';'
      : ',';
  const rows = parseCsv(text, delimiter);
  if (rows.length > MAX_IMPORT_ROWS + 1) throw tooManyRows();
  return rows.map((cells, i) => ({
    row: i + 1,
    cells: cells.map((c) => (c === '' ? null : c)),
  }));
}

/** RFC 4180: quoted fields, doubled quotes, newlines inside quotes. */
export function parseCsv(text: string, delimiter = ','): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"' && field === '') quoted = true;
    else if (c === delimiter) {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

function mapGrid(grid: { row: number; cells: CellValue[] }[]): ParsedSheet {
  const header = grid[0];
  if (!header) throw new SpreadsheetError('El archivo está vacío.');
  const columnAt = new Map<number, ImportColumn>();
  header.cells.forEach((cell, i) => {
    const col =
      cell === null
        ? undefined
        : COLUMN_BY_HEADER.get(foldHeader(String(cell)));
    if (col && ![...columnAt.values()].includes(col)) columnAt.set(i, col);
  });
  const found = new Set(columnAt.values());
  const missing = IMPORT_COLUMNS.filter((c) => c.required && !found.has(c));
  if (missing.length > 0) {
    const names = missing.map((c) => c.label).join(', ');
    throw new SpreadsheetError(
      `Faltan columnas obligatorias: ${names}. Usa la plantilla de Peopletrak.`,
    );
  }
  const rows: SheetRow[] = [];
  for (const r of grid.slice(1)) {
    const values = new Map<ImportColumn, CellValue>();
    columnAt.forEach((col, i) => {
      const v = r.cells[i] ?? null;
      values.set(col, typeof v === 'string' && v.trim() === '' ? null : v);
    });
    if ([...values.values()].every((v) => v === null)) continue;
    rows.push({ row: r.row, values });
  }
  if (rows.length === 0)
    throw new SpreadsheetError(
      'El archivo no tiene colaboradores debajo de los encabezados.',
    );
  return { columns: [...found], rows };
}

function tooManyRows() {
  return new SpreadsheetError(
    `El archivo tiene más de ${MAX_IMPORT_ROWS} colaboradores. Divídelo en varios archivos.`,
  );
}
