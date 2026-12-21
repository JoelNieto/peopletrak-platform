import { isBankCode } from '@peopletrak/catalogs';
import { z } from 'zod';
import { employeeDateRanges, rangeProblem } from '../common/dates';

/** `AAAA-MM-DD` that is a real calendar day: `2026-02-31` is rejected (FR-FEC-15). */
export function isRealIsoDate(value: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return (
    date.getUTCFullYear() === y &&
    date.getUTCMonth() === mo - 1 &&
    date.getUTCDate() === d
  );
}

const isoDate = z.string().refine(isRealIsoDate, 'Usa una fecha válida.');
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : undefined));

const monthlySalary = z
  .string()
  .trim()
  .regex(
    /^\d{1,7}(\.\d{1,2})?$/,
    'Escribe el salario mensual, por ejemplo 950.00.',
  )
  .refine((v) => Number(v) > 0, 'El salario debe ser mayor que cero.');

export const listEmployeesQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  q: optionalText(80),
  department: optionalText(80),
  status: z
    .enum(['activos', 'inactivos', 'incompletos', 'todos'])
    .default('activos'),
});
export type ListEmployeesQuery = z.infer<typeof listEmployeesQuery>;

const employeeFields = z.object({
  firstName: z.string().trim().min(1, 'Escribe el nombre.').max(80),
  lastName: z.string().trim().min(1, 'Escribe el apellido.').max(80),
  idDocumentType: z.enum(['cedula', 'pasaporte']).default('cedula'),
  idDocument: z.string().trim().min(1, 'Escribe la cédula o el pasaporte.'),
  socialSecurityNumber: optionalText(20),
  birthDate: isoDate.optional(),
  sex: z.enum(['F', 'M']).optional(),
  nationality: optionalText(60),
  hireDate: isoDate,
  position: z.string().trim().min(1, 'Escribe el cargo.').max(80),
  department: optionalText(80),
  weeklyHours: z.coerce.number().int().min(1).max(48).default(48),
  monthlySalary,
  bankCode: optionalText(40).refine(
    (v) => v === undefined || isBankCode(v),
    'Elige un banco de la lista.',
  ),
  bankAccountType: z.enum(['ahorros', 'corriente']).optional(),
  bankAccount: optionalText(30),
});

const bankComplete = (e: {
  bankAccount?: string;
  bankCode?: string;
  bankAccountType?: string;
}) => !e.bankAccount || Boolean(e.bankCode && e.bankAccountType);
const bankMessage = {
  path: ['bankCode'],
  message: 'Indica el banco y el tipo de cuenta.',
};

/** Birth and hire dates inside the accepted ranges (#20), checked on the day of the request. */
function datesInRange(
  e: { birthDate?: string; hireDate?: string },
  ctx: z.RefinementCtx,
) {
  const ranges = employeeDateRanges();
  for (const key of ['birthDate', 'hireDate'] as const) {
    const value = e[key];
    if (!value || !isRealIsoDate(value)) continue;
    const message = rangeProblem(value, ranges[key]);
    if (message) ctx.addIssue({ code: 'custom', path: [key], message });
  }
}

export const createEmployeeSchema = employeeFields
  .refine(bankComplete, bankMessage)
  .superRefine(datesInRange);
export type CreateEmployeeInput = z.infer<typeof createEmployeeSchema>;

/**
 * Editing replaces the employee's data, except what has its own dated flow:
 * salary and position change through the salary history and the status
 * changes only by a settlement. The hire date may be corrected until the
 * employee is in an approved run (#23); left out, it is kept.
 */
export const updateEmployeeSchema = employeeFields
  .omit({ monthlySalary: true, position: true })
  .extend({ hireDate: isoDate.optional() })
  .refine(bankComplete, bankMessage)
  .superRefine(datesInRange);
export type UpdateEmployeeInput = z.infer<typeof updateEmployeeSchema>;

export const salaryChangeSchema = z.object({
  monthlySalary,
  validFrom: isoDate,
  position: optionalText(80),
  reason: z
    .string()
    .trim()
    .min(1, 'Explica el motivo del cambio.')
    .max(200, 'Usa 200 caracteres o menos.'),
});
export type SalaryChangeInput = z.infer<typeof salaryChangeSchema>;
