/**
 * Adjustments end to end (FRD-05, FR-CIC-11): an approved payroll is corrected
 * by a later one, by hand or when paid vacations are not taken in full. Runs
 * only when TEST_DATABASE_URL is set (superuser), on its own
 * `<name>_adjustments` database.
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

interface PayLine {
  code: string;
  label: string;
  amount: string;
  formula: string;
  adjusts?: { runId: string };
}

describe.skipIf(!base)('payroll adjustments (e2e)', () => {
  let e2e: E2eApp;
  let http: App;
  let admin: Record<string, string>;
  let rrhh: Record<string, string>;
  let companyId: string;
  let ana: string;
  let beto: string;
  let caro: string;
  let late: string;
  let run1: string;
  let run2: string;
  let run3: string;
  const vacations: Record<string, string> = {};

  const post = (url: string, auth: Record<string, string>, body?: object) =>
    request(http).post(`/api/v1${url}`).set(auth).send(body);
  const hire = async (firstName: string, n: number, hireDate = '2024-01-15') =>
    (
      await post(`/companies/${companyId}/employees`, admin, {
        firstName,
        lastName: 'Rivas',
        idDocument: `8-700-600${n}`,
        hireDate,
        position: 'Recepción',
        monthlySalary: '900',
      }).expect(201)
    ).body.data.id as string;
  const newRun = async (periodStart: string, payDate: string) =>
    (
      await post(`/companies/${companyId}/payroll-runs`, rrhh, {
        periodStart,
        payDate,
      }).expect(201)
    ).body.data.id as string;
  const calculate = (run: string) =>
    post(`/payroll-runs/${run}/calculate`, rrhh).expect(200);
  const review = async (run: string) => {
    await calculate(run);
    await post(`/payroll-runs/${run}/submit`, rrhh).expect(200);
  };
  const approveRun = async (run: string) => {
    await review(run);
    await post(`/payroll-runs/${run}/approve`, admin).expect(200);
  };
  const detail = async (run: string) =>
    (
      await request(http)
        .get(`/api/v1/payroll-runs/${run}`)
        .set(rrhh)
        .expect(200)
    ).body.data;
  const payslip = async (run: string, employee: string) => {
    const line = (await detail(run)).lines.find(
      (l: { employeeId: string }) => l.employeeId === employee,
    );
    const of = (code: string) =>
      line.result.lines.find((l: PayLine) => l.code === code) as
        PayLine | undefined;
    return { ...line, of };
  };
  const adjust = (run: string, over: object) =>
    post(`/payroll-runs/${run}/novelties`, rrhh, {
      employeeId: ana,
      kind: 'ajuste_salario_faltante',
      adjustsRunId: run1,
      amount: '60',
      description: 'Aumento no aplicado',
      ...over,
    });
  const vacation = async (employeeId: string, start: string, end: string) => {
    const id = (
      await post(`/companies/${companyId}/absences`, rrhh, {
        employeeId,
        type: 'vacaciones',
        startDate: start,
        endDate: end,
      }).expect(201)
    ).body.data.id as string;
    await post(`/companies/${companyId}/absences/${id}/approve`, rrhh).expect(
      200,
    );
    vacations[employeeId] = id;
  };
  const absence = (employee: string, step: string, body: object) =>
    post(
      `/companies/${companyId}/absences/${vacations[employee]}/${step}`,
      rrhh,
      body,
    );

  beforeAll(async () => {
    e2e = await startE2eApp(base as string, 'adjustments', {
      legalTables: true,
    });
    http = e2e.http;
    admin = await onboardAdmin(http, 'admin@ajustes.test', 'Grupo Ajuste');
    companyId = (
      await post('/companies', admin, {
        legalName: 'Hotel Ajuste, S.A.',
        ruc: '155600007-2-2018',
        dv: '12',
        cssEmployerNumber: '87-000-7777',
        riskRate: '0.98',
        payFrequency: 'quincenal',
      }).expect(201)
    ).body.data.id;
    ana = await hire('Ana', 1);
    beto = await hire('Beto', 2);
    caro = await hire('Caro', 3);
    late = await hire('Dora', 4, '2026-12-16');
    rrhh = await addMember(http, admin, 'rrhh@ajustes.test', 'rrhh', [
      companyId,
    ]);
    run1 = await newRun('2026-12-01', '2026-12-15');
    await vacation(beto, '2026-12-16', '2026-12-30');
    await vacation(caro, '2026-12-16', '2026-12-30');
    await approveRun(run1);
    run2 = await newRun('2026-12-16', '2026-12-31');
  });

  afterAll(async () => {
    await e2e?.app.close();
  });

  it('only corrects an approved earlier payroll that paid the employee', async () => {
    expect((await detail(run2)).adjustableRuns).toEqual([
      { id: run1, periodStart: '2026-12-01', periodEnd: '2026-12-15' },
    ]);
    const fields = async (over: object) =>
      (await adjust(run2, over).expect(400)).body.fields;
    expect(await fields({ adjustsRunId: undefined })).toEqual({
      adjustsRunId: 'Elige la planilla que corriges.',
    });
    expect(await fields({ adjustsRunId: run2 })).toEqual({
      adjustsRunId:
        'Elige una planilla regular ya aprobada, de un período anterior.',
    });
    expect(await fields({ employeeId: late })).toEqual({
      adjustsRunId: 'Este colaborador no está en esa planilla.',
    });
    expect(
      await fields({ kind: 'ajuste_salario_de_mas', amount: '450.01' }),
    ).toEqual({
      amount: 'Esa planilla le pagó B/. 450.00: usa ese monto o menos.',
    });
    expect((await adjust(run1, {}).expect(409)).body.code).toBe(
      'NOVELTIES_LOCKED',
    );

    // The database refuses it too.
    const { db, pool } = createDb(e2e.adminUrl);
    try {
      const err = await db
        .execute(
          sql`insert into payroll_novelties (organization_id, payroll_run_id, employee_id, kind, amount, adjusts_run_id, description, created_by)
              select organization_id, id, ${ana}, 'ajuste_salario_faltante', 1, id, 'x', 'u' from payroll_runs where id = ${run2}`,
        )
        .then(
          () => null,
          (e: Error) => e,
        );
      expect(String((err?.cause as Error)?.message ?? err)).toMatch(
        /corrects an earlier approved/,
      );
    } finally {
      await pool.end();
    }
  });

  it('carries the corrections in the later payslip, linked to the original', async () => {
    await adjust(run2, {}).expect(201);
    await adjust(run2, {
      kind: 'ajuste_descuento_de_mas',
      amount: '25',
      description: 'Uniforme',
    }).expect(201);
    await calculate(run2);
    const slip = await payslip(run2, ana);
    expect(slip.gross).toBe('510.00');
    expect(slip.of('AJUSTE_SALARIO')).toMatchObject({
      label: 'Ajuste a favor: Aumento no aplicado',
      amount: '60.00',
      formula: 'Corrige la planilla del 1 dic 2026 al 15 dic 2026',
      adjusts: { runId: run1 },
    });
    expect(slip.of('CSS')?.amount).toBe('49.73'); // 9.75% × 510
    expect(slip.of('AJUSTE_DESCUENTO')?.amount).toBe('-25.00');

    expect((await detail(run2)).novelties[0].adjusts).toMatchObject({
      id: run1,
    });
    expect((await detail(run1)).adjustments).toMatchObject([
      { payrollRunId: run2, kind: 'ajuste_salario_faltante', amount: '60.00' },
      { payrollRunId: run2, kind: 'ajuste_descuento_de_mas', amount: '25.00' },
    ]);
  });

  it('takes back the paid vacation days not taken, and returns them to the balance', async () => {
    const ended = (
      await absence(beto, 'end', { endDate: '2026-12-25' }).expect(200)
    ).body.data;
    expect(ended.reopenedRunIds).toEqual([run2]);
    expect(ended).toMatchObject({ days: 10, daysToReturn: 5, returns: [] });
    // Annulled whole: 15 days back, all from one quincena.
    await absence(caro, 'cancel', { reason: 'No viajó' }).expect(200);

    await review(run2);
    const slip = await payslip(run2, beto);
    expect(slip.of('SALARIO')?.amount).toBe('150.00'); // 450 − 10 days
    expect(slip.of('VACACIONES_NO_TOMADAS')?.amount).toBe('-150.00');
    const annulled = await payslip(run2, caro);
    expect(annulled.of('SALARIO')?.amount).toBe('450.00');
    expect(annulled.of('VACACIONES_NO_TOMADAS')?.amount).toBe('-450.00');
    await post(`/payroll-runs/${run2}/approve`, admin).expect(200);

    const list = await request(http)
      .get(`/api/v1/companies/${companyId}/absences?employeeId=${beto}`)
      .set(rrhh)
      .expect(200);
    expect(list.body.data[0]).toMatchObject({
      daysToReturn: 0,
      returns: [{ payrollRunId: run2, days: 5 }],
      payment: { days: 15 },
    });
    expect((await detail(run1)).adjustments).toHaveLength(4);
    expect((await detail(run1)).adjustments).toContainEqual(
      expect.objectContaining({
        employeeId: beto,
        kind: 'vacaciones_no_tomadas',
        amount: '150.00',
      }),
    );
  });

  it('keeps the vacation pay as the salary of days already discounted', async () => {
    run3 = await newRun('2027-01-01', '2027-01-15');
    // Beto worked from the 21st: 5 of those days were discounted as vacation.
    const ended = (
      await absence(beto, 'end', { endDate: '2026-12-20' }).expect(200)
    ).body.data;
    expect(ended).toMatchObject({ days: 5, daysToReturn: 0 });
    await calculate(run3);
    const slip = await payslip(run3, beto);
    expect(slip.of('SALARIO')?.amount).toBe('450.00');
    // Not taken back twice either.
    expect(slip.of('VACACIONES_NO_TOMADAS')).toBeUndefined();
    expect(
      (await payslip(run3, caro)).of('VACACIONES_NO_TOMADAS'),
    ).toBeUndefined();
  });

  it('records the adjustment in the audit log (FR-CIC-13)', async () => {
    const { db, pool } = createDb(e2e.adminUrl);
    try {
      const { rows } = await db.execute<{ after: object }>(
        sql`select after from audit_log where action like '%novelt%' and after->>'kind' = 'ajuste_salario_faltante'`,
      );
      expect(rows[0].after).toMatchObject({
        adjustsRunId: run1,
        amount: '60.00',
      });
    } finally {
      await pool.end();
    }
  });
});
