/**
 * Archiving a company end to end (FR-EMP-13, #28): only without active
 * employees and with every run paid; then read-only, in the API and in the
 * database. Runs only when TEST_DATABASE_URL is set.
 */
import { createDb } from '@peopletrak/db';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import type { App } from 'supertest/types';
import {
  addMember,
  type E2eApp,
  onboardAdmin,
  startE2eApp,
} from '../app/e2e.testing';

const base = process.env['TEST_DATABASE_URL'];

const COMPANY = {
  legalName: 'Comercial Las Brisas, S.A.',
  ruc: '155678912-2-2019',
  dv: '45',
  cssEmployerNumber: '87-654-3210',
  riskRate: '0.98',
  payFrequency: 'quincenal',
};

describe.skipIf(!base)('archiving a company (e2e)', () => {
  let e2e: E2eApp;
  let http: App;
  let admin: Record<string, string>;
  let consulta: Record<string, string>;
  let company: string;
  let ana: string;
  let run: string;

  /** SQL as the superuser, for what the app can't do yet (liquidar, pagar). */
  async function asAdmin(
    fn: (db: ReturnType<typeof createDb>['db']) => Promise<unknown>,
  ) {
    const db = createDb(e2e.adminUrl);
    try {
      return await fn(db.db);
    } finally {
      await db.pool.end();
    }
  }

  beforeAll(async () => {
    e2e = await startE2eApp(base as string, 'archive');
    http = e2e.http;
    admin = await onboardAdmin(http, 'admin@archivo.test', 'Grupo Brisas');
    company = (
      await request(http)
        .post('/api/v1/companies')
        .set(admin)
        .send(COMPANY)
        .expect(201)
    ).body.data.id;
    ana = (
      await request(http)
        .post(`/api/v1/companies/${company}/employees`)
        .set(admin)
        .send({
          firstName: 'Ana',
          lastName: 'Batista',
          idDocument: '8-700-1001',
          hireDate: '2024-01-15',
          position: 'Bodeguera',
          monthlySalary: '1300',
        })
        .expect(201)
    ).body.data.id;
    run = (
      await request(http)
        .post(`/api/v1/companies/${company}/payroll-runs`)
        .set(admin)
        .send({ periodStart: '2027-01-01', payDate: '2027-01-15' })
        .expect(201)
    ).body.data.id;
    consulta = await addMember(
      http,
      admin,
      'consulta@archivo.test',
      'consulta',
      [company],
    );
  });

  afterAll(async () => {
    await e2e?.app.close();
  });

  const archive = (auth: Record<string, string>) =>
    request(http).post(`/api/v1/companies/${company}/archive`).set(auth);

  it('archives only without active employees and with every run paid (FR-EMP-13)', async () => {
    await archive(consulta).expect(403);

    const busy = await archive(admin).expect(409);
    expect(busy.body).toEqual({
      code: 'COMPANY_HAS_ACTIVE_EMPLOYEES',
      message:
        'La empresa tiene 1 colaborador activo: liquídalos o trasládalos antes de archivarla.',
    });

    await asAdmin((db) =>
      db.execute(
        sql`update employees set status = 'inactivo' where id = ${ana}`,
      ),
    );
    const open = await archive(admin).expect(409);
    expect(open.body).toEqual({
      code: 'COMPANY_HAS_OPEN_RUNS',
      message:
        'La empresa tiene 1 planilla sin pagar: págalas o elimínalas antes de archivarla.',
    });

    // The run guard allows only the regular path to payment.
    await asAdmin(async (db) => {
      for (const status of ['calculada', 'en_revision', 'aprobada'])
        await db.execute(
          sql`update payroll_runs set status = ${status} where id = ${run}`,
        );
      await db.execute(
        sql`update payroll_runs set status = 'pagada', paid_at = now() where id = ${run}`,
      );
    });
    const done = await archive(admin).expect(200);
    expect(done.body.data).toMatchObject({
      activeEmployeeCount: 0,
      unpaidRunCount: 0,
    });
    const archivedAt = done.body.data.archivedAt as string;
    expect(Date.parse(archivedAt)).not.toBeNaN();

    // Archiving again changes nothing.
    const again = await archive(admin).expect(200);
    expect(again.body.data.archivedAt).toBe(archivedAt);

    const list = await request(http).get('/api/v1/companies').set(consulta);
    expect(list.body.data).toEqual([
      expect.objectContaining({ id: company, archivedAt }),
    ]);
  });

  it('keeps everything readable and refuses every change (409 COMPANY_ARCHIVED)', async () => {
    const get = (path: string) =>
      request(http).get(`/api/v1${path}`).set(consulta).expect(200);
    await get(`/companies/${company}`);
    await get(`/companies/${company}/employees`);
    await get(`/companies/${company}/employees/${ana}`);
    await get(`/companies/${company}/payroll-runs`);
    await get(`/payroll-runs/${run}`);

    const refused = [
      request(http)
        .patch(`/api/v1/companies/${company}`)
        .set(admin)
        .send({ ...COMPANY, phone: '+507 300-1000' }),
      request(http)
        .post(`/api/v1/companies/${company}/employees`)
        .set(admin)
        .send({
          firstName: 'Luisa',
          lastName: 'Castillo',
          idDocument: '8-700-1002',
          hireDate: '2026-12-01',
          position: 'Cajera',
          monthlySalary: '900',
        }),
      request(http)
        .post(`/api/v1/companies/${company}/payroll-runs`)
        .set(admin)
        .send({ periodStart: '2027-01-16', payDate: '2027-01-31' }),
      request(http)
        .post(`/api/v1/companies/${company}/logo`)
        .set(admin)
        .attach(
          'logo',
          Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]),
          'logo.png',
        ),
    ];
    for (const req of refused) {
      const res = await req.expect(409);
      expect(res.body).toEqual({
        code: 'COMPANY_ARCHIVED',
        message:
          'La empresa está archivada: solo se puede consultar. Reactívala para hacer cambios.',
      });
    }
    // The logo was refused before reaching the bucket.
    expect(e2e.storage?.objects.size).toBe(0);
  });

  it('is enforced by the database too', async () => {
    const attempt = (statement: ReturnType<typeof sql>) =>
      asAdmin((db) => db.execute(statement)).then(
        () => 'saved',
        (err: { cause?: { message?: string }; message?: string }) =>
          err.cause?.message ?? err.message,
      );
    expect(
      await attempt(
        sql`update employees set position = 'Gerente' where id = ${ana}`,
      ),
    ).toBe('COMPANY_ARCHIVED');
    expect(
      await attempt(
        sql`update employee_salary_history set monthly_salary = 2000 where employee_id = ${ana}`,
      ),
    ).toBe('COMPANY_ARCHIVED');
    expect(
      // Before the run's own guard, which would refuse it as paid.
      await attempt(
        sql`update payroll_runs set pay_date = pay_date where id = ${run}`,
      ),
    ).toBe('COMPANY_ARCHIVED');
    expect(
      await attempt(
        sql`update companies set phone = '+507 1' where id = ${company}`,
      ),
    ).toBe('COMPANY_ARCHIVED');
    expect(
      await attempt(sql`delete from companies where id = ${company}`),
    ).toBe('COMPANY_ARCHIVED');
  });

  it('reactivates the company, and audits both changes', async () => {
    await request(http)
      .post(`/api/v1/companies/${company}/unarchive`)
      .set(consulta)
      .expect(403);
    const back = await request(http)
      .post(`/api/v1/companies/${company}/unarchive`)
      .set(admin)
      .expect(200);
    expect(back.body.data.archivedAt).toBeNull();
    await request(http)
      .patch(`/api/v1/companies/${company}`)
      .set(admin)
      .send({ ...COMPANY, phone: '+507 300-1000' })
      .expect(200);
    // Reactivating an active company changes nothing.
    await request(http)
      .post(`/api/v1/companies/${company}/unarchive`)
      .set(admin)
      .expect(200);

    // The database also refuses to archive with active employees.
    const refused = await asAdmin(async (db) => {
      await db.execute(
        sql`update employees set status = 'activo' where id = ${ana}`,
      );
      return db
        .execute(
          sql`update companies set archived_at = now() where id = ${company}`,
        )
        .then(
          () => 'saved',
          (err: { cause?: { message?: string } }) => err.cause?.message,
        );
    });
    expect(refused).toBe('COMPANY_HAS_ACTIVE_EMPLOYEES');

    let actions: string[] = [];
    for (let i = 0; i < 20; i++) {
      actions = (await asAdmin((db) =>
        db
          .execute<{ action: string }>(
            sql`select action from audit_log where action like 'company.%archive' order by id`,
          )
          .then((r) => r.rows.map((x) => x.action)),
      )) as string[];
      if (actions.length >= 2) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    expect(actions).toEqual(['company.archive', 'company.unarchive']);
  });
});
