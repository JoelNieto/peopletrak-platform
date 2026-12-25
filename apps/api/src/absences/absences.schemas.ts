import { z } from 'zod';
import { isRealIsoDate } from '../employees/employees.schemas';

const isoDate = (empty: string) =>
  z.string(empty).refine(isRealIsoDate, 'Usa una fecha válida.');

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Usa ${max} caracteres o menos.`)
    .nullish()
    .transform((v) => (v ? v : null));

/** Longest absence in one record, both days included. */
const MAX_DAYS = 366;

const daysOf = (from: string, to: string) =>
  Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;

const fields = z.object({
  /** Code of the `absenceTypes` legal table; the service checks it. */
  type: z.string('Elige el tipo de ausencia.').min(1, 'Elige el tipo.').max(40),
  startDate: isoDate('Indica el primer día.'),
  endDate: isoDate('Indica el último día.'),
  /** Days paid by the employer, as the certificate says; the default is the type's. */
  employerDays: z
    .number('Usa un número de días.')
    .int('Usa días completos.')
    .min(0, 'Usa 0 o más.')
    .max(MAX_DAYS, `Usa ${MAX_DAYS} o menos.`)
    .optional(),
  certificate: optionalText(40),
  notes: optionalText(200),
});

function checkDates(
  v: { startDate: string; endDate: string },
  ctx: z.RefinementCtx,
) {
  if (!isRealIsoDate(v.startDate) || !isRealIsoDate(v.endDate)) return;
  const days = daysOf(v.startDate, v.endDate);
  const message =
    days < 1
      ? 'El último día no puede ser anterior al primero.'
      : days > MAX_DAYS
        ? 'Una ausencia dura hasta un año; registra el resto aparte.'
        : null;
  if (message) ctx.addIssue({ code: 'custom', path: ['endDate'], message });
}

/** An absence of an employee, both days included (FR-AUS-01). */
export const createAbsenceSchema = fields
  .extend({ employeeId: z.uuid('Elige un colaborador.') })
  .superRefine(checkDates);
export type CreateAbsenceInput = z.infer<typeof createAbsenceSchema>;

/** Everything but the employee, while it is not approved. */
export const updateAbsenceSchema = fields.superRefine(checkDates);
export type UpdateAbsenceInput = z.infer<typeof updateAbsenceSchema>;

export const endAbsenceSchema = z.object({
  endDate: isoDate('Indica el último día.'),
});
export type EndAbsenceInput = z.infer<typeof endAbsenceSchema>;

export const cancelAbsenceSchema = z.object({
  reason: z
    .string('Explica el motivo.')
    .trim()
    .min(1, 'Explica el motivo.')
    .max(200, 'Usa 200 caracteres o menos.'),
});
export type CancelAbsenceInput = z.infer<typeof cancelAbsenceSchema>;

export const listAbsencesQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  status: z
    .enum(['registrada', 'aprobada', 'anulada', 'todas'])
    .default('todas'),
  employeeId: z.uuid().optional(),
});
export type ListAbsencesQuery = z.infer<typeof listAbsencesQuery>;
