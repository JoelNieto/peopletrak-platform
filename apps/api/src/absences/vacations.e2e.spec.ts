/**
 * Vacations end to end (FRD-06, FR-VAC-01 to 08): opening balance, approval,
 * payment by the payroll before they start, balances and calendar.
 * Runs only when TEST_DATABASE_URL is set (superuser), on its own
 * `<name>_vacations` database.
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

interface Line {
  employeeId: string;
  alerts: { code: string }[];
  result: {
    lines: { code: string; amount: string; formula: string }[];
    vacationBalance?: { days: number; date: string };
  };
}

describe.skipIf(!base)('vacations (e2e)', () => {
  let e2e: E2eApp;
  let http: App;
  let admin: Record<string, string>;
  let rrhh: Record<string, string>;
  let consulta: Record<string, string>;
  let companyId: string;
  let ana: string;
  let beto: string;
  let caro: string;
  let dani: string;
  let run1: string;
  let run2: string;
  let run3: string;
  let anaVacation: string;

  const api = (url: string) => `/api/v1${url}`;
  const post = (url: string, auth: Record<string, string>, body?: object) =>
    request(http).post(api(url)).set(auth).send(body);
  const absencesUrl = (rest = '') => `/companies/${companyId}/absences${rest}`;
  const vacationsUrl = (rest: string) =>
    `/companies/${companyId}/vacations${rest}`;
  const register = async (
    employeeId: string,
    startDate: string,
    endDate: string,
  ) =>
    (
      await post(absencesUrl(), rrhh, {
        employeeId,
        type: 'vacaciones',
        startDate,
        endDate,
      }).expect(201)
    ).body.data;
  const approve = async (id: string) =>
    (await post(absencesUrl(`/${id}/approve`), rrhh).expect(200)).body.data;
  const opening = (
    employeeId: string,
    body: object,
    auth: Record<string, string> = rrhh,
  ) =>
    request(http)
      .put(api(vacationsUrl(`/balances/${employeeId}/opening`)))
      .set(auth)
      .send(body);
  const newRun = async (periodStart: string, payDate: string) =>
    (
      await post(`/companies/${companyId}/payroll-runs`, rrhh, {
        periodStart,
        payDate,
      }).expect(201)
    ).body.data.id as string;
  const calculate = (run: string) =>
    post(`/payroll-runs/${run}/calculate`, rrhh).expect(200);
  const approveRun = async (run: string) => {
    await calculate(run);
    await post(`/payroll-runs/${run}/submit`, rrhh).expect(200);
    await post(`/payroll-runs/${run}/approve`, admin).expect(200);
  };
  const lineOf = async (run: string, employee: string) => {
    const res = await request(http)
      .get(api(`/payroll-runs/${run}`))
      .set(rrhh)
      .expect(200);
    const line = res.body.data.lines.find(
      (l: Line) => l.employeeId === employee,
    ) as Line;
    const amount = (code: string) =>
      line.result.lines.find((l) => l.code === code)?.amount;
    return {
      ...line,
      salary: amount('SALARIO'),
      vacation: amount('VACACIONES'),
    };
  };

  beforeAll(async () => {
    e2e = await startE2eApp(base as string, 'vacations', { legalTables: true });
    http = e2e.http;
    admin = await onboardAdmin(http, 'admin@vacaciones.test', 'Grupo Descanso');
    companyId = (
      await post('/companies', admin, {
        legalName: 'Hotel Descanso, S.A.',
        ruc: '155600006-2-2018',
        dv: '12',
        cssEmployerNumber: '87-000-6666',
        riskRate: '0.98',
        payFrequency: 'quincenal',
      }).expect(201)
    ).body.data.id;
    const hire = async (firstName: string, idDocument: string) =>
      (
        await post(`/companies/${companyId}/employees`, admin, {
          firstName,
          lastName: 'Rivas',
          idDocument,
          hireDate: '2024-01-15',
          position: 'Recepción',
          monthlySalary: '900',
        }).expect(201)
      ).body.data.id as string;
    ana = await hire('Ana', '8-700-5001');
    beto = await hire('Beto', '8-700-5002');
    caro = await hire('Caro', '8-700-5003');
    dani = await hire('Dani', '8-700-5004');
    rrhh = await addMember(http, admin, 'rrhh@vacaciones.test', 'rrhh', [
      companyId,
    ]);
    consulta = await addMember(
      http,
      admin,
      'consulta@vacaciones.test',
      'consulta',
    );
    run1 = await newRun('2026-12-01', '2026-12-15');
  });

  afterAll(async () => {
    await e2e?.app.close();
  });

  it('sets the opening balance, validated and audited (FR-VAC-08)', async () => {
    const good = { date: '2026-11-30', days: 10 };
    const field = async (over: object) =>
      (await opening(ana, { ...good, ...over }).expect(400)).body.fields;
    expect(await field({ date: '2023-12-31' })).toEqual({
      date: 'Ingresó el 15 ene 2024: elige una fecha desde ese día.',
    });
    expect(await field({ date: '2090-01-01' })).toEqual({
      date: 'La fecha no puede ser futura.',
    });
    expect(await field({ days: 1.234 })).toHaveProperty('days');
    expect(await field({ days: 900 })).toHaveProperty('days');
    await opening(ana, good, consulta).expect(403);
    await opening('00000000-0000-4000-8000-000000000000', good).expect(404);
    await opening(ana, { ...good, days: 8 }).expect(200);
    await opening(ana, good).expect(200);

    const res = await request(http)
      .get(api(vacationsUrl('/balances')))
      .set(consulta)
      .expect(200);
    expect(res.body.meta).toMatchObject({
      total: 4,
      alertDays: 45,
      maxDays: 60,
    });
    const row = (id: string) =>
      res.body.data.find((r: { employeeId: string }) => r.employeeId === id);
    expect(row(ana)).toMatchObject({
      opening: good,
      needsOpening: false,
      level: 'normal',
      taken: 0,
    });
    // Almost 3 years without a vacation on record: over the maximum.
    expect(row(beto)).toMatchObject({
      opening: null,
      needsOpening: true,
      level: 'maximo',
    });

    const { db, pool } = createDb(e2e.adminUrl);
    try {
      const { rows } = await db.execute<{ before: object; after: object }>(
        sql`select before, after from audit_log where action = 'employee.vacation_opening' order by id desc limit 1`,
      );
      expect(rows[0]).toEqual({ before: { ...good, days: 8 }, after: good });
    } finally {
      await pool.end();
    }
  });

  it('is paid in full by the payroll before it starts (FR-VAC-03/04)', async () => {
    await calculate(run1);
    const vacation = await register(ana, '2026-12-16', '2026-12-30');
    expect(vacation).toMatchObject({
      typeLabel: 'Vacaciones',
      days: 15,
      payment: null,
      warning: 'Pasa de los 11.37 días que tendrá disponibles.',
    });
    anaVacation = vacation.id;
    // Began before the first payroll: paid outside Peopletrak.
    await approve((await register(dani, '2026-11-25', '2026-12-05')).id);
    await calculate(run1);
    expect((await lineOf(run1, ana)).vacation).toBeUndefined();

    expect((await approve(anaVacation)).reopenedRunIds).toEqual([run1]);
    await calculate(run1);
    expect(await lineOf(run1, ana)).toMatchObject({
      salary: '450.00',
      vacation: '450.00', // 900 ÷ 30 × 15
    });
    const outside = await lineOf(run1, dani);
    expect(outside).toMatchObject({ salary: '300.00', vacation: undefined });
    expect(outside.alerts.map((a) => a.code)).toContain(
      'VACATION_PAID_OUTSIDE',
    );

    // The run of the vacation itself discounts the days, without paying twice.
    run2 = await newRun('2026-12-16', '2026-12-31');
    await calculate(run2);
    expect(await lineOf(run2, ana)).toMatchObject({
      salary: '0.00',
      vacation: undefined,
    });
  });

  it('cannot change once paid, and the payslip keeps the balance (FR-VAC-07)', async () => {
    await approveRun(run1);
    for (const [step, body] of [
      ['cancel', { reason: 'Cambio de planes' }],
      ['end', { endDate: '2026-12-20' }],
    ] as const) {
      const res = await post(
        absencesUrl(`/${anaVacation}/${step}`),
        rrhh,
        body,
      ).expect(409);
      expect(res.body.code).toBe('VACATION_PAID');
    }
    const list = await request(http)
      .get(api(absencesUrl(`?employeeId=${ana}`)))
      .set(consulta)
      .expect(200);
    expect(list.body.data[0]).toMatchObject({
      warning: null,
      payment: { payrollRunId: run1, periodStart: '2026-12-01' },
    });
    expect((await lineOf(run1, ana)).result.vacationBalance).toEqual({
      days: 11.37, // 10 + the days earned from 1 to 15 dic
      date: '2026-12-15',
    });
    await request(http)
      .get(api(`/payroll-runs/${run1}/payslips/${ana}`))
      .set(admin)
      .expect(200);
  });

  it('pays late approvals next, on the average when it is higher', async () => {
    await post(`/payroll-runs/${run2}/novelties`, rrhh, {
      employeeId: caro,
      kind: 'bonificacion',
      description: 'Meta',
      amount: '300',
    }).expect(201);
    await approveRun(run2);
    expect((await lineOf(run2, ana)).result.vacationBalance?.days).toBeLessThan(
      0,
    );

    run3 = await newRun('2027-01-01', '2027-01-15');
    await approve((await register(beto, '2026-12-21', '2026-12-22')).id);
    await approve((await register(caro, '2027-01-18', '2027-01-20')).id);
    await calculate(run3);
    expect(await lineOf(run3, beto)).toMatchObject({
      salary: '390.00', // 450 − the 2 days already paid as salary
      vacation: '60.00',
    });
    // Caro earned 450 + 450 + 300 in the only month paid: 1,200 a month.
    expect(await lineOf(run3, caro)).toMatchObject({
      salary: '450.00',
      vacation: '120.00',
    });
  });

  it('uses a raise in force on the first day, recalculating the run that pays', async () => {
    const raise = await post(
      `/companies/${companyId}/employees/${caro}/salary-changes`,
      admin,
      { monthlySalary: '1500', validFrom: '2027-01-16', reason: 'Ascenso' },
    ).expect(201);
    expect(raise.body.data.reopenedRunIds).toEqual([run3]);
    await calculate(run3);
    expect(await lineOf(run3, caro)).toMatchObject({
      salary: '450.00',
      vacation: '150.00',
    });
  });

  it('shows who is on vacation in a month (FR-VAC-06)', async () => {
    const month = async (value: string, auth = consulta) =>
      request(http)
        .get(api(vacationsUrl(`/calendar?month=${value}`)))
        .set(auth);
    const res = await month('2026-12');
    expect(
      res.body.data.map((v: { firstName: string; startDate: string }) => [
        v.firstName,
        v.startDate,
      ]),
    ).toEqual([
      ['Ana', '2026-12-16'],
      ['Beto', '2026-12-21'],
      ['Dani', '2026-11-25'],
    ]);
    expect((await month('2026-13')).status).toBe(400);
    const other = await onboardAdmin(http, 'admin@otra-vac.test', 'Otra');
    expect((await month('2026-12', other)).status).toBe(404);
    await request(http)
      .get(api(vacationsUrl('/balances')))
      .set(other)
      .expect(404);
  });
});
