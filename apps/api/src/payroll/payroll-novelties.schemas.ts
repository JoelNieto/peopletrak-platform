import { z } from 'zod';
import { isRealIsoDate } from '../employees/employees.schemas';

/** Up to 2 decimals, e.g. `125.50`; hours like `2.5`. */
const decimal = /^\d{1,9}(\.\d{1,2})?$/;

/**
 * Corrections of an approved run (FR-CIC-11): its salary, taxed as such, or
 * a deduction, which only changes the net pay.
 */
export const ADJUSTMENT_KINDS = [
  'ajuste_salario_faltante',
  'ajuste_salario_de_mas',
  'ajuste_descuento_de_mas',
  'ajuste_descuento_faltante',
] as const;
export type AdjustmentKind = (typeof ADJUSTMENT_KINDS)[number];
export const isAdjustment = (kind: string): kind is AdjustmentKind =>
  (ADJUSTMENT_KINDS as readonly string[]).includes(kind);

/**
 * A novedad of one run (FR-NOV-01). Overtime takes a kind and hours; a bonus
 * or a manual deduction takes an amount, and an adjustment also the run it
 * corrects. Every novedad has a description.
 */
export const noveltySchema = z
  .object({
    employeeId: z.uuid('Elige el colaborador.'),
    kind: z.enum(
      [
        'horas_extra',
        'bonificacion',
        'bonificacion_exenta',
        'descuento',
        ...ADJUSTMENT_KINDS,
      ],
      { error: 'Elige el tipo de novedad.' },
    ),
    /** Day the overtime was worked (#26). */
    workDate: z.string().trim().optional(),
    overtimeKind: z
      .enum(['diurna', 'nocturna', 'mixta_nocturna'], {
        error: 'Elige el tipo de horas extra.',
      })
      .optional(),
    hours: z.string().trim().optional(),
    amount: z.string().trim().optional(),
    /** The approved run an adjustment corrects. */
    adjustsRunId: z.uuid('Elige la planilla que corriges.').optional(),
    description: z
      .string('Describe la novedad.')
      .trim()
      .min(1, 'Describe la novedad.')
      .max(200, 'Usa 200 caracteres o menos.'),
  })
  .superRefine((v, ctx) => {
    if (isAdjustment(v.kind) && !v.adjustsRunId)
      ctx.addIssue({
        code: 'custom',
        path: ['adjustsRunId'],
        message: 'Elige la planilla que corriges.',
      });
    if (v.kind === 'horas_extra') {
      if (!v.workDate || !isRealIsoDate(v.workDate))
        ctx.addIssue({
          code: 'custom',
          path: ['workDate'],
          message: 'Indica el día de las horas extra.',
        });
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
      else if (Number(v.hours) > 24)
        ctx.addIssue({
          code: 'custom',
          path: ['hours'],
          message: 'Son las horas de un día: usa 24 o menos.',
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
          workDate: v.workDate ?? null,
          overtimeKind: v.overtimeKind ?? null,
          hours: v.hours ?? null,
          amount: null,
          adjustsRunId: null,
          description: v.description,
        }
      : {
          employeeId: v.employeeId,
          kind: v.kind,
          workDate: null,
          overtimeKind: null,
          hours: null,
          amount: v.amount ?? null,
          adjustsRunId: isAdjustment(v.kind) ? (v.adjustsRunId ?? null) : null,
          description: v.description,
        },
  );
export type NoveltyInput = z.infer<typeof noveltySchema>;
