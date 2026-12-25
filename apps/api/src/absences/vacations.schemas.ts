import { z } from 'zod';
import { isRealIsoDate } from '../employees/employees.schemas';

/** Pending days at the end of a date, before Peopletrak (FR-VAC-08). */
export const vacationOpeningSchema = z.object({
  date: z
    .string('Indica la fecha del saldo.')
    .refine(isRealIsoDate, 'Usa una fecha válida.'),
  days: z
    .number('Escribe los días pendientes.')
    .min(-30, 'Usa -30 o más.')
    .max(400, 'Usa 400 o menos.')
    .refine(
      (n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6,
      'Usa hasta 2 decimales.',
    ),
});
export type VacationOpeningInput = z.infer<typeof vacationOpeningSchema>;

export const vacationCalendarQuery = z.object({
  month: z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/, 'Usa AAAA-MM.'),
});
export type VacationCalendarQuery = z.infer<typeof vacationCalendarQuery>;
