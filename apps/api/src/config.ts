import { z } from 'zod';

// Default validation messages in Spanish; schemas override them where it helps.
z.config(z.locales.es());

const schema = z
  .object({
    DATABASE_URL: z.string().url(),
    /** Better Auth signing secret, ≥ 32 chars. */
    BETTER_AUTH_SECRET: z.string().min(32),
    /** Public origin the API is reached at, e.g. http://localhost:4200 behind the dev proxy. */
    BETTER_AUTH_URL: z.string().url(),
    /** Allowed browser origins, comma separated. */
    WEB_ORIGINS: z.string().default('http://localhost:4200'),
    /** 32-byte key, base64, for field-level encryption (cédula, bank accounts). */
    PEOPLETRAK_DATA_KEY: z
      .string()
      .refine(
        (v) => Buffer.from(v, 'base64').length === 32,
        'must be 32 bytes, base64',
      ),
    PORT: z.coerce.number().default(3000),
    /** Better Auth brute-force limits. Only tests turn this off. */
    AUTH_RATE_LIMIT: z.stringbool().default(true),
    /** Resend (https://resend.com). Without it, emails are off and links are shown to copy. */
    RESEND_API_KEY: z.string().optional(),
    /** Sender on a domain verified in Resend, e.g. "Peopletrak <notificaciones@tu-dominio.com>". */
    EMAIL_FROM: z.string().optional(),
    EMAIL_REPLY_TO: z.string().optional(),
    /** Development only: Mailpit (docker compose) catches email when Resend is not set. */
    MAILPIT_URL: z.string().url().optional(),
    NODE_ENV: z.string().optional(),
  })
  .refine((c) => !c.RESEND_API_KEY || c.EMAIL_FROM, {
    path: ['EMAIL_FROM'],
    message: 'required when RESEND_API_KEY is set',
  })
  .refine((c) => !c.MAILPIT_URL || c.NODE_ENV !== 'production', {
    path: ['MAILPIT_URL'],
    message: 'not allowed in production',
  });

export type AppConfig = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map(
      (i) => `  ${i.path.join('.')}: ${i.message}`,
    );
    throw new Error(`Invalid configuration:\n${issues.join('\n')}`);
  }
  return parsed.data;
}

export const APP_CONFIG = Symbol('APP_CONFIG');
