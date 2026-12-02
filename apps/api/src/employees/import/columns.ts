import { BANKS } from '@peopletrak/catalogs';

export type ImportField =
  | 'firstName'
  | 'lastName'
  | 'idDocumentType'
  | 'idDocument'
  | 'socialSecurityNumber'
  | 'birthDate'
  | 'hireDate'
  | 'position'
  | 'department'
  | 'weeklyHours'
  | 'monthlySalary'
  | 'bankCode'
  | 'bankAccountType'
  | 'bankAccount';

export interface ImportColumn {
  field: ImportField;
  /** Header in the template (Spanish, as users see it). */
  label: string;
  required: boolean;
  /** Other header spellings accepted when reading. */
  aliases: string[];
  help: string;
  example: string;
  /** Allowed values shown as a dropdown in the template. */
  options?: string[];
  kind: 'text' | 'date' | 'number';
  width: number;
}

/** The template's columns, in order. Shared by the template and the reader. */
export const IMPORT_COLUMNS: ImportColumn[] = [
  {
    field: 'firstName',
    label: 'Nombre',
    required: true,
    aliases: ['nombres'],
    help: 'Nombre o nombres.',
    example: 'María',
    kind: 'text',
    width: 18,
  },
  {
    field: 'lastName',
    label: 'Apellido',
    required: true,
    aliases: ['apellidos'],
    help: 'Apellido o apellidos.',
    example: 'González',
    kind: 'text',
    width: 18,
  },
  {
    field: 'idDocumentType',
    label: 'Tipo de documento',
    required: false,
    aliases: ['tipo documento', 'documento tipo'],
    help: 'Cédula (por defecto) o Pasaporte.',
    example: 'Cédula',
    options: ['Cédula', 'Pasaporte'],
    kind: 'text',
    width: 18,
  },
  {
    field: 'idDocument',
    label: 'Cédula o pasaporte',
    required: true,
    aliases: ['cedula', 'pasaporte', 'documento', 'numero de documento'],
    help: 'Formato de cédula 8-123-4567.',
    example: '8-812-1450',
    kind: 'text',
    width: 18,
  },
  {
    field: 'socialSecurityNumber',
    label: 'Número de seguro social',
    required: false,
    aliases: ['seguro social', 'css'],
    help: 'Opcional.',
    example: '',
    kind: 'text',
    width: 22,
  },
  {
    field: 'birthDate',
    label: 'Fecha de nacimiento',
    required: false,
    aliases: ['nacimiento'],
    help: 'DD/MM/AAAA. Opcional.',
    example: '14/06/1992',
    kind: 'date',
    width: 18,
  },
  {
    field: 'hireDate',
    label: 'Fecha de ingreso',
    required: true,
    aliases: ['ingreso', 'fecha ingreso'],
    help: 'DD/MM/AAAA.',
    example: '12/03/2021',
    kind: 'date',
    width: 16,
  },
  {
    field: 'position',
    label: 'Cargo',
    required: true,
    aliases: ['puesto'],
    help: 'Cargo en la empresa.',
    example: 'Analista contable',
    kind: 'text',
    width: 22,
  },
  {
    field: 'department',
    label: 'Departamento',
    required: false,
    aliases: ['area', 'área'],
    help: 'Opcional.',
    example: 'Contabilidad',
    kind: 'text',
    width: 18,
  },
  {
    field: 'weeklyHours',
    label: 'Horas semanales',
    required: false,
    aliases: ['horas', 'jornada'],
    help: 'Por defecto 48.',
    example: '48',
    kind: 'number',
    width: 16,
  },
  {
    field: 'monthlySalary',
    label: 'Salario mensual',
    required: true,
    aliases: ['salario', 'sueldo', 'salario mensual (b/.)'],
    help: 'En balboas, por ejemplo 950.00.',
    example: '1850.00',
    kind: 'number',
    width: 16,
  },
  {
    field: 'bankCode',
    label: 'Banco',
    required: false,
    aliases: [],
    help: 'Elige de la lista. Sin banco, el colaborador no entra en el archivo ACH.',
    example: 'Banco General',
    options: BANKS.map((b) => b.name),
    kind: 'text',
    width: 24,
  },
  {
    field: 'bankAccountType',
    label: 'Tipo de cuenta',
    required: false,
    aliases: ['tipo cuenta'],
    help: 'Ahorros o Corriente.',
    example: 'Ahorros',
    options: ['Ahorros', 'Corriente'],
    kind: 'text',
    width: 16,
  },
  {
    field: 'bankAccount',
    label: 'Número de cuenta',
    required: false,
    aliases: ['cuenta', 'cuenta bancaria', 'numero cuenta'],
    help: 'Solo números.',
    example: '0401994821',
    kind: 'text',
    width: 20,
  },
];

export const MAX_IMPORT_ROWS = 1000;
export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;

/** Lower-case, no accents, no punctuation: "Cédula o pasaporte" → "cedulaopasaporte". */
export function foldHeader(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

export const COLUMN_BY_HEADER = new Map<string, ImportColumn>(
  IMPORT_COLUMNS.flatMap((c) =>
    [c.label, ...c.aliases].map((h) => [foldHeader(h), c] as const),
  ),
);

export const LABEL: Record<ImportField, string> = Object.fromEntries(
  IMPORT_COLUMNS.map((c) => [c.field, c.label]),
) as Record<ImportField, string>;
