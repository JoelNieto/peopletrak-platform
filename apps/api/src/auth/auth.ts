import { authSchema, type Database } from '@peopletrak/db';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { bearer, twoFactor } from 'better-auth/plugins';
import type { AppConfig } from '../config';

/**
 * Better Auth: email + password, sessions sent as `Authorization: Bearer`
 * (bearer plugin) and TOTP two-factor. Sessions live in the database, so
 * they expire and can be revoked.
 */
export function createAuth(db: Database, config: AppConfig) {
  return betterAuth({
    appName: 'Peopletrak',
    secret: config.BETTER_AUTH_SECRET,
    baseURL: config.BETTER_AUTH_URL,
    basePath: '/api/auth',
    trustedOrigins: config.WEB_ORIGINS.split(',').map((o) => o.trim()),
    database: drizzleAdapter(db, { provider: 'pg', schema: authSchema }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 10,
      maxPasswordLength: 128,
    },
    session: {
      expiresIn: 60 * 60 * 12, // 12 h
      updateAge: 60 * 60, // refresh at most hourly while in use
    },
    rateLimit: { enabled: config.AUTH_RATE_LIMIT, window: 60, max: 30 },
    telemetry: { enabled: false },
    // twoFactor first: its sign-in hook expires the password-only session
    // before bearer() copies the session cookie into `set-auth-token`.
    plugins: [twoFactor({ issuer: 'Peopletrak' }), bearer()],
  });
}

export type Auth = ReturnType<typeof createAuth>;
export const AUTH = Symbol('AUTH');
