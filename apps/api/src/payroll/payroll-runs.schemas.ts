import { z } from 'zod';
import { isRealIsoDate } from '../employees/employees.schemas';

/** A real `AAAA-MM-DD` day: `2026-02-31` is refused, as for employees (FR-FEC-15). */
const isoDate = (message: string) => z.string().refine(isRealIsoDate, message);

const regularRunSchema = z.object({
  kind: z.literal('regular'),
  periodStart: isoDate('Elige el inicio del período.'),
  payDate: isoDate('Elige la fecha de pago.'),
  /** Omitted: the company's days before the pay date (FR-CIC-14). */
  cutoffDate: isoDate('Elige la fecha de corte.').optional(),
});

/** A décimo tercer mes partida (FR-DTM-01): its window comes from the legal table. */
const decimoRunSchema = z.object({
  kind: z.literal('decimo'),
  year: z.coerce
    .number({ message: 'Elige el año.' })
    .int('Elige el año.')
    .min(2000, 'Elige el año.')
    .max(2100, 'Elige el año.'),
  partida: z.coerce
    .number({ message: 'Elige la partida.' })
    .refine((n) => n === 1 || n === 2 || n === 3, 'Elige la partida.')
    .transform((n) => n as 1 | 2 | 3),
  /** Omitted: the partida's legal pay date. */
  payDate: isoDate('Elige la fecha de pago.').optional(),
});

/** `kind` defaults to a regular run, as before décimo runs existed. */
export const createPayrollRunSchema = z.preprocess(
  (v) =>
    v && typeof v === 'object' && !('kind' in v)
      ? { ...v, kind: 'regular' }
      : v,
  z.discriminatedUnion('kind', [regularRunSchema, decimoRunSchema], {
    error: 'Elige si es una planilla regular o de décimo.',
  }),
);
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
