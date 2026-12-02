import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { findBank } from '@peopletrak/catalogs';
import { type Database, withTenant } from '@peopletrak/db';
import { assertCompanyAccess } from '../../companies/companies.service';
import type { MembershipContext } from '../../auth/request-context';
import { DB } from '../../db/db.module';
import { isUniqueViolation } from '../../common/pg-errors';
import { createEmployeeSchema } from '../employees.schemas';
import {
  employeeExists,
  EmployeesService,
  type PreparedEmployee,
} from '../employees.service';
import { type ImportField, LABEL } from './columns';
import {
  type CellValue,
  readSpreadsheet,
  type SheetRow,
  SpreadsheetError,
} from './spreadsheet';

export interface ImportIssue {
  row: number;
  /** "María González", or "" when the name itself is missing. */
  name: string;
  /** Column label as in the template. */
  field: string;
  message: string;
}

export interface ImportPreview {
  totalRows: number;
  validRows: number;
  /** Rows with errors are skipped. */
  errors: ImportIssue[];
  /** Imported anyway, but need attention (e.g. no bank account). */
  warnings: ImportIssue[];
  /** Sum of monthly salaries of the valid rows, "105680.00". */
  totalMonthlySalary: string;
}

export interface ImportResult extends ImportPreview {
  imported: number;
}

@Injectable()
export class EmployeeImportService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly employees: EmployeesService,
  ) {}

  preview(
    m: MembershipContext,
    companyId: string,
    file: Buffer,
    filename: string,
  ): Promise<ImportPreview> {
    return this.run(m, companyId, file, filename, null);
  }

  commit(
    m: MembershipContext,
    createdBy: string,
    companyId: string,
    file: Buffer,
    filename: string,
  ): Promise<ImportResult> {
    return this.run(
      m,
      companyId,
      file,
      filename,
      createdBy,
    ) as Promise<ImportResult>;
  }

  /** Validates every row; with `createdBy`, also inserts the valid ones in one transaction. */
  private async run(
    m: MembershipContext,
    companyId: string,
    file: Buffer,
    filename: string,
    createdBy: string | null,
  ): Promise<ImportPreview | ImportResult> {
    let sheet;
    try {
      sheet = await readSpreadsheet(file, filename);
    } catch (err) {
      if (err instanceof SpreadsheetError) {
        throw new BadRequestException({
          code: 'IMPORT_UNREADABLE',
          message: err.message,
        });
      }
      throw err;
    }

    try {
      return await withTenant(this.db, m.organizationId, async (tx) => {
        await assertCompanyAccess(tx, m, companyId);
        const errors: ImportIssue[] = [];
        const warnings: ImportIssue[] = [];
        const candidates: {
          row: SheetRow;
          name: string;
          employee: PreparedEmployee;
        }[] = [];

        for (const row of sheet.rows) {
          const { input, conversionErrors } = toInput(row);
          const name = [input.firstName, input.lastName]
            .filter(Boolean)
            .join(' ');
          const issue = (field: string, message: string) =>
            errors.push({ row: row.row, name, field, message });
          if (conversionErrors.length) {
            conversionErrors.forEach(([f, msg]) => issue(LABEL[f], msg));
            continue;
          }
          const parsed = createEmployeeSchema.safeParse(input);
          if (!parsed.success) {
            for (const i of parsed.error.issues)
              issue(LABEL[i.path[0] as ImportField] ?? 'Fila', i.message);
            continue;
          }
          const prepared = this.employees.prepare(parsed.data);
          if (!prepared.ok) {
            Object.entries(prepared.fields).forEach(([f, msg]) =>
              issue(LABEL[f as ImportField], msg),
            );
            continue;
          }
          candidates.push({ row, name, employee: prepared.employee });
        }

        // Duplicates inside the file, then against active employees of the organization.
        const seen = new Map<string, number>();
        const existing = await this.employees.activeDocumentHashes(
          tx,
          candidates.map((c) => c.employee.idDocumentHash),
        );
        const valid: typeof candidates = [];
        for (const c of candidates) {
          const first = seen.get(c.employee.idDocumentHash);
          if (first !== undefined) {
            errors.push({
              row: c.row.row,
              name: c.name,
              field: LABEL.idDocument,
              message: `Repite el documento de la fila ${first}.`,
            });
          } else if (existing.has(c.employee.idDocumentHash)) {
            errors.push({
              row: c.row.row,
              name: c.name,
              field: LABEL.idDocument,
              message: 'Ya existe un colaborador activo con este documento.',
            });
          } else {
            seen.set(c.employee.idDocumentHash, c.row.row);
            valid.push(c);
            if (!c.employee.bankAccount) {
              warnings.push({
                row: c.row.row,
                name: c.name,
                field: LABEL.bankAccount,
                message:
                  'Sin cuenta bancaria: quedará en «Datos incompletos» y no entrará en el archivo ACH.',
              });
            }
          }
        }

        errors.sort((a, b) => a.row - b.row);
        const totalCents = valid.reduce(
          (sum, c) =>
            sum + Math.round(Number(c.employee.input.monthlySalary) * 100),
          0,
        );
        const preview: ImportPreview = {
          totalRows: sheet.rows.length,
          validRows: valid.length,
          errors,
          warnings,
          totalMonthlySalary: (totalCents / 100).toFixed(2),
        };
        if (!createdBy) return preview;

        const created = await this.employees.insertPrepared(
          tx,
          m,
          companyId,
          createdBy,
          valid.map((v) => v.employee),
        );
        return { ...preview, imported: created.length };
      });
    } catch (err) {
      if (isUniqueViolation(err)) throw employeeExists();
      throw err;
    }
  }
}

/** Spreadsheet cells → the shape `createEmployeeSchema` expects (strings, ISO dates). */
function toInput(row: SheetRow): {
  input: Record<string, unknown> & { firstName?: string; lastName?: string };
  conversionErrors: [ImportField, string][];
} {
  const input: Record<string, unknown> = {};
  const conversionErrors: [ImportField, string][] = [];
  for (const [col, value] of row.values) {
    if (value === null) continue;
    switch (col.field) {
      case 'birthDate':
      case 'hireDate': {
        const iso = toIsoDate(value);
        if (iso) input[col.field] = iso;
        else
          conversionErrors.push([
            col.field,
            `«${display(value)}» no es una fecha. Usa DD/MM/AAAA.`,
          ]);
        break;
      }
      case 'monthlySalary': {
        const amount = toAmount(value);
        if (amount) input[col.field] = amount;
        else
          conversionErrors.push([
            col.field,
            `«${display(value)}» no es un monto. Escribe por ejemplo 950.00.`,
          ]);
        break;
      }
      case 'weeklyHours':
        input[col.field] = String(value).trim();
        break;
      case 'idDocumentType': {
        const t = String(value).trim().toLowerCase();
        if (/^c[eé]dula$/.test(t)) input[col.field] = 'cedula';
        else if (t === 'pasaporte') input[col.field] = 'pasaporte';
        else conversionErrors.push([col.field, 'Escribe Cédula o Pasaporte.']);
        break;
      }
      case 'bankCode': {
        const bank = findBank(String(value));
        if (bank) input[col.field] = bank.code;
        else
          conversionErrors.push([
            col.field,
            `No reconocemos el banco «${display(value)}». Elige uno de la lista.`,
          ]);
        break;
      }
      case 'bankAccountType': {
        const t = String(value).trim().toLowerCase();
        if (t === 'ahorros' || t === 'ahorro') input[col.field] = 'ahorros';
        else if (t === 'corriente') input[col.field] = 'corriente';
        else conversionErrors.push([col.field, 'Escribe Ahorros o Corriente.']);
        break;
      }
      default:
        input[col.field] =
          typeof value === 'number' ? String(value) : String(value).trim();
    }
  }
  return { input, conversionErrors };
}

function display(v: CellValue): string {
  return v instanceof Date ? v.toISOString().slice(0, 10) : String(v);
}

/** Excel dates (Date or serial number), DD/MM/AAAA or AAAA-MM-DD → AAAA-MM-DD. */
export function toIsoDate(v: CellValue): string | null {
  let y: number, mo: number, d: number;
  if (v instanceof Date) {
    [y, mo, d] = [v.getUTCFullYear(), v.getUTCMonth() + 1, v.getUTCDate()];
  } else if (typeof v === 'number') {
    if (v < 1 || v > 80000) return null;
    const date = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86_400_000);
    [y, mo, d] = [
      date.getUTCFullYear(),
      date.getUTCMonth() + 1,
      date.getUTCDate(),
    ];
  } else if (typeof v === 'string') {
    const s = v.trim();
    let m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
    if (m) [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
    else if ((m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)))
      [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    else return null;
  } else return null;
  const check = new Date(Date.UTC(y, mo - 1, d));
  if (
    check.getUTCFullYear() !== y ||
    check.getUTCMonth() !== mo - 1 ||
    check.getUTCDate() !== d
  )
    return null;
  if (y < 1900 || y > 2100) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/**
 * Amounts as people type them: 950 · "950.00" · "B/. 1,850.00" (comma
 * thousands, Panamá) · "900,50" (decimal comma, Spanish-locale Excel) ·
 * "1.850,00". Anything ambiguous is rejected rather than guessed: a misread
 * separator would silently multiply a salary by 100.
 */
export function toAmount(v: CellValue): string | null {
  if (typeof v === 'number')
    return Number.isFinite(v) && v >= 0 ? v.toFixed(2) : null;
  if (typeof v !== 'string') return null;
  const s = v.replace(/B\/\.?/i, '').replace(/\s/g, '');
  let normalised: string | null = null;
  if (/^\d+(\.\d{1,2})?$/.test(s)) normalised = s;
  else if (/^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(s))
    normalised = s.replace(/,/g, '');
  else if (/^\d+,\d{1,2}$/.test(s)) normalised = s.replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+,\d{1,2}$/.test(s))
    normalised = s.replace(/\./g, '').replace(',', '.');
  return normalised === null ? null : Number(normalised).toFixed(2);
}
