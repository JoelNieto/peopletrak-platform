import { z } from 'zod';

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : undefined));

export const createCompanySchema = z.object({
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
  address: optionalText(240),
  phone: optionalText(40),
  contactEmail: z
    .email('Escribe un correo válido.')
    .optional()
    .or(z.literal('').transform(() => undefined)),
});

export type CreateCompanyInput = z.infer<typeof createCompanySchema>;
