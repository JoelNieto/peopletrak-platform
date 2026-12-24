import { z } from 'zod';
import { isRealIsoDate } from './employees.schemas';

/** Up to 2 decimals, e.g. `125.50`. */
const decimal = /^\d{1,9}(\.\d{1,2})?$/;

const amount = (empty: string) =>
  z
    .string(empty)
    .trim()
    .superRefine((v, ctx) => {
      const message = !decimal.test(v)
        ? empty
        : Number(v) <= 0
          ? 'El monto debe ser mayor que cero.'
          : Number(v) > 99_999.99
            ? 'Usa un monto de B/. 99,999.99 o menos.'
            : null;
      if (message) ctx.addIssue({ code: 'custom', message });
    });

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Usa ${max} caracteres o menos.`)
    .optional()
    .transform((v) => (v ? v : null));

const fields = {
  creditor: optionalText(80),
  description: z
    .string('Describe el descuento.')
    .trim()
    .min(1, 'Describe el descuento.')
    .max(120, 'Usa 120 caracteres o menos.'),
  installment: amount('Escribe la cuota, por ejemplo 50.00.'),
  startDate: z
    .string('Indica desde cuándo se descuenta.')
    .refine(isRealIsoDate, 'Usa una fecha válida.'),
};

/**
 * A loan, creditor payment or recurring deduction of an employee (FR-NOV-02):
 * a cuota discounted in every regular run until the saldo is used up.
 */
export const createRecurringDeductionSchema = z
  .object({
    kind: z.enum(['prestamo', 'acreedor', 'descuento_recurrente'], {
      error: 'Elige el tipo de descuento.',
    }),
    ...fields,
    originalAmount: amount('Escribe el monto total, por ejemplo 600.00.'),
  })
  .superRefine((v, ctx) => {
    if (v.kind === 'acreedor' && !v.creditor)
      ctx.addIssue({
        code: 'custom',
        path: ['creditor'],
        message: 'Escribe el acreedor.',
      });
    if (Number(v.installment) > Number(v.originalAmount))
      ctx.addIssue({
        code: 'custom',
        path: ['installment'],
        message: 'La cuota no puede ser mayor que el monto total.',
      });
  });
export type CreateRecurringDeductionInput = z.infer<
  typeof createRecurringDeductionSchema
>;

/** Kind, owner and amounts are fixed; the saldo only moves when a run is approved. */
export const updateRecurringDeductionSchema = z.object(fields);
export type UpdateRecurringDeductionInput = z.infer<
  typeof updateRecurringDeductionSchema
>;

export const closeRecurringDeductionSchema = z.object({
  reason: z
    .string('Explica el motivo.')
    .trim()
    .min(1, 'Explica el motivo.')
    .max(200, 'Usa 200 caracteres o menos.'),
});
export type CloseRecurringDeductionInput = z.infer<
  typeof closeRecurringDeductionSchema
>;
