/**
 * Company and organization settings end to end (FRD-02, FR-EMP-06..09,
 * FR-ORG-01/02). Runs only when TEST_DATABASE_URL is set (superuser), on its
 * own `<name>_companies` database.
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

const BRISAS = {
  legalName: 'Comercial Las Brisas, S.A.',
  ruc: '155678912-2-2019',
  dv: '45',
  cssEmployerNumber: '87-654-3210',
  economicActivity: 'Comercio al por menor',
  riskRate: '0.98',
  payFrequency: 'quincenal',
  address: 'Vía España, Panamá',
  phone: '+507 300-1000',
  contactEmail: 'rrhh@brisas.test',
};

describe.skipIf(!base)('company and organization settings (e2e)', () => {
  let e2e: E2eApp;
  let http: App;
  let admin: Record<string, string>;
  let rrhh: Record<string, string>;
  let brisas: string;
  let puerto: string;

  beforeAll(async () => {
    e2e = await startE2eApp(base as string, 'companies');
    http = e2e.http;
    admin = await onboardAdmin(http, 'admin@empresas.test', 'Grupo Brisas');
    brisas = (
      await request(http)
        .post('/api/v1/companies')
        .set(admin)
        .send({
          ...BRISAS,
          bankCode: 'BANCO_GENERAL',
          bankAccountType: 'corriente',
          bankAccount: '03-72-01-123456-7',
        })
        .expect(201)
    ).body.data.id;
    puerto = (
      await request(http)
        .post('/api/v1/companies')
        .set(admin)
        .send({
          ...BRISAS,
          legalName: 'Ferretería El Puerto, S.A.',
          ruc: '155600001-2-2018',
          dv: '12',
        })
        .expect(201)
    ).body.data.id;
    rrhh = await addMember(http, admin, 'rrhh@empresas.test', 'rrhh', [brisas]);
  });

  afterAll(async () => {
    await e2e?.app.close();
  });

  const get = (path: string, auth: Record<string, string>) =>
    request(http).get(`/api/v1${path}`).set(auth);
  const patch = (path: string, auth: Record<string, string>, body: object) =>
    request(http).patch(`/api/v1${path}`).set(auth).send(body);

  it('shows a company with its account masked and its counts (FR-EMP-06)', async () => {
    const res = await get(`/companies/${brisas}`, rrhh).expect(200);
    expect(res.body.data).toMatchObject({
      ...BRISAS,
      bankCode: 'BANCO_GENERAL',
      bankAccountType: 'corriente',
      bankAccount: '•••4567',
      activeEmployeeCount: 0,
      payrollRunCount: 0,
    });
    expect(JSON.stringify(res.body)).not.toContain('123456');

    // RR. HH. limited to one company does not reach the other.
    const hidden = await get(`/companies/${puerto}`, rrhh).expect(404);
    expect(hidden.body.code).toBe('COMPANY_NOT_FOUND');
    const other = await onboardAdmin(http, 'admin@otra-emp.test', 'Otra');
    await get(`/companies/${brisas}`, other).expect(404);
  });

  it('edits a company: only administrators, with the same checks as creating (FR-EMP-07)', async () => {
    await patch(`/companies/${brisas}`, rrhh, BRISAS).expect(403);

    const invalid = await patch(`/companies/${brisas}`, admin, {
      ...BRISAS,
      dv: '123',
      bankCode: 'BANCO_GENERAL',
    }).expect(400);
    expect(invalid.body.fields).toEqual({
      dv: 'El DV tiene 1 o 2 dígitos.',
      bankAccountType: 'Elige el tipo de cuenta.',
    });
    const repeated = await patch(`/companies/${puerto}`, admin, {
      ...BRISAS,
    }).expect(409);
    expect(repeated.body.code).toBe('COMPANY_EXISTS');

    // Empty optional fields are cleared; an empty account keeps the stored one.
    const res = await patch(`/companies/${brisas}`, admin, {
      ...BRISAS,
      legalName: 'Comercial Las Brisas Panamá, S.A.',
      riskRate: '2.10',
      phone: '',
      bankCode: 'BANISTMO',
      bankAccountType: 'ahorros',
      bankAccount: '',
    }).expect(200);
    expect(res.body.data).toMatchObject({
      legalName: 'Comercial Las Brisas Panamá, S.A.',
      riskRate: '2.10',
      phone: null,
      bankCode: 'BANISTMO',
      bankAccountType: 'ahorros',
      bankAccount: '•••4567',
    });

    const newAccount = await patch(`/companies/${brisas}`, admin, {
      ...BRISAS,
      bankCode: 'BANISTMO',
      bankAccountType: 'ahorros',
      bankAccount: '0101-9988-77',
    }).expect(200);
    expect(newAccount.body.data.bankAccount).toBe('•••8877');
    const badAccount = await patch(`/companies/${brisas}`, admin, {
      ...BRISAS,
      bankCode: 'BANISTMO',
      bankAccountType: 'ahorros',
      bankAccount: '12',
    }).expect(400);
    expect(badAccount.body.fields.bankAccount).toBe(
      'La cuenta tiene de 6 a 20 dígitos.',
    );

    // No bank removes the account.
    const removed = await patch(`/companies/${brisas}`, admin, BRISAS).expect(
      200,
    );
    expect(removed.body.data).toMatchObject({
      bankCode: null,
      bankAccountType: null,
      bankAccount: null,
    });
    const needsNumber = await patch(`/companies/${brisas}`, admin, {
      ...BRISAS,
      bankCode: 'BANISTMO',
      bankAccountType: 'ahorros',
    }).expect(400);
    expect(needsNumber.body.fields.bankAccount).toBe(
      'Escribe el número de cuenta.',
    );
  });

  it('fixes the pay frequency once the company has a payroll run (FR-EMP-08)', async () => {
    await patch(`/companies/${puerto}`, admin, {
      ...BRISAS,
      legalName: 'Ferretería El Puerto, S.A.',
      ruc: '155600001-2-2018',
      dv: '12',
      payFrequency: 'mensual',
    }).expect(200);
    await request(http)
      .post(`/api/v1/companies/${puerto}/payroll-runs`)
      .set(admin)
      .send({ periodStart: '2026-12-01', payDate: '2026-12-31' })
      .expect(201);
    const res = await patch(`/companies/${puerto}`, admin, {
      ...BRISAS,
      legalName: 'Ferretería El Puerto, S.A.',
      ruc: '155600001-2-2018',
      dv: '12',
      payFrequency: 'quincenal',
    }).expect(409);
    expect(res.body.code).toBe('PAY_FREQUENCY_LOCKED');
    expect(res.body.fields.payFrequency).toBe(
      'No se puede cambiar: la empresa ya tiene planillas.',
    );
    const detail = await get(`/companies/${puerto}`, admin).expect(200);
    expect(detail.body.data).toMatchObject({
      payFrequency: 'mensual',
      payrollRunCount: 1,
    });
  });

  it('fixes the RUC and DV once the company has an approved run (FR-EMP-10)', async () => {
    const puertoBody = {
      ...BRISAS,
      legalName: 'Ferretería El Puerto, S.A.',
      ruc: '155600001-2-2018',
      dv: '12',
      payFrequency: 'mensual',
    };
    // A draft run does not fix the RUC: a typo is still corrected.
    await patch(`/companies/${puerto}`, admin, {
      ...puertoBody,
      ruc: '155600001-2-2019',
    }).expect(200);
    await patch(`/companies/${puerto}`, admin, puertoBody).expect(200);

    const db = createDb(e2e.adminUrl);
    try {
      // The run guard allows only the regular path to approval.
      for (const status of ['calculada', 'en_revision', 'aprobada'])
        await db.db.execute(
          sql`update payroll_runs set status = ${status} where company_id = ${puerto}`,
        );
    } finally {
      await db.pool.end();
    }
    const detail = await get(`/companies/${puerto}`, admin).expect(200);
    expect(detail.body.data.approvedRunCount).toBe(1);

    const res = await patch(`/companies/${puerto}`, admin, {
      ...puertoBody,
      ruc: '155600001-2-2019',
    }).expect(409);
    expect(res.body.code).toBe('RUC_LOCKED');
    expect(res.body.fields).toEqual({
      ruc: 'No se puede cambiar: la empresa ya tiene planillas aprobadas.',
    });
    // Everything else stays editable.
    await patch(`/companies/${puerto}`, admin, {
      ...puertoBody,
      phone: '+507 300-0000',
    }).expect(200);
  });

  it('renames the organization, administrators only (FR-ORG-01/02)', async () => {
    await get('/organization', rrhh).expect(403);
    const org = await get('/organization', admin).expect(200);
    expect(org.body.data).toMatchObject({
      name: 'Grupo Brisas',
      companyCount: 2,
      memberCount: 2,
    });
    const empty = await patch('/organization', admin, { name: ' ' }).expect(
      400,
    );
    expect(empty.body.fields.name).toBe(
      'Escribe el nombre de la organización.',
    );

    const res = await patch('/organization', admin, {
      name: '  Grupo Brisas Panamá ',
    }).expect(200);
    expect(res.body.data.name).toBe('Grupo Brisas Panamá');
    const me = await get('/me', rrhh).expect(200);
    expect(JSON.stringify(me.body.data)).toContain('Grupo Brisas Panamá');
  });

  it('records every change in the audit log, without account numbers', async () => {
    const db = createDb(e2e.adminUrl);
    try {
      let rows: { action: string; before: unknown; after: unknown }[] = [];
      for (let i = 0; i < 20; i++) {
        rows = (
          await db.db.execute<{
            action: string;
            before: unknown;
            after: unknown;
          }>(
            sql`select action, before, after from audit_log where action in ('company.create', 'company.update', 'organization.update') order by id`,
          )
        ).rows;
        if (rows.some((r) => r.action === 'organization.update')) break;
        await new Promise((r) => setTimeout(r, 100));
      }
      const actions = rows.map((r) => r.action);
      expect(actions.filter((a) => a === 'company.update').length).toBe(7);
      expect(actions).toContain('organization.update');
      expect(JSON.stringify(rows)).not.toMatch(/123456|01019988/);
      const rename = rows.find((r) => r.action === 'organization.update');
      expect(rename).toMatchObject({
        before: { name: 'Grupo Brisas' },
        after: { name: 'Grupo Brisas Panamá' },
      });
    } finally {
      await db.pool.end();
    }
  });
});
