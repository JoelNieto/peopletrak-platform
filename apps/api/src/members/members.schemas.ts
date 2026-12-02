import { z } from 'zod';

const role = z.enum(['admin_org', 'rrhh', 'consulta'], {
  error: 'Elige un rol.',
});
/** `null` (or omitted) = every company in the organization. */
const companyIds = z
  .array(z.uuid())
  .min(1, 'Elige al menos una empresa o deja todas.')
  .nullable()
  .default(null);

export const createInvitationSchema = z.object({
  email: z
    .email('Escribe un correo válido.')
    .trim()
    .transform((v) => v.toLowerCase()),
  role,
  companyIds,
});
export type CreateInvitationInput = z.infer<typeof createInvitationSchema>;

export const updateMemberSchema = z.object({ role, companyIds });
export type UpdateMemberInput = z.infer<typeof updateMemberSchema>;

export const acceptInvitationSchema = z.object({
  token: z.string().min(20).max(100),
});
