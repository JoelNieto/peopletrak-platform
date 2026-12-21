/**
 * Payroll cycle end to end (FRD-05): create, calculate, review, return,
 * approve and pay a fortnight, plus salary changes with effective dates
 * (FR-COL-12). Runs only when TEST_DATABASE_URL is set (superuser), on its
 * own `<name>_payroll` database.
 */
import { createDb } from '@peopletrak/db';
import {
  calculateRegularPayslip,
  PANAMA_TABLES,
} from '@peopletrak/payroll-engine';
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

describe.skipIf(!base)('payroll runs (e2e)', () => {
  let e2e: E2eApp;
  let http: App;
  let admin: Record<string, string>;
  let rrhh: Record<string, string>;
  let consulta: Record<string, string>;
  let companyId: string;
  const ids: Record<'maria' | 'carlos' | 'jorge', string> = {
    maria: '',
    carlos: '',
    jorge: '',
  };
  let run1: string;
  let run2: string;

  beforeAll(async () => {
    e2e = await startE2eApp(base as string, 'payroll', { legalTables: true });
    http = e2e.http;
    admin = await onboardAdmin(http, 'admin@payroll.test', 'Grupo Planilla');

    const company = await request(http)
      .post('/api/v1/companies')
      .set(admin)
      .send({
        legalName: 'Comercial Las Brisas, S.A.',
        ruc: '155678912-2-2019',
        dv: '45',
        cssEmployerNumber: '87-654-3210',
        riskRate: '0.98',
        payFrequency: 'quincenal',
      })
      .expect(201);
    companyId = company.body.data.id;

    const people = {
      maria: {
        firstName: 'María',
        lastName: 'González',
        idDocument: '8-812-1450',
        hireDate: '2021-03-12',
        position: 'Analista contable',
        monthlySalary: '1850',
        bankCode: 'BANCO_GENERAL',
        bankAccountType: 'ahorros',
        bankAccount: '04-01-99-482100',
      },
      // Hired mid-fortnight, no bank account yet.
      carlos: {
        firstName: 'Carlos',
        lastName: 'Pérez',
        idDocument: '8-765-3310',
        hireDate: '2026-10-20',
        position: 'Vendedor',
        monthlySalary: '950',
      },
      // Hired after the first fortnight.
      jorge: {
        firstName: 'Jorge',
        lastName: 'Him',
        idDocument: '3-731-882',
        hireDate: '2026-11-05',
        position: 'Vendedor',
        monthlySalary: '950',
      },
    };
    for (const [key, body] of Object.entries(people)) {
      const res = await request(http)
        .post(`/api/v1/companies/${companyId}/employees`)
        .set(admin)
        .send(body)
        .expect(201);
      ids[key as keyof typeof ids] = res.body.data.id;
    }

    rrhh = await addMember(http, admin, 'rrhh@payroll.test', 'rrhh', [
      companyId,
    ]);
    consulta = await addMember(
      http,
      admin,
      'consulta@payroll.test',
      'consulta',
    );
  });

  afterAll(async () => {
    await e2e?.app.close();
  });

  const post = (path: string, auth: Record<string, string>, body = {}) =>
    request(http).post(`/api/v1${path}`).set(auth).send(body);
  const get = (path: string, auth: Record<string, string>) =>
    request(http).get(`/api/v1${path}`).set(auth);

  it('creates a draft for a valid fortnight, once (FR-CIC-01)', async () => {
    const path = `/companies/${companyId}/payroll-runs`;
    const wrongDay = await post(path, rrhh, {
      periodStart: '2026-10-17',
      payDate: '2026-10-31',
    }).expect(400);
    expect(wrongDay.body.fields.periodStart).toMatch(/día 1 o el 16/);
    const early = await post(path, rrhh, {
      periodStart: '2026-10-16',
      payDate: '2026-10-10',
    }).expect(400);
    expect(Object.keys(early.body.fields)).toEqual(['payDate']);
    const impossible = await post(path, rrhh, {
      periodStart: '2026-10-16',
      payDate: '2026-02-31',
    }).expect(400);
    expect(impossible.body.fields.payDate).toBe('Elige la fecha de pago.');
    await post(path, consulta, {
      periodStart: '2026-10-16',
      payDate: '2026-10-31',
    }).expect(403);

    const res = await post(path, rrhh, {
      periodStart: '2026-10-16',
      payDate: '2026-10-31',
    }).expect(201);
    expect(res.body.data).toMatchObject({
      kind: 'regular',
      frequency: 'quincenal',
      periodStart: '2026-10-16',
      periodEnd: '2026-10-31',
      payDate: '2026-10-31',
      status: 'borrador',
      employeeCount: 0,
    });
    run1 = res.body.data.id;

    const dup = await post(path, admin, {
      periodStart: '2026-10-16',
      payDate: '2026-10-30',
    }).expect(409);
    expect(dup.body.code).toBe('PAYROLL_PERIOD_EXISTS');

    const list = await get(path, consulta).expect(200);
    expect(list.body.meta.total).toBe(1);
    expect(list.body.data[0]).toMatchObject({ id: run1, status: 'borrador' });
  });

  it('does not skip steps (FR-CIC-08)', async () => {
    const res = await post(`/payroll-runs/${run1}/submit`, rrhh).expect(409);
    expect(res.body.code).toBe('INVALID_PAYROLL_TRANSITION');
    expect(res.body.message).toBe(
      'La planilla está en borrador; no se puede enviar a revisión.',
    );
    await post(`/payroll-runs/${run1}/approve`, admin).expect(409);
  });

  it('calculates active employees with prorating, table versions and alerts (FR-CIC-02/03/04)', async () => {
    const res = await post(`/payroll-runs/${run1}/calculate`, rrhh).expect(200);
    expect(res.body.data).toMatchObject({
      status: 'calculada',
      employeeCount: 2,
      tableVersions: {
        css: expect.any(String),
        seguroEducativo: expect.any(String),
        isr: expect.any(String),
      },
    });

    const detail = await get(`/payroll-runs/${run1}`, consulta).expect(200);
    const run = detail.body.data;
    expect(run.previousRun).toBeNull();
    expect(run.lines.map((l: { lastName: string }) => l.lastName)).toEqual([
      'González',
      'Pérez',
    ]);
    const [maria, carlos] = run.lines;

    // Same result as the engine with the same inputs, to the cent.
    const expected = calculateRegularPayslip(
      {
        employeeId: ids.maria,
        monthlySalary: '1850.00',
        frequency: 'quincenal',
        period: {
          start: '2026-10-16',
          end: '2026-10-31',
          payDate: '2026-10-31',
        },
        unpaidDays: 0,
        employerRiskRate: '0.98',
      },
      PANAMA_TABLES,
    );
    expect(maria.result).toEqual(expected);
    expect(maria).toMatchObject({
      gross: '925.00',
      net: expected.totals.net,
      alerts: [],
      previousNet: null,
      netDifference: null,
    });

    // Hired on the 20th: 12 of the quincena's 16 days, 950 ÷ 2 × 12/16 (#22).
    expect(carlos.gross).toBe('356.25');
    expect(carlos.alerts.map((a: { code: string }) => a.code)).toEqual([
      'NO_BANK_ACCOUNT',
    ]);
    expect(run.alertCount).toBe(1);

    // Run totals add up the rounded lines (RN-CIC-05).
    const cents = (a: string) => Math.round(Number(a) * 100);
    expect(cents(run.totals.net)).toBe(cents(maria.net) + cents(carlos.net));

    // Recalculating a calculated run is allowed and idempotent.
    const again = await post(`/payroll-runs/${run1}/calculate`, rrhh).expect(
      200,
    );
    expect(again.body.data.totals).toEqual(run.totals);
  });

  it('sends to review; only the approver returns it, with a comment (FR-CIC-06)', async () => {
    await post(`/payroll-runs/${run1}/submit`, rrhh).expect(200);
    await post(`/payroll-runs/${run1}/return`, rrhh, {
      comment: 'x',
    }).expect(403);
    const noComment = await post(`/payroll-runs/${run1}/return`, admin, {
      comment: '  ',
    }).expect(400);
    expect(noComment.body.fields.comment).toBe('Explica qué hay que corregir.');

    const returned = await post(`/payroll-runs/${run1}/return`, admin, {
      comment: 'Falta la cuenta de Carlos.',
    }).expect(200);
    expect(returned.body.data).toMatchObject({
      status: 'borrador',
      employeeCount: 0,
      returnComment: 'Falta la cuenta de Carlos.',
      calculatedAt: null,
    });
  });

  it('approves, then nothing but payment changes the run (FR-CIC-07/09/10)', async () => {
    await post(`/payroll-runs/${run1}/calculate`, rrhh).expect(200);
    await post(`/payroll-runs/${run1}/submit`, rrhh).expect(200);
    await post(`/payroll-runs/${run1}/approve`, rrhh).expect(403);
    const approved = await post(`/payroll-runs/${run1}/approve`, admin).expect(
      200,
    );
    expect(approved.body.data).toMatchObject({
      status: 'aprobada',
      employeeCount: 2,
      approvedAt: expect.any(String),
    });

    // The detail names who did each step, for the screen («calculada por …»).
    const detail = await get(`/payroll-runs/${run1}`, consulta).expect(200);
    const d = detail.body.data;
    expect(d.people[d.calculatedBy]).toBe('rrhh');
    expect(d.people[d.submittedBy]).toBe('rrhh');
    expect(d.people[d.approvedBy]).toBe('Admin');

    await post(`/payroll-runs/${run1}/calculate`, rrhh).expect(409);
    await post(`/payroll-runs/${run1}/return`, admin, {
      comment: 'Otra vez',
    }).expect(409);
    const del = await request(http)
      .delete(`/api/v1/payroll-runs/${run1}`)
      .set(rrhh)
      .expect(409);
    expect(del.body.message).toMatch(/aprobada; no se puede borrar/);

    const future = await post(`/payroll-runs/${run1}/pay`, admin, {
      paidAt: '2999-01-01',
    }).expect(400);
    expect(future.body.fields.paidAt).toMatch(/futura/);
    const paid = await post(`/payroll-runs/${run1}/pay`, admin, {
      paidAt: '2026-10-31',
    }).expect(200);
    expect(paid.body.data).toMatchObject({
      status: 'pagada',
      paidAt: '2026-10-31',
    });
    await post(`/payroll-runs/${run1}/pay`, admin, {
      paidAt: '2026-10-31',
    }).expect(409);
  });

  it('changes salaries with an effective date, never inside a closed period (FR-COL-12)', async () => {
    const path = `/companies/${companyId}/employees/${ids.maria}`;
    const closed = await post(`${path}/salary-changes`, rrhh, {
      monthlySalary: '2000',
      validFrom: '2026-10-20',
      reason: 'Aumento',
    }).expect(409);
    expect(closed.body.code).toBe('SALARY_PERIOD_CLOSED');
    expect(closed.body.message).toMatch(
      /aprobada hasta el \d{1,2} [a-z]{3} \d{4}\./,
    );
    const beforeHire = await post(`${path}/salary-changes`, rrhh, {
      monthlySalary: '2000',
      validFrom: '2020-01-01',
      reason: 'Aumento',
    }).expect(400);
    expect(beforeHire.body.fields.validFrom).toBe(
      'El cambio debe regir después del ingreso (12 mar 2021).',
    );
    const noReason = await post(`${path}/salary-changes`, rrhh, {
      monthlySalary: '2000',
      validFrom: '2026-11-01',
    }).expect(400);
    expect(Object.keys(noReason.body.fields)).toEqual(['reason']);
    await post(`${path}/salary-changes`, consulta, {
      monthlySalary: '2000',
      validFrom: '2026-11-01',
      reason: 'Aumento',
    }).expect(403);

    const res = await post(`${path}/salary-changes`, rrhh, {
      monthlySalary: '2000',
      validFrom: '2026-11-01',
      position: 'Contadora',
      reason: 'Ascenso',
    }).expect(201);
    expect(res.body.data).toMatchObject({
      entry: {
        monthlySalary: '2000.00',
        position: 'Contadora',
        validFrom: '2026-11-01',
        reason: 'Ascenso',
      },
      reopenedRunIds: [],
    });
    const dup = await post(`${path}/salary-changes`, rrhh, {
      monthlySalary: '2100',
      validFrom: '2026-11-01',
      reason: 'Otro',
    }).expect(409);
    expect(dup.body.code).toBe('SALARY_CHANGE_EXISTS');

    const history = await get(`${path}/salary-history`, consulta).expect(200);
    expect(
      history.body.data.map(
        (h: { validFrom: string; monthlySalary: string }) => [
          h.validFrom,
          h.monthlySalary,
        ],
      ),
    ).toEqual([
      ['2026-11-01', '2000.00'],
      ['2021-03-12', '1850.00'],
    ]);
    const employees = await get(
      `/companies/${companyId}/employees`,
      admin,
    ).expect(200);
    expect(
      employees.body.data.find((e: { id: string }) => e.id === ids.maria),
    ).toMatchObject({ position: 'Contadora', monthlySalary: '2000.00' });
  });

  it('uses the salary in force and compares with the previous approved run', async () => {
    const res = await post(`/companies/${companyId}/payroll-runs`, rrhh, {
      periodStart: '2026-11-01',
      payDate: '2026-11-15',
    }).expect(201);
    run2 = res.body.data.id;
    await post(`/payroll-runs/${run2}/calculate`, rrhh).expect(200);

    const detail = await get(`/payroll-runs/${run2}`, rrhh).expect(200);
    const run = detail.body.data;
    expect(run.previousRun).toMatchObject({ id: run1 });
    const byName = Object.fromEntries(
      run.lines.map((l: { firstName: string }) => [l.firstName, l]),
    );
    expect(byName['María'].gross).toBe('1000.00');
    expect(byName['Carlos'].gross).toBe('475.00');
    // Jorge: hired on the 5th, 11 of 15 days.
    expect(byName['Jorge'].gross).toBe('348.33');
    expect(byName['Jorge'].previousNet).toBeNull();

    const first = await get(`/payroll-runs/${run1}`, rrhh).expect(200);
    const prevMaria = first.body.data.lines.find(
      (l: { firstName: string }) => l.firstName === 'María',
    );
    expect(byName['María'].previousNet).toBe(prevMaria.net);
    expect(Number(byName['María'].netDifference)).toBeCloseTo(
      Number(byName['María'].net) - Number(prevMaria.net),
      2,
    );
  });

  it('sends calculated runs back to draft when a salary change affects them', async () => {
    const res = await post(
      `/companies/${companyId}/employees/${ids.carlos}/salary-changes`,
      rrhh,
      { monthlySalary: '1000', validFrom: '2026-11-10', reason: 'Ajuste' },
    ).expect(201);
    expect(res.body.data.reopenedRunIds).toEqual([run2]);
    const run = await get(`/payroll-runs/${run2}`, rrhh).expect(200);
    expect(run.body.data).toMatchObject({ status: 'borrador', lines: [] });
  });

  it('deletes only drafts, and hides runs from other tenants and companies', async () => {
    await request(http)
      .delete(`/api/v1/payroll-runs/${run2}`)
      .set(rrhh)
      .expect(204);
    const gone = await get(`/payroll-runs/${run2}`, rrhh).expect(404);
    expect(gone.body.code).toBe('PAYROLL_RUN_NOT_FOUND');

    const other = await onboardAdmin(http, 'admin@otra.test', 'Otra');
    await get(`/payroll-runs/${run1}`, other).expect(404);
    await get(`/companies/${companyId}/payroll-runs`, other).expect(404);

    // RR. HH. limited to one company cannot reach another company's runs.
    const second = await post('/companies', admin, {
      legalName: 'Otra Empresa, S.A.',
      ruc: '155000000-2-2020',
      dv: '10',
      cssEmployerNumber: '11-111-1111',
      riskRate: '2.10',
      payFrequency: 'mensual',
    }).expect(201);
    const secondId = second.body.data.id;
    await get(`/companies/${secondId}/payroll-runs`, rrhh).expect(404);

    const monthly = await post(`/companies/${secondId}/payroll-runs`, admin, {
      periodStart: '2026-11-01',
      payDate: '2026-11-30',
    }).expect(201);
    expect(monthly.body.data.periodEnd).toBe('2026-11-30');
    await get(`/payroll-runs/${monthly.body.data.id}`, rrhh).expect(404);
    const empty = await post(
      `/payroll-runs/${monthly.body.data.id}/calculate`,
      admin,
    ).expect(409);
    expect(empty.body.code).toBe('NO_EMPLOYEES_IN_PERIOD');
  });

  it('records every step in the audit log (FR-CIC-13)', async () => {
    const db = createDb(e2e.adminUrl);
    try {
      let actions: string[] = [];
      for (let i = 0; i < 20; i++) {
        const rows = await db.db.execute<{ action: string }>(
          sql`select action from audit_log where entity_id = ${run1} order by id`,
        );
        actions = rows.rows.map((r) => r.action);
        if (actions.includes('payroll_run.mark_paid')) break;
        await new Promise((r) => setTimeout(r, 100));
      }
      // Audit writes are non-blocking, so compare without relying on order.
      expect(actions.sort()).toEqual(
        [
          'payroll_run.create',
          'payroll_run.calculate',
          'payroll_run.calculate',
          'payroll_run.submit',
          'payroll_run.return',
          'payroll_run.calculate',
          'payroll_run.submit',
          'payroll_run.approve',
          'payroll_run.mark_paid',
        ].sort(),
      );
      const approve = await db.db.execute<{
        after: { approverCalculated: boolean };
      }>(
        sql`select after from audit_log where entity_id = ${run1} and action = 'payroll_run.approve'`,
      );
      expect(approve.rows[0].after.approverCalculated).toBe(false);
    } finally {
      await db.pool.end();
    }
  });
});
