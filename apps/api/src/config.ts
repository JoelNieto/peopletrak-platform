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
    /**
     * S3-compatible file storage (company logos, #27): Cloudflare R2 in
     * production, SeaweedFS (docker compose) in development. Without a bucket,
     * uploads are off.
     */
    S3_ENDPOINT: z.string().url().optional(),
    /** R2 takes «auto»; SeaweedFS takes any region. */
    S3_REGION: z.string().default('auto'),
    S3_BUCKET: z.string().optional(),
    S3_ACCESS_KEY_ID: z.string().optional(),
    S3_SECRET_ACCESS_KEY: z.string().optional(),
    /** SeaweedFS needs path-style URLs; R2 works either way. */
    S3_FORCE_PATH_STYLE: z.stringbool().default(false),
    NODE_ENV: z.string().optional(),
  })
  .refine((c) => !c.RESEND_API_KEY || c.EMAIL_FROM, {
    path: ['EMAIL_FROM'],
    message: 'required when RESEND_API_KEY is set',
  })
  .refine((c) => !c.MAILPIT_URL || c.NODE_ENV !== 'production', {
    path: ['MAILPIT_URL'],
    message: 'not allowed in production',
  })
  .refine(
    (c) =>
      !c.S3_BUCKET ||
      (c.S3_ENDPOINT && c.S3_ACCESS_KEY_ID && c.S3_SECRET_ACCESS_KEY),
    {
      path: ['S3_BUCKET'],
      message:
        'needs S3_ENDPOINT, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY too',
    },
  );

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
