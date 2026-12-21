/**
 * Shared setup for end-to-end API tests over HTTP against a real PostgreSQL.
 * Each suite uses its own database so suites can run in parallel.
 */
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { createDb, prepareTestDatabase, seedLegalTables } from '@peopletrak/db';
import { createHmac, randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import request from 'supertest';
import type { App } from 'supertest/types';
import { ConfigModule } from './config.module';
import { configureApp } from './bootstrap';
import type { AppConfig } from '../config';
import { MemoryObjectStorage, OBJECT_STORAGE } from '../storage/object-storage';

export const MIGRATIONS = resolve(
  import.meta.dirname,
  '../../../../packages/db/migrations',
);

export const origin = { Origin: 'http://localhost:4200' };
export const PASSWORD = 'una-clave-larga-123';

/** RFC 6238 TOTP (SHA-1, 30 s, 6 digits) from an otpauth:// URI. */
export function totpFromUri(uri: string, now = Date.now()): string {
  const secret = new URL(uri).searchParams.get('secret') ?? '';
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const c of secret.replace(/=+$/, '').toUpperCase()) {
    bits += alphabet.indexOf(c).toString(2).padStart(5, '0');
  }
  const key = Buffer.from(
    bits.match(/.{8}/g)?.map((b) => parseInt(b, 2)) ?? [],
  );
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(now / 1000 / 30)));
  const h = createHmac('sha1', key).update(counter).digest();
  const offset = h[h.length - 1] & 0xf;
  const code = (h.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return String(code).padStart(6, '0');
}

export interface E2eApp {
  app: NestExpressApplication;
  http: App;
  /** Superuser connection to the suite's database, for fixtures. */
  adminUrl: string;
  /** The in-memory file storage, null with `storage: false`. */
  storage: MemoryObjectStorage | null;
}

/** Boots the API on a fresh `<TEST_DATABASE_URL db>_<suffix>` database. */
export async function startE2eApp(
  baseUrl: string,
  suffix: string,
  /** `storage: false` runs without file storage, as a server without S3_BUCKET. */
  opts: { legalTables?: boolean; storage?: boolean } = {},
): Promise<E2eApp> {
  const test = await prepareTestDatabase(baseUrl, {
    database: `${new URL(baseUrl).pathname.slice(1)}_${suffix}`,
    appRole: `pt_${suffix}_test`,
    migrationsFolder: MIGRATIONS,
  });
  if (opts.legalTables) {
    const admin = createDb(test.adminUrl);
    try {
      await seedLegalTables(admin.db, 'e2e');
    } finally {
      await admin.pool.end();
    }
  }
  const config: AppConfig = {
    DATABASE_URL: test.appUrl,
    BETTER_AUTH_SECRET: randomBytes(32).toString('base64'),
    BETTER_AUTH_URL: 'http://localhost:4200',
    WEB_ORIGINS: 'http://localhost:4200',
    PEOPLETRAK_DATA_KEY: randomBytes(32).toString('base64'),
    PORT: 0,
    AUTH_RATE_LIMIT: false,
    S3_REGION: 'auto',
    S3_FORCE_PATH_STYLE: false,
  };
  const storage = opts.storage === false ? null : new MemoryObjectStorage();
  const { AppModule } = await import('./app.module');
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideModule(ConfigModule)
    .useModule(ConfigModule.withConfig(config))
    .overrideProvider(OBJECT_STORAGE)
    .useValue(storage)
    .compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({
    bodyParser: false,
  });
  configureApp(app);
  await app.init();
  return { app, http: app.getHttpServer(), adminUrl: test.adminUrl, storage };
}

/** Signs up and returns the bearer token. */
export async function signUp(
  http: App,
  email: string,
  name: string,
): Promise<string> {
  const res = await request(http)
    .post('/api/auth/sign-up/email')
    .set(origin)
    .send({ email, name, password: PASSWORD })
    .expect(200);
  return res.headers['set-auth-token'] as string;
}

/** Signs up, creates the organization and enables TOTP; returns auth headers. */
export async function onboardAdmin(
  http: App,
  email: string,
  orgName: string,
): Promise<Record<string, string>> {
  const token = await signUp(http, email, 'Admin');
  const auth = { ...origin, Authorization: `Bearer ${token}` };
  await request(http)
    .post('/api/v1/organizations')
    .set(auth)
    .send({ name: orgName })
    .expect(201);
  const enable = await request(http)
    .post('/api/auth/two-factor/enable')
    .set(auth)
    .send({ password: PASSWORD })
    .expect(200);
  const verify = await request(http)
    .post('/api/auth/two-factor/verify-totp')
    .set(auth)
    .send({ code: totpFromUri(enable.body.totpURI) })
    .expect(200);
  const newToken =
    (verify.headers['set-auth-token'] as string | undefined) ?? token;
  return { ...origin, Authorization: `Bearer ${newToken}` };
}

/** Invites `email` with `role` and accepts it; returns the member's auth headers. */
export async function addMember(
  http: App,
  admin: Record<string, string>,
  email: string,
  role: 'rrhh' | 'consulta' | 'admin_org',
  companyIds?: string[],
): Promise<Record<string, string>> {
  const invite = await request(http)
    .post('/api/v1/invitations')
    .set(admin)
    .send({ email, role, companyIds })
    .expect(201);
  const token = (invite.body.data.url as string).split('/').pop();
  const bearer = await signUp(http, email, email.split('@')[0]);
  const auth = { ...origin, Authorization: `Bearer ${bearer}` };
  await request(http)
    .post('/api/v1/invitations/accept')
    .set(auth)
    .send({ token })
    .expect(201);
  return auth;
}
