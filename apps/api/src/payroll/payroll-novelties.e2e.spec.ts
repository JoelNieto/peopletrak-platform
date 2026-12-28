/**
 * Novedades end to end (FRD-05, FR-NOV-01/03, FR-CIC-05): record overtime,
 * bonuses and manual deductions on a run, calculate them into the payslip,
 * and lock them from review on. Runs only when TEST_DATABASE_URL is set
 * (superuser), on its own `<name>_novelties` database.
 */
import { createDb } from '@peopletrak/db';
import {
  calculateRegularPayslip,
  overtimeEarning,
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

const COMPANY = {
  legalName: 'Ferretería El Puerto, S.A.',
  ruc: '155600001-2-2018',
  dv: '12',
  cssEmployerNumber: '87-000-1111',
  riskRate: '0.98',
  payFrequency: 'quincenal',
};

describe.skipIf(!base)('payroll novelties (e2e)', () => {
  let e2e: E2eApp;
  let http: App;
  let admin: Record<string, string>;
  let rrhh: Record<string, string>;
  let consulta: Record<string, string>;
  let companyId: string;
  let ana: string;
  let luis: string;
  let run: string;
  const noveltyIds: Record<'overtime' | 'bonus' | 'discount', string> = {
    overtime: '',
    bonus: '',
    discount: '',
  };

  beforeAll(async () => {
    e2e = await startE2eApp(base as string, 'novelties', {
      legalTables: true,
    });
    http = e2e.http;
    admin = await onboardAdmin(http, 'admin@novedades.test', 'Grupo Nov');
    const company = await request(http)
      .post('/api/v1/companies')
      .set(admin)
      .send(COMPANY)
      .expect(201);
    companyId = company.body.data.id;

    const hire = async (body: Record<string, string>) =>
      (
        await request(http)
          .post(`/api/v1/companies/${companyId}/employees`)
          .set(admin)
          .send(body)
          .expect(201)
      ).body.data.id as string;
    // 1,300.00 a month, 48 h a week: B/. 6.25 an hour.
    ana = await hire({
      firstName: 'Ana',
      lastName: 'Batista',
      idDocument: '8-700-1001',
      hireDate: '2024-01-15',
      position: 'Bodeguera',
      monthlySalary: '1300',
    });
    // Hired after the period: no novedades for her.
    luis = await hire({
      firstName: 'Luisa',
      lastName: 'Castillo',
      idDocument: '8-700-1002',
      hireDate: '2026-12-01',
      position: 'Cajera',
      monthlySalary: '900',
    });

    rrhh = await addMember(http, admin, 'rrhh@novedades.test', 'rrhh', [
      companyId,
    ]);
    consulta = await addMember(
      http,
      admin,
      'consulta@novedades.test',
      'consulta',
    );

    const created = await request(http)
      .post(`/api/v1/companies/${companyId}/payroll-runs`)
      .set(rrhh)
      .send({ periodStart: '2026-11-16', payDate: '2026-11-30' })
      .expect(201);
    run = created.body.data.id;
  });

  afterAll(async () => {
    await e2e?.app.close();
  });

  const path = () => `/api/v1/payroll-runs/${run}/novelties`;
  const send = (
    method: 'post' | 'put' | 'delete',
    url: string,
    auth: Record<string, string>,
    body?: object,
  ) => request(http)[method](url).set(auth).send(body);
  const detail = async () =>
    (await request(http).get(`/api/v1/payroll-runs/${run}`).set(consulta)).body
      .data;

  it('validates each kind and only accepts employees in the period', async () => {
    const res = await send('post', path(), rrhh, {
      employeeId: ana,
      kind: 'horas_extra',
      description: ' ',
    }).expect(400);
    expect(res.body.fields).toEqual({
      workDate: 'Indica el día de las horas extra.',
      overtimeKind: 'Elige el tipo de horas extra.',
      hours: 'Escribe las horas, por ejemplo 2.5.',
      description: 'Describe la novedad.',
    });
    const amount = await send('post', path(), rrhh, {
      employeeId: ana,
      kind: 'bonificacion',
      amount: '12.345',
      description: 'Bono',
    }).expect(400);
    expect(Object.keys(amount.body.fields)).toEqual(['amount']);

    const outside = await send('post', path(), rrhh, {
      employeeId: luis,
      kind: 'bonificacion',
      amount: '50',
      description: 'Bono de bienvenida',
    }).expect(400);
    expect(outside.body.fields.employeeId).toBe(
      'Este colaborador no está en la planilla de este período.',
    );

    await send('post', path(), consulta, {
      employeeId: ana,
      kind: 'bonificacion',
      amount: '50',
      description: 'Bono',
    }).expect(403);
  });

  it('records overtime, bonuses and deductions with a description (FR-NOV-01)', async () => {
    // The first run of the company takes overtime from its period start.
    const before = await send('post', path(), rrhh, {
      employeeId: ana,
      kind: 'horas_extra',
      workDate: '2026-11-15',
      overtimeKind: 'diurna',
      hours: '2',
      description: 'Inventario',
    }).expect(400);
    expect(before.body.fields.workDate).toBe(
      'Esta planilla lleva las horas extra del 16 nov 2026 al 30 nov 2026.',
    );

    const overtime = await send('post', path(), rrhh, {
      employeeId: ana,
      kind: 'horas_extra',
      workDate: '2026-11-20',
      overtimeKind: 'diurna',
      hours: '8',
      // Fields of other kinds are dropped.
      amount: '999',
      description: 'Inventario de fin de mes',
    }).expect(201);
    expect(overtime.body.data).toMatchObject({
      kind: 'horas_extra',
      workDate: '2026-11-20',
      overtimeKind: 'diurna',
      hours: '8.00',
      amount: null,
      reopened: false,
      runStatus: 'borrador',
    });
    noveltyIds.overtime = overtime.body.data.id;
    noveltyIds.bonus = (
      await send('post', path(), rrhh, {
        employeeId: ana,
        kind: 'bonificacion',
        amount: '100',
        description: 'Meta de ventas',
      }).expect(201)
    ).body.data.id;
    noveltyIds.discount = (
      await send('post', path(), admin, {
        employeeId: ana,
        kind: 'descuento',
        amount: '25.50',
        description: 'Uniforme',
      }).expect(201)
    ).body.data.id;

    const d = await detail();
    expect(
      d.novelties.map((n: { description: string; firstName: string }) => [
        n.firstName,
        n.description,
      ]),
    ).toEqual([
      ['Ana', 'Inventario de fin de mes'],
      ['Ana', 'Meta de ventas'],
      ['Ana', 'Uniforme'],
    ]);
    expect(d.staff.map((e: { firstName: string }) => e.firstName)).toEqual([
      'Ana',
    ]);
    expect(d.cutoffDate).toBe('2026-11-30');
    expect(d.noveltyWindow).toEqual({ from: '2026-11-16', to: '2026-11-30' });
    // Above the legal limit it is still recorded and paid, with a warning.
    expect(d.novelties[0].warning).toBe(
      '8 h extra el 20 nov 2026: la ley permite hasta 3 por día.',
    );
    expect(d.novelties[1].warning).toBeNull();
  });

  it('calculates them into the payslip with their formula and table', async () => {
    await send('post', `/api/v1/payroll-runs/${run}/calculate`, rrhh).expect(
      200,
    );
    const d = await detail();
    const [line] = d.lines;
    const he = overtimeEarning(
      {
        monthlySalary: '1300.00',
        weeklyHours: 48,
        hours: '8',
        kind: 'diurna',
        date: '2026-11-20',
      },
      PANAMA_TABLES,
    );
    const expected = calculateRegularPayslip(
      {
        employeeId: ana,
        monthlySalary: '1300.00',
        frequency: 'quincenal',
        period: {
          start: '2026-11-16',
          end: '2026-11-30',
          payDate: '2026-11-30',
        },
        extraEarnings: [
          he,
          { code: 'BONIFICACION', label: 'x', amount: '100.00' },
        ],
        otherDeductions: [{ code: 'DESCUENTO', label: 'x', amount: '25.50' }],
        employerRiskRate: '0.98',
      },
      PANAMA_TABLES,
    );
    expect(line.gross).toBe('812.50'); // 650.00 + 62.50 + 100.00
    expect(line.net).toBe(expected.totals.net);
    const byCode = Object.fromEntries(
      line.result.lines.map((l: { code: string }) => [l.code, l]),
    );
    expect(byCode['HE_DIURNA']).toMatchObject({
      label: 'Horas extra diurnas',
      amount: '62.50',
      formula: `${he.formula} · 20 nov 2026 · Inventario de fin de mes`,
      tableVersion: 'Horas extra 2026',
    });
    expect(byCode['BONIFICACION']).toMatchObject({
      label: 'Bonificación: Meta de ventas',
      amount: '100.00',
    });
    expect(byCode['DESCUENTO']).toMatchObject({
      label: 'Descuento: Uniforme',
      kind: 'deduction',
      amount: '25.50',
    });
    expect(d.tableVersions.overtime).toBe('Horas extra 2026');
    expect(line.alerts).toContainEqual({
      code: 'OVERTIME_DAILY_LIMIT',
      message: '8 h extra el 20 nov 2026: la ley permite hasta 3 por día.',
    });
  });

  it('sends a calculated run back to draft when a novedad changes (FR-CIC-05)', async () => {
    const res = await send('put', `${path()}/${noveltyIds.bonus}`, rrhh, {
      employeeId: ana,
      kind: 'bonificacion',
      amount: '150',
      description: 'Meta de ventas superada',
    }).expect(200);
    expect(res.body.data).toMatchObject({
      amount: '150.00',
      reopened: true,
      runStatus: 'borrador',
    });
    const d = await detail();
    expect(d).toMatchObject({
      status: 'borrador',
      employeeCount: 0,
      tableVersions: null,
      calculatedBy: null,
    });

    // In a draft nothing else changes.
    const removed = await send(
      'delete',
      `${path()}/${noveltyIds.discount}`,
      rrhh,
    ).expect(200);
    expect(removed.body.data.reopened).toBe(false);
    await send('delete', `${path()}/${noveltyIds.discount}`, rrhh).expect(404);

    await send('post', `/api/v1/payroll-runs/${run}/calculate`, rrhh).expect(
      200,
    );
    expect((await detail()).lines[0].gross).toBe('862.50');
  });

  it('locks novedades from review on; approved ones go in the next period (FR-NOV-03)', async () => {
    await send('post', `/api/v1/payroll-runs/${run}/submit`, rrhh).expect(200);
    const inReview = await send(
      'delete',
      `${path()}/${noveltyIds.bonus}`,
      rrhh,
    ).expect(409);
    expect(inReview.body.code).toBe('NOVELTIES_LOCKED');
    expect(inReview.body.message).toMatch(/devolverla a borrador/);

    await send('post', `/api/v1/payroll-runs/${run}/approve`, admin).expect(
      200,
    );
    const approved = await send('post', path(), rrhh, {
      employeeId: ana,
      kind: 'bonificacion',
      amount: '10',
      description: 'Tarde',
    }).expect(409);
    expect(approved.body.message).toBe(
      'La planilla está aprobada y ya no cambia. Registra la novedad o el ajuste en el período siguiente.',
    );

    // The database refuses it too, whatever the API does.
    const db = createDb(e2e.adminUrl);
    try {
      await expect(
        db.db.execute(
          sql`update payroll_novelties set amount = 1 where id = ${noveltyIds.bonus}`,
        ),
      ).rejects.toThrow();
    } finally {
      await db.pool.end();
    }
  });

  it('hides another tenant’s novedades and deletes them with a draft', async () => {
    const other = await onboardAdmin(http, 'admin@otra-nov.test', 'Otra');
    await send('delete', `${path()}/${noveltyIds.bonus}`, other).expect(404);

    const draft = await request(http)
      .post(`/api/v1/companies/${companyId}/payroll-runs`)
      .set(rrhh)
      .send({ periodStart: '2026-12-01', payDate: '2026-12-15' })
      .expect(201);
    const id = draft.body.data.id;
    await send('post', `/api/v1/payroll-runs/${id}/novelties`, rrhh, {
      employeeId: luis,
      kind: 'descuento',
      amount: '20',
      description: 'Adelanto',
    }).expect(201);
    await send('delete', `/api/v1/payroll-runs/${id}`, rrhh).expect(204);
  });

  it('records every change in the audit log', async () => {
    const db = createDb(e2e.adminUrl);
    try {
      let actions: string[] = [];
      for (let i = 0; i < 20; i++) {
        const rows = await db.db.execute<{ action: string }>(
          sql`select action from audit_log where entity_type = 'payroll_novelty' order by id`,
        );
        actions = rows.rows.map((r) => r.action);
        if (actions.length >= 6) break;
        await new Promise((r) => setTimeout(r, 100));
      }
      expect(actions.sort()).toEqual(
        [
          'payroll_novelty.create',
          'payroll_novelty.create',
          'payroll_novelty.create',
          'payroll_novelty.update',
          'payroll_novelty.delete',
          'payroll_novelty.create',
        ].sort(),
      );
      const update = await db.db.execute<{
        before: { amount: string };
        after: { amount: string; reopened: boolean };
      }>(
        sql`select before, after from audit_log where action = 'payroll_novelty.update'`,
      );
      expect(update.rows[0].before.amount).toBe('100.00');
      expect(update.rows[0].after).toMatchObject({
        amount: '150.00',
        reopened: true,
      });
    } finally {
      await db.pool.end();
    }
  });

  it('moves overtime after the cut-off to the next run (FR-CIC-14)', async () => {
    const tooFar = await request(http)
      .patch(`/api/v1/companies/${companyId}`)
      .set(admin)
      .send({ ...COMPANY, cutoffDays: 16 })
      .expect(400);
    expect(tooFar.body.fields.cutoffDays).toBe('Escribe los días, de 0 a 15.');
    await request(http)
      .patch(`/api/v1/companies/${companyId}`)
      .set(admin)
      .send({ ...COMPANY, cutoffDays: 3 })
      .expect(200);
    const runs = `/api/v1/companies/${companyId}/payroll-runs`;
    const first = await request(http)
      .post(runs)
      .set(rrhh)
      .send({ periodStart: '2026-12-01', payDate: '2026-12-15' })
      .expect(201);
    expect(first.body.data.cutoffDate).toBe('2026-12-12');
    const dec1 = `/api/v1/payroll-runs/${first.body.data.id}/novelties`;
    const overtime = (workDate: string, hours: string) => ({
      employeeId: ana,
      kind: 'horas_extra',
      workDate,
      overtimeKind: 'diurna',
      hours,
      description: 'Cierre',
    });

    const late = await send(
      'post',
      dec1,
      rrhh,
      overtime('2026-12-13', '2'),
    ).expect(400);
    expect(late.body.fields.workDate).toBe(
      'Esta planilla lleva las horas extra del 1 dic 2026 al 12 dic 2026.',
    );
    for (const day of ['2026-12-10', '2026-12-11', '2026-12-12'])
      await send(
        'post',
        dec1,
        rrhh,
        overtime(day, day.endsWith('12') ? '2' : '3'),
      ).expect(201);

    // A cut-off outside the period is refused.
    const wrong = await request(http)
      .post(runs)
      .set(rrhh)
      .send({
        periodStart: '2026-12-16',
        payDate: '2026-12-31',
        cutoffDate: '2026-12-10',
      })
      .expect(400);
    expect(wrong.body.fields.cutoffDate).toBe(
      'El corte debe estar dentro del período, del 16 dic 2026 al 31 dic 2026.',
    );
    const second = await request(http)
      .post(runs)
      .set(rrhh)
      .send({ periodStart: '2026-12-16', payDate: '2026-12-31' })
      .expect(201);
    const id = second.body.data.id;
    // The days after the first cut-off belong to the second run.
    await send(
      'post',
      `/api/v1/payroll-runs/${id}/novelties`,
      rrhh,
      overtime('2026-12-13', '3'),
    ).expect(201);
    const d = (await request(http).get(`/api/v1/payroll-runs/${id}`).set(rrhh))
      .body.data;
    expect(d.noveltyWindow).toEqual({ from: '2026-12-13', to: '2026-12-28' });
    // 3 + 3 + 2 in the first run and 3 in this one: 11 h in the week of 7 dic.
    expect(d.novelties[0].warning).toBe(
      '11 h extra en la semana del 7 dic 2026: la ley permite hasta 9.',
    );
  });

  it('keeps an exempt bonus out of CSS and Seguro Educativo, not out of ISR (#25)', async () => {
    const created = await request(http)
      .post(`/api/v1/companies/${companyId}/payroll-runs`)
      .set(rrhh)
      .send({ periodStart: '2027-01-01', payDate: '2027-01-15' })
      .expect(201);
    const id = created.body.data.id;
    await send('post', `/api/v1/payroll-runs/${id}/novelties`, rrhh, {
      employeeId: ana,
      kind: 'bonificacion_exenta',
      amount: '200',
      description: 'Regalo de fin de año',
    }).expect(201);
    await send('post', `/api/v1/payroll-runs/${id}/calculate`, rrhh).expect(
      200,
    );
    const d = (await request(http).get(`/api/v1/payroll-runs/${id}`).set(rrhh))
      .body.data;
    const line = d.lines.find(
      (l: { employeeId: string }) => l.employeeId === ana,
    );
    const byCode = Object.fromEntries(
      line.result.lines.map((l: { code: string }) => [l.code, l]),
    );
    expect(byCode['BONIFICACION_EXENTA']).toMatchObject({
      label: 'Bonificación exenta: Regalo de fin de año',
      amount: '200.00',
      formula:
        'Monto registrado en las novedades · sin CSS ni Seguro Educativo; paga ISR',
    });
    // Gross includes it; the CSS and SE bases do not.
    expect(line.gross).toBe('850.00'); // 650.00 + 200.00
    expect(byCode['CSS'].base).toBe('650.00');
    expect(byCode['SE'].base).toBe('650.00');
    expect(byCode['ISR'].formula).toContain('marginal sobre 200.00');
  });
});
