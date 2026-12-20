import { z } from 'zod';

/** Up to 2 decimals, e.g. `125.50`; hours like `2.5`. */
const decimal = /^\d{1,9}(\.\d{1,2})?$/;

/**
 * A novedad of one run (FR-NOV-01). Overtime takes a kind and hours; a bonus
 * or a manual deduction takes an amount. Every novedad has a description.
 */
export const noveltySchema = z
  .object({
    employeeId: z.uuid('Elige el colaborador.'),
    kind: z.enum(['horas_extra', 'bonificacion', 'descuento'], {
      error: 'Elige el tipo de novedad.',
    }),
    overtimeKind: z
      .enum(['diurna', 'nocturna', 'mixta_nocturna'], {
        error: 'Elige el tipo de horas extra.',
      })
      .optional(),
    hours: z.string().trim().optional(),
    amount: z.string().trim().optional(),
    description: z
      .string('Describe la novedad.')
      .trim()
      .min(1, 'Describe la novedad.')
      .max(200, 'Usa 200 caracteres o menos.'),
  })
  .superRefine((v, ctx) => {
    if (v.kind === 'horas_extra') {
      if (!v.overtimeKind)
        ctx.addIssue({
          code: 'custom',
          path: ['overtimeKind'],
          message: 'Elige el tipo de horas extra.',
        });
      if (!v.hours || !decimal.test(v.hours) || Number(v.hours) <= 0)
        ctx.addIssue({
          code: 'custom',
          path: ['hours'],
          message: 'Escribe las horas, por ejemplo 2.5.',
        });
      else if (Number(v.hours) > 999)
        ctx.addIssue({
          code: 'custom',
          path: ['hours'],
          message: 'Usa 999 horas o menos.',
        });
    } else if (!v.amount || !decimal.test(v.amount) || Number(v.amount) <= 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['amount'],
        message: 'Escribe el monto, por ejemplo 125.00.',
      });
    } else if (Number(v.amount) > 99_999.99) {
      ctx.addIssue({
        code: 'custom',
        path: ['amount'],
        message: 'Usa un monto de B/. 99,999.99 o menos.',
      });
    }
  })
  // Keep only the fields of the kind, so the stored row has one shape.
  .transform((v) =>
    v.kind === 'horas_extra'
      ? {
          employeeId: v.employeeId,
          kind: v.kind,
          overtimeKind: v.overtimeKind ?? null,
          hours: v.hours ?? null,
          amount: null,
          description: v.description,
        }
      : {
          employeeId: v.employeeId,
          kind: v.kind,
          overtimeKind: null,
          hours: null,
          amount: v.amount ?? null,
          description: v.description,
        },
  );
export type NoveltyInput = z.infer<typeof noveltySchema>;
