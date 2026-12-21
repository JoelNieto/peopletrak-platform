/**
 * Employee profile end to end (FRD-02): read one employee masked, reveal the
 * full cédula and account with an audit entry, and edit the employee's data.
 * Runs only when TEST_DATABASE_URL is set (superuser), on its own
 * `<name>_profile` database.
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

describe.skipIf(!base)('employee profile (e2e)', () => {
  let e2e: E2eApp;
  let http: App;
  let admin: Record<string, string>;
  let rrhh: Record<string, string>;
  let consulta: Record<string, string>;
  let companyId: string;
  let otherCompanyId: string;
  let maria: string;
  let carlos: string;

  const maríaBody = {
    firstName: 'María',
    lastName: 'González',
    idDocument: '8-812-1450',
    socialSecurityNumber: '1234567',
    birthDate: '1992-06-14',
    nationality: 'Panameña',
    hireDate: '2021-03-12',
    position: 'Analista contable',
    department: 'Contabilidad',
    monthlySalary: '1850',
    bankCode: 'BANCO_GENERAL',
    bankAccountType: 'ahorros',
    bankAccount: '04-01-99-482100',
  };
  /** The edit form sends every editable field, as the web does. */
  const editable = {
    firstName: 'María José',
    lastName: 'González',
    idDocumentType: 'cedula',
    idDocument: '8-812-1450',
    socialSecurityNumber: '1234567',
    birthDate: '1992-06-14',
    nationality: 'Panameña',
    department: 'Finanzas',
    weeklyHours: 40,
    bankCode: 'BANISTMO',
    bankAccountType: 'corriente',
    bankAccount: '0112345678',
  };

  beforeAll(async () => {
    e2e = await startE2eApp(base as string, 'profile', { legalTables: true });
    http = e2e.http;
    admin = await onboardAdmin(http, 'admin@profile.test', 'Grupo Perfil');
    const company = (legalName: string, ruc: string) =>
      request(http)
        .post('/api/v1/companies')
        .set(admin)
        .send({
          legalName,
          ruc,
          dv: '45',
          cssEmployerNumber: '87-654-3210',
          riskRate: '0.98',
          payFrequency: 'quincenal',
        })
        .expect(201);
    companyId = (
      await company('Comercial Las Brisas, S.A.', '155678912-2-2019')
    ).body.data.id;
    otherCompanyId = (await company('Otra Empresa, S.A.', '155600001-2-2020'))
      .body.data.id;
    const add = async (body: object) =>
      (
        await request(http)
          .post(`/api/v1/companies/${companyId}/employees`)
          .set(admin)
          .send(body)
          .expect(201)
      ).body.data.id as string;
    maria = await add(maríaBody);
    carlos = await add({
      firstName: 'Carlos',
      lastName: 'Pérez',
      idDocument: '8-765-3310',
      hireDate: '2026-10-20',
      position: 'Vendedor',
      monthlySalary: '950',
    });
    rrhh = await addMember(http, admin, 'rrhh@profile.test', 'rrhh', [
      companyId,
    ]);
    consulta = await addMember(
      http,
      admin,
      'consulta@profile.test',
      'consulta',
    );
  });

  afterAll(async () => {
    await e2e?.app.close();
  });

  const path = (id: string, rest = '') =>
    `/api/v1/companies/${companyId}/employees/${id}${rest}`;

  it('shows one employee with the cédula and account masked (FR-COL-15)', async () => {
    const res = await request(http).get(path(maria)).set(rrhh).expect(200);
    expect(res.body.data).toMatchObject({
      id: maria,
      firstName: 'María',
      lastName: 'González',
      idDocumentType: 'cedula',
      idDocument: '•••1450',
      socialSecurityNumber: '1234567',
      birthDate: '1992-06-14',
      nationality: 'Panameña',
      hireDate: '2021-03-12',
      position: 'Analista contable',
      department: 'Contabilidad',
      contractType: 'indefinido',
      weeklyHours: 48,
      bankCode: 'BANCO_GENERAL',
      bankAccountType: 'ahorros',
      bankAccount: '•••2100',
      status: 'activo',
      monthlySalary: '1850.00',
      salarySince: '2021-03-12',
    });
    expect(JSON.stringify(res.body)).not.toContain('8-812-1450');
    expect(JSON.stringify(res.body)).not.toContain('482100');
  });

  it('is readable by every role, and 404s for another company or id', async () => {
    const res = await request(http).get(path(maria)).set(consulta).expect(200);
    expect(res.body.data.monthlySalary).toBe('1850.00');
    await request(http)
      .get(path('00000000-0000-4000-8000-000000000000'))
      .set(admin)
      .expect(404)
      .expect((r) => expect(r.body.code).toBe('EMPLOYEE_NOT_FOUND'));
    await request(http)
      .get(`/api/v1/companies/${otherCompanyId}/employees/${maria}`)
      .set(admin)
      .expect(404);
  });

  it('reveals the full cédula and account only with datos_sensibles.ver, audited (FR-COL-16)', async () => {
    const res = await request(http)
      .get(path(maria, '/sensitive'))
      .set(rrhh)
      .expect(200);
    expect(res.body.data).toEqual({
      idDocument: '8-812-1450',
      bankAccount: '040199482100',
    });
    await request(http)
      .get(path(maria, '/sensitive'))
      .set(consulta)
      .expect(403);
    const none = await request(http)
      .get(path(carlos, '/sensitive'))
      .set(admin)
      .expect(200);
    expect(none.body.data.bankAccount).toBeNull();

    const db = createDb(e2e.adminUrl);
    try {
      let count = 0;
      for (let i = 0; i < 20 && count < 2; i++) {
        const rows = await db.db.execute<{ n: number }>(
          sql`select count(*)::int as n from audit_log where action = 'employee.reveal_sensitive' and entity_id in (${maria}, ${carlos})`,
        );
        count = rows.rows[0].n;
        if (count < 2) await new Promise((r) => setTimeout(r, 100));
      }
      expect(count).toBe(2);
    } finally {
      await db.pool.end();
    }
  });

  it('edits the employee, keeping salary and position (FR-COL-17)', async () => {
    const res = await request(http)
      .patch(path(maria))
      .set(rrhh)
      .send({
        ...editable,
        // Not editable here: ignored, they have their own dated flows.
        monthlySalary: '9999',
        position: 'Gerente',
      })
      .expect(200);
    expect(res.body.data).toMatchObject({
      firstName: 'María José',
      department: 'Finanzas',
      weeklyHours: 40,
      bankCode: 'BANISTMO',
      bankAccountType: 'corriente',
      bankAccount: '•••5678',
      position: 'Analista contable',
      hireDate: '2021-03-12',
      monthlySalary: '1850.00',
    });
    const sensitive = await request(http)
      .get(path(maria, '/sensitive'))
      .set(rrhh)
      .expect(200);
    expect(sensitive.body.data.bankAccount).toBe('0112345678');

    // Clearing the account removes it, like an employee without one.
    const cleared = await request(http)
      .patch(path(maria))
      .set(rrhh)
      .send({
        ...editable,
        bankCode: undefined,
        bankAccountType: undefined,
        bankAccount: undefined,
      })
      .expect(200);
    expect(cleared.body.data.bankAccount).toBeNull();
    expect(cleared.body.data.bankCode).toBeNull();
  });

  it('records the edit masked in the audit log', async () => {
    const db = createDb(e2e.adminUrl);
    try {
      let rows: { before: unknown; after: unknown }[] = [];
      for (let i = 0; i < 20 && rows.length < 2; i++) {
        rows = (
          await db.db.execute<{ before: unknown; after: unknown }>(
            sql`select before, after from audit_log where action = 'employee.update' and entity_id = ${maria} order by id`,
          )
        ).rows;
        if (rows.length < 2) await new Promise((r) => setTimeout(r, 100));
      }
      expect(rows).toHaveLength(2);
      expect(rows[0].before).toMatchObject({
        firstName: 'María',
        department: 'Contabilidad',
      });
      expect(rows[0].after).toMatchObject({
        firstName: 'María José',
        department: 'Finanzas',
      });
      expect(JSON.stringify(rows)).not.toContain('8-812-1450');
      expect(JSON.stringify(rows)).not.toContain('0112345678');
    } finally {
      await db.pool.end();
    }
  });

  it('validates the edit like the add form', async () => {
    const bad = await request(http)
      .patch(path(maria))
      .set(rrhh)
      .send({
        ...editable,
        firstName: ' ',
        idDocument: '8-12',
        bankCode: undefined,
      })
      .expect(400);
    expect(bad.body.fields).toMatchObject({
      firstName: 'Escribe el nombre.',
      bankCode: 'Indica el banco y el tipo de cuenta.',
    });
    const badDoc = await request(http)
      .patch(path(maria))
      .set(rrhh)
      .send({ ...editable, idDocument: 'xx' })
      .expect(400);
    expect(badDoc.body.fields.idDocument).toBe(
      'Usa el formato de cédula, por ejemplo 8-123-4567.',
    );
  });

  it('refuses a cédula that belongs to another active employee (409 EMPLOYEE_EXISTS)', async () => {
    const res = await request(http)
      .patch(path(carlos))
      .set(admin)
      .send({
        ...editable,
        firstName: 'Carlos',
        lastName: 'Pérez',
        idDocument: '8-812-1450',
      })
      .expect(409);
    expect(res.body.code).toBe('EMPLOYEE_EXISTS');
  });

  it('only lets colaboradores.gestionar edit, and not inactive employees', async () => {
    await request(http)
      .patch(path(carlos))
      .set(consulta)
      .send(editable)
      .expect(403);
    const db = createDb(e2e.adminUrl);
    try {
      await db.db.execute(
        sql`update employees set status = 'inactivo', termination_date = '2026-11-30' where id = ${carlos}`,
      );
    } finally {
      await db.pool.end();
    }
    const res = await request(http)
      .patch(path(carlos))
      .set(admin)
      .send({ ...editable, idDocument: '8-765-3310' })
      .expect(409);
    expect(res.body.code).toBe('EMPLOYEE_INACTIVE');
    const shown = await request(http).get(path(carlos)).set(admin).expect(200);
    expect(shown.body.data).toMatchObject({
      status: 'inactivo',
      terminationDate: '2026-11-30',
    });
  });

  it('corrects the hire date until the employee is in an approved run (FR-COL-18)', async () => {
    const ana = (
      await request(http)
        .post(`/api/v1/companies/${companyId}/employees`)
        .set(admin)
        .send({
          firstName: 'Ana',
          lastName: 'Ruiz',
          idDocument: '8-700-1234',
          hireDate: '2026-11-20',
          position: 'Cajera',
          monthlySalary: '1000',
        })
        .expect(201)
    ).body.data.id as string;
    const anaBody = {
      ...editable,
      firstName: 'Ana',
      lastName: 'Ruiz',
      idDocument: '8-700-1234',
    };
    const runs = `/api/v1/companies/${companyId}/payroll-runs`;
    const run = (
      await request(http)
        .post(runs)
        .set(admin)
        .send({ periodStart: '2026-12-01', payDate: '2026-12-15' })
        .expect(201)
    ).body.data.id as string;
    await request(http)
      .post(`/api/v1/payroll-runs/${run}/calculate`)
      .set(admin)
      .expect(200);

    // Out of the accepted range (#20).
    const far = await request(http)
      .patch(path(ana))
      .set(admin)
      .send({ ...anaBody, hireDate: '1949-12-31' })
      .expect(400);
    expect(far.body.fields.hireDate).toBe(
      'La fecha debe ser desde el 1 ene 1950.',
    );

    const moved = await request(http)
      .patch(path(ana))
      .set(admin)
      .send({ ...anaBody, hireDate: '2026-11-16' })
      .expect(200);
    expect(moved.body.data).toMatchObject({
      hireDate: '2026-11-16',
      hireDateLocked: false,
      reopenedRunIds: [run],
    });
    const history = await request(http)
      .get(path(ana, '/salary-history'))
      .set(admin)
      .expect(200);
    expect(
      history.body.data.map((h: { validFrom: string }) => h.validFrom),
    ).toEqual(['2026-11-16']);

    // Not on or after a later salary change.
    await request(http)
      .post(path(ana, '/salary-changes'))
      .set(admin)
      .send({
        monthlySalary: '1100',
        validFrom: '2026-12-10',
        reason: 'Ascenso',
      })
      .expect(201);
    const late = await request(http)
      .patch(path(ana))
      .set(admin)
      .send({ ...anaBody, hireDate: '2026-12-10' })
      .expect(400);
    expect(late.body.fields.hireDate).toBe(
      'Debe ser anterior al cambio de salario del 10 dic 2026.',
    );

    // Once a run with her is approved, the date is fixed.
    await request(http)
      .post(`/api/v1/payroll-runs/${run}/calculate`)
      .set(admin)
      .expect(200);
    const db = createDb(e2e.adminUrl);
    try {
      for (const status of ['en_revision', 'aprobada'])
        await db.db.execute(
          sql`update payroll_runs set status = ${status} where id = ${run}`,
        );
    } finally {
      await db.pool.end();
    }
    const shown = await request(http).get(path(ana)).set(admin).expect(200);
    expect(shown.body.data.hireDateLocked).toBe(true);
    const locked = await request(http)
      .patch(path(ana))
      .set(admin)
      .send({ ...anaBody, hireDate: '2026-11-20' })
      .expect(409);
    expect(locked.body).toMatchObject({
      code: 'HIRE_DATE_LOCKED',
      fields: {
        hireDate: 'No se puede cambiar: ya está en una planilla aprobada.',
      },
    });
    // The rest of the profile stays editable, with the same date.
    await request(http)
      .patch(path(ana))
      .set(admin)
      .send({ ...anaBody, hireDate: '2026-11-16', department: 'Caja' })
      .expect(200);
  });
});
