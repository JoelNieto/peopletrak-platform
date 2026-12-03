/**
 * Local development seed: an administrator with TOTP already enabled, their
 * organization, and the legal tables the payroll engine reads.
 *
 *   pnpm db:seed           create or reset the dev admin (idempotent)
 *   pnpm db:seed --totp    print the admin's current 6-digit TOTP code
 *
 * The TOTP secret is fixed, so an authenticator entry added once keeps working
 * after re-seeding. Never run against a shared or production database: the
 * script refuses non-local hosts unless SEED_ALLOW_REMOTE=1.
 *
 * Overrides: SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD, SEED_ADMIN_NAME, SEED_ORG_NAME.
 */
import { createHmac, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';

import {
  authAccount,
  authTwoFactor,
  authUser,
  createDb,
  memberships,
  seedLegalTables,
  withScope,
} from '@peopletrak/db';
import { hashPassword, symmetricEncrypt } from 'better-auth/crypto';
import { and, eq, sql } from 'drizzle-orm';
import { createAuth } from './auth/auth';
import { loadConfig } from './config';

for (const file of ['apps/api/.env', '.env']) {
  if (existsSync(file)) {
    process.loadEnvFile(file);
    break;
  }
}

const ADMIN = {
  email: process.env['SEED_ADMIN_EMAIL'] ?? 'admin@peopletrak.local',
  password: process.env['SEED_ADMIN_PASSWORD'] ?? 'Peopletrak-dev-2026',
  name: process.env['SEED_ADMIN_NAME'] ?? 'Admin Peopletrak',
};
const ORG_NAME = process.env['SEED_ORG_NAME'] ?? 'Peopletrak Demo';
/** Dev-only TOTP secret (Better Auth uses the raw string as the HMAC key). */
const TOTP_SECRET = 'peopletrak-dev-totp-secret-00001';
const BACKUP_CODES = Array.from(
  { length: 10 },
  (_, i) => `devbk-${String(i + 1).padStart(5, '0')}`,
);
const ISSUER = 'Peopletrak';

// RFC 4648 base32 and RFC 6238 TOTP (SHA-1, 6 digits, 30 s), as Better Auth does.
function base32(input: string): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const byte of Buffer.from(input))
    bits += byte.toString(2).padStart(8, '0');
  let out = '';
  for (let i = 0; i < bits.length; i += 5) {
    out += alphabet[parseInt(bits.slice(i, i + 5).padEnd(5, '0'), 2)];
  }
  return out;
}

function totp(secret: string, now = Date.now()): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(now / 1000 / 30)));
  const hmac = createHmac('sha1', secret).update(counter).digest();
  const offset = hmac[hmac.length - 1] & 0xf;
  const code = (hmac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return String(code).padStart(6, '0');
}

function otpauthUri(): string {
  const label = encodeURIComponent(`${ISSUER}:${ADMIN.email}`);
  return `otpauth://totp/${label}?secret=${base32(TOTP_SECRET)}&issuer=${ISSUER}&digits=6&period=30`;
}

function assertLocal(databaseUrl: string) {
  const host = new URL(databaseUrl).hostname;
  const local = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(host);
  if (!local && process.env['SEED_ALLOW_REMOTE'] !== '1') {
    throw new Error(
      `Refusing to seed non-local database host "${host}". Set SEED_ALLOW_REMOTE=1 to override.`,
    );
  }
}

async function main() {
  if (process.argv.includes('--totp')) {
    const remaining = 30 - (Math.floor(Date.now() / 1000) % 30);
    console.log(`${totp(TOTP_SECRET)}  (valid ${remaining}s more)`);
    return;
  }

  const config = loadConfig();
  assertLocal(config.DATABASE_URL);
  const { db, pool } = createDb(config.DATABASE_URL);
  const auth = createAuth(db, config);

  try {
    // 1. User: sign up through Better Auth (it hashes the password), or reset it.
    const [existing] = await db
      .select({ id: authUser.id })
      .from(authUser)
      .where(eq(authUser.email, ADMIN.email));
    let userId: string;
    if (existing) {
      userId = existing.id;
      await db
        .update(authAccount)
        .set({
          password: await hashPassword(ADMIN.password),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(authAccount.userId, userId),
            eq(authAccount.providerId, 'credential'),
          ),
        );
      console.log(`• User ${ADMIN.email} exists; password reset.`);
    } else {
      const res = await auth.api.signUpEmail({
        body: {
          name: ADMIN.name,
          email: ADMIN.email,
          password: ADMIN.password,
        },
      });
      userId = res.user.id;
      console.log(`• Created user ${ADMIN.email}.`);
    }

    // 2. TOTP with the fixed secret, so admin routes don't answer MFA_REQUIRED.
    const key = config.BETTER_AUTH_SECRET;
    await db.transaction(async (tx) => {
      await tx.delete(authTwoFactor).where(eq(authTwoFactor.userId, userId));
      await tx.insert(authTwoFactor).values({
        id: randomUUID(),
        userId,
        secret: await symmetricEncrypt({ key, data: TOTP_SECRET }),
        backupCodes: await symmetricEncrypt({
          key,
          data: JSON.stringify(BACKUP_CODES),
        }),
        verified: true,
      });
      await tx
        .update(authUser)
        .set({
          twoFactorEnabled: true,
          emailVerified: true,
          updatedAt: new Date(),
        })
        .where(eq(authUser.id, userId));
    });
    console.log('• Two-step verification enabled.');

    // 3. Organization, with the user as administrator (same path as sign-up).
    const owned = await withScope(db, { userId }, (tx) =>
      tx
        .select({ organizationId: memberships.organizationId })
        .from(memberships)
        .where(eq(memberships.userId, userId)),
    );
    if (owned.length === 0) {
      await withScope(db, {}, (tx) =>
        tx.execute(sql`select app_create_organization(${userId}, ${ORG_NAME})`),
      );
      console.log(`• Created organization "${ORG_NAME}".`);
    } else {
      console.log('• User already belongs to an organization; left as is.');
    }

    // 4. Legal tables (needs an owner or peopletrak_support connection).
    try {
      const n = await seedLegalTables(db, userId);
      console.log(`• Legal tables: ${n} new version(s).`);
    } catch (err) {
      console.warn(
        `! Skipped legal tables (${(err as Error).message}). Run the seed with an owner connection to load them.`,
      );
    }

    console.log(`
Dev admin
  Email:     ${ADMIN.email}
  Password:  ${ADMIN.password}
  TOTP:      add to an authenticator app, or run \`pnpm db:seed --totp\`
             ${otpauthUri()}
  Backup:    ${BACKUP_CODES.slice(0, 3).join(', ')} … (single use)
`);
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
