import { isBankCode } from '@peopletrak/catalogs';
import { z } from 'zod';

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : undefined));

const companyFields = z.object({
  legalName: z.string().trim().min(2, 'Escribe la razón social.').max(160),
  ruc: z
    .string()
    .trim()
    .toUpperCase()
    .regex(
      /^[0-9A-Z]+(-[0-9A-Z]+){1,4}$/,
      'Usa el formato del RUC, por ejemplo 155678912-2-2019.',
    ),
  dv: z
    .string()
    .trim()
    .regex(/^\d{1,2}$/, 'El DV tiene 1 o 2 dígitos.'),
  cssEmployerNumber: z
    .string()
    .trim()
    .regex(
      /^[0-9-]{5,20}$/,
      'Usa solo números y guiones, por ejemplo 87-654-3210.',
    ),
  economicActivity: optionalText(120),
  riskRate: z
    .string()
    .trim()
    .regex(/^\d{1,2}(\.\d{1,2})?$/, 'Escribe el porcentaje, por ejemplo 0.98.')
    .refine((v) => Number(v) <= 10, 'La tasa no puede pasar de 10%.'),
  payFrequency: z.enum(['quincenal', 'mensual']),
  /** Days before the pay date when novedades close (FR-CIC-14). */
  cutoffDays: z.coerce
    .number('Escribe los días, de 0 a 15.')
    .int('Escribe los días, de 0 a 15.')
    .min(0, 'Escribe los días, de 0 a 15.')
    .max(15, 'Escribe los días, de 0 a 15.')
    .default(0),
  address: optionalText(240),
  phone: optionalText(40),
  contactEmail: z
    .email('Escribe un correo válido.')
    .optional()
    .or(z.literal('').transform(() => undefined)),
  /** Source account of the ACH file. All three, or none. */
  bankCode: optionalText(40).refine(
    (v) => v === undefined || isBankCode(v),
    'Elige un banco de la lista.',
  ),
  bankAccountType: z
    .enum(['ahorros', 'corriente'], { error: 'Elige el tipo de cuenta.' })
    .optional()
    .or(z.literal('').transform(() => undefined)),
  bankAccount: optionalText(30),
});

/** A bank and its account type go together; the number needs both. */
function bankShape(
  v: { bankCode?: string; bankAccountType?: string; bankAccount?: string },
  ctx: z.RefinementCtx,
) {
  if ((v.bankAccount || v.bankAccountType) && !v.bankCode)
    ctx.addIssue({
      code: 'custom',
      path: ['bankCode'],
      message: 'Elige el banco de la cuenta.',
    });
  if (v.bankCode && !v.bankAccountType)
    ctx.addIssue({
      code: 'custom',
      path: ['bankAccountType'],
      message: 'Elige el tipo de cuenta.',
    });
}

export const createCompanySchema = companyFields.superRefine((v, ctx) => {
  bankShape(v, ctx);
  if (v.bankCode && !v.bankAccount)
    ctx.addIssue({
      code: 'custom',
      path: ['bankAccount'],
      message: 'Escribe el número de cuenta.',
    });
});
export type CreateCompanyInput = z.infer<typeof createCompanySchema>;

/**
 * Editing replaces the company's data. An empty `bankAccount` keeps the
 * stored number (the form only shows it masked); no bank removes it.
 */
export const updateCompanySchema = companyFields.superRefine(bankShape);
export type UpdateCompanyInput = z.infer<typeof updateCompanySchema>;

export const updateOrganizationSchema = z.object({
  name: z
    .string('Escribe el nombre de la organización.')
    .trim()
    .min(2, 'Escribe el nombre de la organización.')
    .max(120, 'Usa 120 caracteres o menos.'),
});
export type UpdateOrganizationInput = z.infer<typeof updateOrganizationSchema>;
