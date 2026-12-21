import { z } from 'zod';
import { isRealIsoDate } from '../employees/employees.schemas';

/** A real `AAAA-MM-DD` day: `2026-02-31` is refused, as for employees (FR-FEC-15). */
const isoDate = (message: string) => z.string().refine(isRealIsoDate, message);

export const createPayrollRunSchema = z.object({
  periodStart: isoDate('Elige el inicio del período.'),
  payDate: isoDate('Elige la fecha de pago.'),
  /** Omitted: the company's days before the pay date (FR-CIC-14). */
  cutoffDate: isoDate('Elige la fecha de corte.').optional(),
});
export type CreatePayrollRunInput = z.infer<typeof createPayrollRunSchema>;

export const listPayrollRunsQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  status: z
    .enum(['borrador', 'calculada', 'en_revision', 'aprobada', 'pagada'])
    .optional(),
});
export type ListPayrollRunsQuery = z.infer<typeof listPayrollRunsQuery>;

export const returnPayrollRunSchema = z.object({
  comment: z
    .string()
    .trim()
    .min(1, 'Explica qué hay que corregir.')
    .max(1000, 'Usa 1000 caracteres o menos.'),
});
export type ReturnPayrollRunInput = z.infer<typeof returnPayrollRunSchema>;

export const markPaidSchema = z.object({
  paidAt: isoDate('Elige la fecha en que se pagó.'),
});
export type MarkPaidInput = z.infer<typeof markPaidSchema>;
