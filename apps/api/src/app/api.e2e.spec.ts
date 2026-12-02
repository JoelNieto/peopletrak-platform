/**
 * End-to-end API tests over HTTP against a real PostgreSQL: sign-up, bearer
 * sessions, MFA enforcement, tenant isolation, companies and employees.
 *
 * Runs only when TEST_DATABASE_URL is set (superuser). Uses its own database,
 * `<name>_api`, so it can run in parallel with the packages/db suite.
 */
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { prepareTestDatabase } from '@peopletrak/db';
import { createHmac, randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import ExcelJS from 'exceljs';
import request from 'supertest';
import type { App } from 'supertest/types';
import { ConfigModule } from './config.module';
import { configureApp } from './bootstrap';
import { IMPORT_COLUMNS } from '../employees/import/columns';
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

  /** Emails "sent" through the stubbed Resend API. */
  const sentEmails: {
    to: string[];
    subject: string;
    html: string;
    text: string;
  }[] = [];

  beforeAll(async () => {
    const realFetch = globalThis.fetch;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url =
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.href
            : input.url;
      if (url.startsWith('https://api.resend.com/')) {
        sentEmails.push(JSON.parse(String(init?.body)));
        return Response.json({ id: `em_${sentEmails.length}` });
      }
      return realFetch(input, init);
    });
    const test = await prepareTestDatabase(base as string, {
      database: `${new URL(base as string).pathname.slice(1)}_api`,
      appRole: APP_ROLE,
      migrationsFolder: MIGRATIONS,
    });
    const config: AppConfig = {
      DATABASE_URL: test.appUrl,
      BETTER_AUTH_SECRET: randomBytes(32).toString('base64'),
      BETTER_AUTH_URL: 'http://localhost:4200',
      WEB_ORIGINS: 'http://localhost:4200',
      PEOPLETRAK_DATA_KEY: randomBytes(32).toString('base64'),
      PORT: 0,
      AUTH_RATE_LIMIT: false,
      RESEND_API_KEY: 're_test_key',
      EMAIL_FROM: 'Peopletrak <notificaciones@peopletrak.test>',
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

  describe('Excel import', () => {
    const headers = IMPORT_COLUMNS.map((c) => c.label);
    async function xlsx(
      rows: Record<string, string | number | Date>[],
    ): Promise<Buffer> {
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet('Colaboradores');
      ws.addRow(headers);
      for (const r of rows)
        ws.addRow(IMPORT_COLUMNS.map((c) => r[c.field] ?? null));
      return Buffer.from(await wb.xlsx.writeBuffer());
    }
    const person = (overrides: Record<string, string | number | Date>) => ({
      firstName: 'Ana',
      lastName: 'Ruiz',
      idDocument: '8-100-1',
      hireDate: new Date(Date.UTC(2024, 0, 15)),
      position: 'Cajera',
      department: 'Ventas',
      monthlySalary: 800,
      bankCode: 'Banistmo',
      bankAccountType: 'Ahorros',
      bankAccount: '0100200300',
      ...overrides,
    });
    let file: Buffer;

    it('serves the template as an .xlsx download', async () => {
      const res = await request(http)
        .get(`/api/v1/companies/${companyA}/employees/import/template`)
        .set(adminA)
        .buffer(true)
        .parse((r, cb) => {
          const chunks: Buffer[] = [];
          r.on('data', (c: Buffer) => chunks.push(c));
          r.on('end', () => cb(null, Buffer.concat(chunks)));
        })
        .expect(200);
      expect(res.headers['content-type']).toContain('spreadsheetml');
      expect(res.headers['content-disposition']).toContain(
        'plantilla-colaboradores',
      );
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(res.body as ArrayBuffer);
      expect(wb.worksheets.map((w) => w.name)).toEqual([
        'Colaboradores',
        'Instrucciones',
      ]);
    });

    it('previews: valid rows, row errors, duplicates and warnings, without saving', async () => {
      file = await xlsx([
        person({ firstName: 'Ana', idDocument: '8-100-1' }),
        person({
          firstName: 'Beto',
          idDocument: '8-100-2',
          bankCode: '',
          bankAccountType: '',
          bankAccount: '',
        }),
        person({ firstName: 'Kathia', idDocument: '8-1234' }),
        person({ firstName: 'Luis', idDocument: '8-100-1' }),
        person({
          firstName: 'María',
          lastName: 'González',
          idDocument: '8-812-1450',
        }),
        person({
          firstName: 'Nora',
          idDocument: '8-100-3',
          hireDate: '31/02/2024',
        }),
        person({
          firstName: 'Omar',
          idDocument: '8-100-4',
          bankCode: 'Banco Inventado',
        }),
        person({
          firstName: 'Pía',
          idDocument: '8-100-5',
          monthlySalary: 'B/. 1,250.50',
        }),
      ]);
      const res = await request(http)
        .post(`/api/v1/companies/${companyA}/employees/import/preview`)
        .set(adminA)
        .attach('file', file, 'colaboradores.xlsx')
        .expect(201);
      const data = res.body.data;
      expect(data).toMatchObject({
        totalRows: 8,
        validRows: 3,
        totalMonthlySalary: '2850.50',
      });
      expect(
        data.errors.map((e: { row: number; field: string }) => [
          e.row,
          e.field,
        ]),
      ).toEqual([
        [4, 'Cédula o pasaporte'],
        [5, 'Cédula o pasaporte'],
        [6, 'Cédula o pasaporte'],
        [7, 'Fecha de ingreso'],
        [8, 'Banco'],
      ]);
      expect(data.errors[1].message).toBe('Repite el documento de la fila 2.');
      expect(data.errors[2].message).toBe(
        'Ya existe un colaborador activo con este documento.',
      );
      expect(data.warnings).toEqual([
        expect.objectContaining({
          row: 3,
          name: 'Beto Ruiz',
          field: 'Número de cuenta',
        }),
      ]);

      const list = await request(http)
        .get(`/api/v1/companies/${companyA}/employees`)
        .set(adminA)
        .expect(200);
      expect(list.body.meta.total).toBe(3);
    });

    it('imports the valid rows and skips the rest', async () => {
      const res = await request(http)
        .post(`/api/v1/companies/${companyA}/employees/import`)
        .set(adminA)
        .attach('file', file, 'colaboradores.xlsx')
        .expect(201);
      expect(res.body.data).toMatchObject({ imported: 3, validRows: 3 });

      const list = await request(http)
        .get(`/api/v1/companies/${companyA}/employees`)
        .query({ q: 'Pía' })
        .set(adminA)
        .expect(200);
      expect(list.body.data[0]).toMatchObject({
        idDocument: '•••1005',
        monthlySalary: '1250.50',
        hasBankAccount: true,
      });

      const again = await request(http)
        .post(`/api/v1/companies/${companyA}/employees/import`)
        .set(adminA)
        .attach('file', file, 'colaboradores.xlsx')
        .expect(201);
      expect(again.body.data.imported).toBe(0);
    });

    it('accepts CSV and explains unreadable files', async () => {
      const csv =
        'Nombre;Apellido;Cédula;Fecha de ingreso;Cargo;Salario mensual\nRita;Mora;8-100-9;02/01/2025;Chofer;"900,00"\n';
      const res = await request(http)
        .post(`/api/v1/companies/${companyA}/employees/import/preview`)
        .set(adminA)
        .attach('file', Buffer.from(csv), 'lista.csv')
        .expect(201);
      // Decimal comma, as a Spanish-locale Excel writes it: 900,00 is 900.00, not 90,000.
      expect(res.body.data).toMatchObject({
        validRows: 1,
        errors: [],
        totalMonthlySalary: '900.00',
      });

      const missing = await request(http)
        .post(`/api/v1/companies/${companyA}/employees/import/preview`)
        .set(adminA)
        .attach('file', Buffer.from('Nombre,Apellido\nA,B\n'), 'x.csv')
        .expect(400);
      expect(missing.body.code).toBe('IMPORT_UNREADABLE');
      await request(http)
        .post(`/api/v1/companies/${companyA}/employees/import/preview`)
        .set(adminA)
        .expect(400);
    });
  });

  describe('invitations and members', () => {
    let link: string;
    let rrhh: Record<string, string>;

    it('invites by link, shows a public preview and blocks duplicates', async () => {
      const bad = await request(http)
        .post('/api/v1/invitations')
        .set(adminA)
        .send({ email: 'no-es-correo', role: 'jefe' })
        .expect(400);
      expect(Object.keys(bad.body.fields).sort()).toEqual(['email', 'role']);

      const res = await request(http)
        .post('/api/v1/invitations')
        .set(adminA)
        .send({
          email: 'Ana@LasBrisas.test',
          role: 'rrhh',
          companyIds: [companyA],
        })
        .expect(201);
      expect(res.body.data).toMatchObject({
        email: 'ana@lasbrisas.test',
        role: 'rrhh',
        status: 'pendiente',
      });
      link = res.body.data.url;
      expect(res.body.data.emailSent).toBe(true);
      const email = sentEmails.at(-1);
      expect(email).toMatchObject({ to: ['ana@lasbrisas.test'] });
      expect(email?.subject).toBe(
        'Joel te invitó a Grupo Las Brisas en Peopletrak',
      );
      expect(email?.html).toContain(`href="${link}"`);
      expect(email?.text).toContain(link);
      expect(link).toMatch(/^http:\/\/localhost:4200\/invitacion\/[\w-]{40,}$/);

      await request(http)
        .post('/api/v1/invitations')
        .set(adminA)
        .send({ email: 'ana@lasbrisas.test', role: 'consulta' })
        .expect(409);
      await request(http)
        .post('/api/v1/invitations')
        .set(adminA)
        .send({ email: 'admin@lasbrisas.test', role: 'rrhh' })
        .expect(409);

      const token = link.split('/').pop() as string;
      const preview = await request(http)
        .get(`/api/v1/invitations/preview/${token}`)
        .expect(200);
      expect(preview.body.data).toMatchObject({
        organizationName: 'Grupo Las Brisas',
        email: 'ana@lasbrisas.test',
        role: 'rrhh',
        status: 'pendiente',
      });
      await request(http)
        .get('/api/v1/invitations/preview/no-existe-este-token-de-invitacion')
        .expect(404);

      const list = await request(http)
        .get('/api/v1/invitations')
        .set(adminA)
        .expect(200);
      expect(list.body.data[0]).toMatchObject({
        email: 'ana@lasbrisas.test',
        status: 'pendiente',
      });
      expect(JSON.stringify(list.body)).not.toContain(token);
    });

    it('accepts only for the invited email, once', async () => {
      const token = link.split('/').pop() as string;
      const other = await signUp('intruso@otra.test', 'Intruso');
      const mismatch = await request(http)
        .post('/api/v1/invitations/accept')
        .set({ ...origin, Authorization: `Bearer ${other}` })
        .send({ token })
        .expect(409);
      expect(mismatch.body.code).toBe('INVITATION_EMAIL_MISMATCH');

      const ana = await signUp('ana@lasbrisas.test', 'Ana Rodríguez');
      rrhh = { ...origin, Authorization: `Bearer ${ana}` };
      await request(http)
        .post('/api/v1/invitations/accept')
        .set(rrhh)
        .send({ token })
        .expect(201);
      const again = await request(http)
        .post('/api/v1/invitations/accept')
        .set(rrhh)
        .send({ token })
        .expect(409);
      expect(again.body.code).toBe('INVITATION_USED');

      const me = await request(http).get('/api/v1/me').set(rrhh).expect(200);
      expect(me.body.data.memberships[0]).toMatchObject({
        role: 'rrhh',
        companyIds: [companyA],
      });
    });

    it('applies the invited role: RR. HH. works without MFA but cannot manage users', async () => {
      const list = await request(http)
        .get(`/api/v1/companies/${companyA}/employees`)
        .set(rrhh)
        .expect(200);
      expect(list.body.meta.total).toBeGreaterThanOrEqual(3);
      const forbidden = await request(http)
        .get('/api/v1/members')
        .set(rrhh)
        .expect(403);
      expect(forbidden.body.code).toBe('FORBIDDEN');
    });

    it('lets administrators change roles but never remove the last administrator', async () => {
      const members = await request(http)
        .get('/api/v1/members')
        .set(adminA)
        .expect(200);
      const byEmail = Object.fromEntries(
        members.body.data.map((m: { email: string; userId: string }) => [
          m.email,
          m.userId,
        ]),
      );
      expect(Object.keys(byEmail).sort()).toEqual([
        'admin@lasbrisas.test',
        'ana@lasbrisas.test',
      ]);

      const last = await request(http)
        .patch(`/api/v1/members/${byEmail['admin@lasbrisas.test']}`)
        .set(adminA)
        .send({ role: 'rrhh' })
        .expect(409);
      expect(last.body.code).toBe('LAST_ADMIN');
      await request(http)
        .delete(`/api/v1/members/${byEmail['admin@lasbrisas.test']}`)
        .set(adminA)
        .expect(409);

      await request(http)
        .patch(`/api/v1/members/${byEmail['ana@lasbrisas.test']}`)
        .set(adminA)
        .send({ role: 'consulta', companyIds: null })
        .expect(200);
      await request(http)
        .post(`/api/v1/companies/${companyA}/employees`)
        .set(rrhh)
        .send({ ...maria, idDocument: '8-2-2' })
        .expect(403);

      await request(http)
        .delete(`/api/v1/members/${byEmail['ana@lasbrisas.test']}`)
        .set(adminA)
        .expect(204);
      expect(
        (await request(http).get('/api/v1/companies').set(rrhh).expect(403))
          .body.code,
      ).toBe('NOT_A_MEMBER');
    });

    it('revokes pending invitations', async () => {
      const res = await request(http)
        .post('/api/v1/invitations')
        .set(adminA)
        .send({ email: 'luis@lasbrisas.test', role: 'consulta' })
        .expect(201);
      const firstToken = (res.body.data.url as string).split('/').pop();
      const resent = await request(http)
        .post(`/api/v1/invitations/${res.body.data.id}/resend`)
        .set(adminA)
        .expect(201);
      expect(resent.body.data).toMatchObject({
        email: 'luis@lasbrisas.test',
        emailSent: true,
      });
      expect(resent.body.data.url).not.toBe(res.body.data.url);
      expect(sentEmails.at(-1)?.text).toContain(resent.body.data.url);
      await request(http)
        .get(`/api/v1/invitations/preview/${firstToken}`)
        .expect(404);
      res.body.data.url = resent.body.data.url;
      await request(http)
        .delete(`/api/v1/invitations/${res.body.data.id}`)
        .set(adminA)
        .expect(204);
      await request(http)
        .delete(`/api/v1/invitations/${res.body.data.id}`)
        .set(adminA)
        .expect(404);
      const token = (res.body.data.url as string).split('/').pop();
      const preview = await request(http)
        .get(`/api/v1/invitations/preview/${token}`)
        .expect(200);
      expect(preview.body.data.status).toBe('revocada');
    });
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
