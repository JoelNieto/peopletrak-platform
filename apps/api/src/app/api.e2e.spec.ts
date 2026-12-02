/**
 * End-to-end API tests over HTTP against a real PostgreSQL: sign-up, bearer
 * sessions, MFA enforcement, tenant isolation, companies and employees.
 *
 * Runs only when TEST_DATABASE_URL is set (superuser). Uses its own database,
 * `<name>_api`, so it can run in parallel with the packages/db suite.
 */
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { createDb, runMigrations } from '@peopletrak/db';
import { createHmac, randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import type { App } from 'supertest/types';
import { ConfigModule } from './config.module';
import { configureApp } from './bootstrap';
import type { AppConfig } from '../config';

const base = process.env['TEST_DATABASE_URL'];
const MIGRATIONS = resolve(
  import.meta.dirname,
  '../../../../packages/db/migrations',
);
const APP_ROLE = 'pt_api_test';

/** RFC 6238 TOTP (SHA-1, 30 s, 6 digits) from an otpauth:// URI. */
function totpFromUri(uri: string, now = Date.now()): string {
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

describe.skipIf(!base)('API (e2e)', () => {
  let app: NestExpressApplication;
  let http: App;

  beforeAll(async () => {
    const adminUrl = new URL(base as string);
    const dbName = `${adminUrl.pathname.slice(1)}_api`;
    const server = createDb(adminUrl.toString());
    const exists = await server.db.execute(
      sql`select 1 from pg_database where datname = ${dbName}`,
    );
    if (exists.rows.length === 0)
      await server.db.execute(sql.raw(`create database "${dbName}"`));
    await server.pool.end();

    const testUrl = new URL(base as string);
    testUrl.pathname = `/${dbName}`;
    const admin = createDb(testUrl.toString());
    await admin.db.execute(sql`drop schema if exists public cascade`);
    await admin.db.execute(sql`drop schema if exists drizzle cascade`);
    await admin.db.execute(sql`create schema public`);
    await runMigrations(admin.db, MIGRATIONS);
    await admin.db.execute(
      sql.raw(`do $$ begin
        create role ${APP_ROLE} login password '${APP_ROLE}';
      exception when duplicate_object then null; end $$;
      grant peopletrak_app to ${APP_ROLE};`),
    );
    await admin.pool.end();

    const appUrl = new URL(testUrl);
    appUrl.username = APP_ROLE;
    appUrl.password = APP_ROLE;
    const config: AppConfig = {
      DATABASE_URL: appUrl.toString(),
      BETTER_AUTH_SECRET: randomBytes(32).toString('base64'),
      BETTER_AUTH_URL: 'http://localhost:4200',
      WEB_ORIGINS: 'http://localhost:4200',
      PEOPLETRAK_DATA_KEY: randomBytes(32).toString('base64'),
      PORT: 0,
    };
    const { AppModule } = await import('./app.module');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideModule(ConfigModule)
      .useModule(ConfigModule.withConfig(config))
      .compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({
      bodyParser: false,
    });
    configureApp(app);
    await app.init();
    http = app.getHttpServer();
  });

  afterAll(async () => {
    await app?.close();
  });

  const origin = { Origin: 'http://localhost:4200' };

  async function signUp(email: string, name: string) {
    const res = await request(http)
      .post('/api/auth/sign-up/email')
      .set(origin)
      .send({ email, name, password: 'una-clave-larga-123' })
      .expect(200);
    const token = res.headers['set-auth-token'] as string;
    expect(token).toBeTruthy();
    return token;
  }

  /** Signs up, creates the organization and enables TOTP; returns a bearer token and the TOTP URI. */
  async function onboardAdmin(email: string, orgName: string) {
    const token = await signUp(email, 'Admin');
    const auth = { ...origin, Authorization: `Bearer ${token}` };
    await request(http)
      .post('/api/v1/organizations')
      .set(auth)
      .send({ name: orgName })
      .expect(201);

    const enable = await request(http)
      .post('/api/auth/two-factor/enable')
      .set(auth)
      .send({ password: 'una-clave-larga-123' })
      .expect(200);
    const totpURI = enable.body.totpURI as string;
    const verify = await request(http)
      .post('/api/auth/two-factor/verify-totp')
      .set(auth)
      .send({ code: totpFromUri(totpURI) })
      .expect(200);
    const newToken =
      (verify.headers['set-auth-token'] as string | undefined) ?? token;
    return {
      auth: { ...origin, Authorization: `Bearer ${newToken}` },
      totpURI,
    };
  }

  const company = {
    legalName: 'Comercial Las Brisas, S.A.',
    ruc: '155678912-2-2019',
    dv: '45',
    cssEmployerNumber: '87-654-3210',
    riskRate: '0.98',
    payFrequency: 'quincenal',
  };

  const maria = {
    firstName: 'María',
    lastName: 'González',
    idDocument: '8-812-1450',
    hireDate: '2021-03-12',
    position: 'Analista contable',
    department: 'Contabilidad',
    monthlySalary: '1850',
    bankCode: 'BANCO_GENERAL',
    bankAccountType: 'ahorros',
    bankAccount: '04-01-99-482100',
  };

  let adminA: Record<string, string>;
  let totpA: string;
  let companyA: string;

  it('rejects requests without a session', async () => {
    const res = await request(http).get('/api/v1/me').expect(401);
    expect(res.body.code).toBe('UNAUTHENTICATED');
  });

  it('signs up, creates an organization and requires MFA for administrators', async () => {
    const token = await signUp('admin@lasbrisas.test', 'Joel');
    const auth = { ...origin, Authorization: `Bearer ${token}` };

    const me = await request(http).get('/api/v1/me').set(auth).expect(200);
    expect(me.body.data.memberships).toEqual([]);
    expect(
      (await request(http).get('/api/v1/companies').set(auth).expect(403)).body
        .code,
    ).toBe('NOT_A_MEMBER');

    await request(http)
      .post('/api/v1/organizations')
      .set(auth)
      .send({ name: 'Grupo Las Brisas' })
      .expect(201);
    await request(http)
      .post('/api/v1/organizations')
      .set(auth)
      .send({ name: 'Otra' })
      .expect(409);

    const blocked = await request(http)
      .get('/api/v1/companies')
      .set(auth)
      .expect(403);
    expect(blocked.body.code).toBe('MFA_REQUIRED');

    const enable = await request(http)
      .post('/api/auth/two-factor/enable')
      .set(auth)
      .send({ password: 'una-clave-larga-123' })
      .expect(200);
    totpA = enable.body.totpURI;
    const verify = await request(http)
      .post('/api/auth/two-factor/verify-totp')
      .set(auth)
      .send({ code: totpFromUri(totpA) })
      .expect(200);
    adminA = {
      ...origin,
      Authorization: `Bearer ${verify.headers['set-auth-token'] ?? token}`,
    };

    const me2 = await request(http).get('/api/v1/me').set(adminA).expect(200);
    expect(me2.body.data.user.twoFactorEnabled).toBe(true);
    expect(me2.body.data.memberships[0]).toMatchObject({
      organizationName: 'Grupo Las Brisas',
      role: 'admin_org',
    });
    expect(me2.body.data.memberships[0].permissions).toContain(
      'colaboradores.gestionar',
    );
    await request(http).get('/api/v1/companies').set(adminA).expect(200);
  });

  it('signs in with password plus TOTP', async () => {
    const agent = request.agent(http);
    const first = await agent
      .post('/api/auth/sign-in/email')
      .set(origin)
      .send({ email: 'admin@lasbrisas.test', password: 'una-clave-larga-123' })
      .expect(200);
    expect(first.body.twoFactorRedirect).toBe(true);
    // Password alone must not yield a usable session.
    expect(first.headers['set-auth-token']).toBeUndefined();
    const cookieOnly = await request(http)
      .get('/api/v1/me')
      .set(origin)
      .set('Cookie', first.headers['set-cookie'] ?? []);
    expect(cookieOnly.status).toBe(401);

    const second = await agent
      .post('/api/auth/two-factor/verify-totp')
      .set(origin)
      .send({ code: totpFromUri(totpA) })
      .expect(200);
    const token = second.headers['set-auth-token'];
    expect(token).toBeTruthy();
    await request(http)
      .get('/api/v1/companies')
      .set({ ...origin, Authorization: `Bearer ${token}` })
      .expect(200);
  });

  it('creates a company and validates its fields', async () => {
    const bad = await request(http)
      .post('/api/v1/companies')
      .set(adminA)
      .send({ ...company, dv: 'x', riskRate: '45' })
      .expect(400);
    expect(Object.keys(bad.body.fields).sort()).toEqual(['dv', 'riskRate']);

    const res = await request(http)
      .post('/api/v1/companies')
      .set(adminA)
      .send(company)
      .expect(201);
    companyA = res.body.data.id;
    expect(res.body.data).toMatchObject({
      legalName: company.legalName,
      payFrequency: 'quincenal',
    });
    await request(http)
      .post('/api/v1/companies')
      .set(adminA)
      .send(company)
      .expect(409);
  });

  it('creates employees with encrypted, masked documents', async () => {
    const res = await request(http)
      .post(`/api/v1/companies/${companyA}/employees`)
      .set(adminA)
      .send(maria)
      .expect(201);
    expect(res.body.data).toMatchObject({
      firstName: 'María',
      idDocument: '•••1450',
      monthlySalary: '1850.00',
      hasBankAccount: true,
    });

    await request(http)
      .post(`/api/v1/companies/${companyA}/employees`)
      .set(adminA)
      .send({ ...maria, idDocument: '08-0812-1450' })
      .expect(409);

    const invalid = await request(http)
      .post(`/api/v1/companies/${companyA}/employees`)
      .set(adminA)
      .send({ ...maria, idDocument: '8-1234' })
      .expect(400);
    expect(invalid.body.fields.idDocument).toMatch(/8-123-4567/);

    for (const e of [
      {
        firstName: 'Carlos',
        lastName: 'Pérez',
        idDocument: '8-765-3310',
        department: 'Ventas',
        monthlySalary: '950',
      },
      {
        firstName: 'Jorge',
        lastName: 'Him',
        idDocument: '3-731-882',
        department: 'Ventas',
        monthlySalary: '950',
      },
    ]) {
      await request(http)
        .post(`/api/v1/companies/${companyA}/employees`)
        .set(adminA)
        .send({
          ...maria,
          ...e,
          position: 'Vendedor',
          ...(e.firstName === 'Jorge'
            ? {
                bankAccount: undefined,
                bankCode: undefined,
                bankAccountType: undefined,
              }
            : {}),
        })
        .expect(201);
    }
  });

  it('lists employees with pagination, facets and filters', async () => {
    const res = await request(http)
      .get(`/api/v1/companies/${companyA}/employees`)
      .query({ pageSize: 2 })
      .set(adminA)
      .expect(200);
    expect(res.body.data.map((e: { lastName: string }) => e.lastName)).toEqual([
      'González',
      'Him',
    ]);
    expect(res.body.meta).toMatchObject({
      page: 1,
      pageSize: 2,
      total: 3,
      counts: { todos: 3, activos: 3, inactivos: 0, incompletos: 1 },
      departments: ['Contabilidad', 'Ventas'],
    });
    expect(JSON.stringify(res.body)).not.toContain('8-812-1450');
    expect(res.body.data[0]).toMatchObject({
      firstName: 'María',
      idDocument: '•••1450',
      monthlySalary: '1850.00',
    });

    const incompletos = await request(http)
      .get(`/api/v1/companies/${companyA}/employees`)
      .query({ status: 'incompletos' })
      .set(adminA)
      .expect(200);
    expect(
      incompletos.body.data.map((e: { firstName: string }) => e.firstName),
    ).toEqual(['Jorge']);

    const byCedula = await request(http)
      .get(`/api/v1/companies/${companyA}/employees`)
      .query({ q: '8-765-3310' })
      .set(adminA)
      .expect(200);
    expect(
      byCedula.body.data.map((e: { firstName: string }) => e.firstName),
    ).toEqual(['Carlos']);

    const byName = await request(http)
      .get(`/api/v1/companies/${companyA}/employees`)
      .query({ q: 'gonz', department: 'Contabilidad' })
      .set(adminA)
      .expect(200);
    expect(byName.body.data).toHaveLength(1);
  });

  it('isolates tenants', async () => {
    const { auth: adminB } = await onboardAdmin(
      'admin@otra.test',
      'Otra Empresa',
    );

    const asB = await request(http)
      .get(`/api/v1/companies/${companyA}/employees`)
      .set(adminB)
      .expect(404);
    expect(asB.body.code).toBe('COMPANY_NOT_FOUND');
    await request(http)
      .post(`/api/v1/companies/${companyA}/employees`)
      .set(adminB)
      .send({ ...maria, idDocument: '8-1-1' })
      .expect(404);

    const me = await request(http).get('/api/v1/me').set(adminA).expect(200);
    const orgA = me.body.data.memberships[0].organizationId;
    const forged = await request(http)
      .get('/api/v1/companies')
      .set({ ...adminB, 'X-Organization-Id': orgA })
      .expect(403);
    expect(forged.body.code).toBe('NOT_A_MEMBER');
    expect(
      (await request(http).get('/api/v1/companies').set(adminB).expect(200))
        .body.data,
    ).toEqual([]);
  });

  it('revokes sessions on sign-out', async () => {
    await request(http)
      .post('/api/auth/sign-out')
      .set(adminA)
      .send({})
      .expect(200);
    await request(http).get('/api/v1/me').set(adminA).expect(401);
  });
});
