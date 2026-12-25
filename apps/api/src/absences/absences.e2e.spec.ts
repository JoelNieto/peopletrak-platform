/**
 * Absences end to end (FRD-06, FR-AUS-01 to 06): register, approve, discount
 * the unpaid days in payroll once each, and shorten or annul them.
 * Runs only when TEST_DATABASE_URL is set (superuser), on its own
 * `<name>_absences` database.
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
  result: { lines: { code: string; amount: string; formula: string }[] };
}

describe.skipIf(!base)('absences (e2e)', () => {
  let e2e: E2eApp;
  let http: App;
  let admin: Record<string, string>;
  let rrhh: Record<string, string>;
  let consulta: Record<string, string>;
  let companyId: string;
  let ana: string;
  let beto: string;
  let caro: string;
  let run1: string;
  let run2: string;
  let run3: string;
  let anaAbsence: string;

  const api = (url: string) => `/api/v1${url}`;
  const post = (url: string, auth: Record<string, string>, body?: object) =>
    request(http).post(api(url)).set(auth).send(body);
  const absencesUrl = (rest = '') => `/companies/${companyId}/absences${rest}`;
  const register = async (
    employeeId: string,
    type: string,
    startDate: string,
    endDate: string,
    more: object = {},
  ) =>
    (
      await post(absencesUrl(), rrhh, {
        employeeId,
        type,
        startDate,
        endDate,
        ...more,
      }).expect(201)
    ).body.data;
  const approve = async (id: string) =>
    (await post(absencesUrl(`/${id}/approve`), rrhh).expect(200)).body.data;
  const newRun = async (
    periodStart: string,
    payDate: string,
    cutoffDate?: string,
  ) =>
    (
      await post(`/companies/${companyId}/payroll-runs`, rrhh, {
        periodStart,
        payDate,
        cutoffDate,
      }).expect(201)
    ).body.data.id as string;
  const calculate = (run: string) =>
    post(`/payroll-runs/${run}/calculate`, rrhh).expect(200);
  const toReview = async (run: string) => {
    await calculate(run);
    await post(`/payroll-runs/${run}/submit`, rrhh).expect(200);
  };
  const detail = async (run: string) =>
    (
      await request(http)
        .get(api(`/payroll-runs/${run}`))
        .set(rrhh)
        .expect(200)
    ).body.data;
  const salary = async (run: string, employee: string) => {
    const line = (await detail(run)).lines.find(
      (l: Line) => l.employeeId === employee,
    ) as Line;
    return line.result.lines.find((l) => l.code === 'SALARIO') as {
      amount: string;
      formula: string;
    };
  };

  beforeAll(async () => {
    e2e = await startE2eApp(base as string, 'absences', { legalTables: true });
    http = e2e.http;
    admin = await onboardAdmin(http, 'admin@ausencias.test', 'Grupo Ausente');
    const company = await post('/companies', admin, {
      legalName: 'Clínica La Ausencia, S.A.',
      ruc: '155600005-2-2018',
      dv: '12',
      cssEmployerNumber: '87-000-5555',
      riskRate: '0.98',
      payFrequency: 'quincenal',
    }).expect(201);
    companyId = company.body.data.id;
    const hire = async (firstName: string, idDocument: string) =>
      (
        await post(`/companies/${companyId}/employees`, admin, {
          firstName,
          lastName: 'Batista',
          idDocument,
          hireDate: '2024-01-15',
          position: 'Cajero',
          monthlySalary: '900',
        }).expect(201)
      ).body.data.id as string;
    ana = await hire('Ana', '8-700-4001');
    beto = await hire('Beto', '8-700-4002');
    caro = await hire('Caro', '8-700-4003');
    rrhh = await addMember(http, admin, 'rrhh@ausencias.test', 'rrhh', [
      companyId,
    ]);
    consulta = await addMember(
      http,
      admin,
      'consulta@ausencias.test',
      'consulta',
    );
  });

  afterAll(async () => {
    await e2e?.app.close();
  });

  it('offers the types of the legal table and the active staff (FR-AUS-05)', async () => {
    const types = await request(http)
      .get(api(absencesUrl('/types')))
      .set(consulta)
      .expect(200);
    expect(types.body.data.map((t: { code: string }) => t.code)).toEqual([
      'vacaciones',
      'incapacidad',
      'maternidad',
      'licencia_sin_sueldo',
      'permiso_remunerado',
      'injustificada',
    ]);
    const staff = await request(http)
      .get(api(absencesUrl('/staff')))
      .set(rrhh)
      .expect(200);
    expect(
      staff.body.data.map((s: { firstName: string }) => s.firstName),
    ).toEqual(['Ana', 'Beto', 'Caro']);
  });

  it('validates the data and the permissions', async () => {
    const body = {
      employeeId: ana,
      type: 'injustificada',
      startDate: '2026-11-17',
      endDate: '2026-11-18',
    };
    const field = async (over: object) =>
      (await post(absencesUrl(), rrhh, { ...body, ...over }).expect(400)).body
        .fields;
    expect(await field({ endDate: '2026-11-16' })).toEqual({
      endDate: 'El último día no puede ser anterior al primero.',
    });
    expect(await field({ endDate: '2027-11-30' })).toEqual({
      endDate: 'Una ausencia dura hasta un año; registra el resto aparte.',
    });
    expect(
      await field({ startDate: '2062-01-01', endDate: '2062-01-02' }),
    ).toHaveProperty('endDate');
    expect(await field({ startDate: '2023-12-01' })).toHaveProperty('endDate');
    expect(
      await field({ startDate: '2024-01-10', endDate: '2024-01-20' }),
    ).toEqual({
      startDate: 'Ingresó el 15 ene 2024: elige una fecha desde ese día.',
    });
    expect(
      await field({ startDate: '2025-12-30', endDate: '2025-12-31' }),
    ).toHaveProperty('startDate');
    expect(await field({ type: 'siesta' })).toEqual({
      type: 'Elige un tipo de ausencia.',
    });
    expect(await field({ type: 'incapacidad' })).toEqual({
      certificate: 'Escribe el número del certificado.',
    });

    await post(absencesUrl(), consulta, body).expect(403);
    const other = await onboardAdmin(http, 'admin@otra-aus.test', 'Otra');
    await post(absencesUrl(), other, body).expect(404);
    await request(http).get(api(absencesUrl())).set(other).expect(404);
  });

  it('changes no payroll until it is approved (FR-AUS-01/02)', async () => {
    const absence = await register(
      ana,
      'injustificada',
      '2026-11-17',
      '2026-11-18',
      { notes: 'No avisó' },
    );
    expect(absence).toMatchObject({
      status: 'registrada',
      typeLabel: 'Ausencia injustificada',
      days: 2,
      unpaidDays: 2,
      notes: 'No avisó',
      discounts: [],
    });
    anaAbsence = absence.id;
    run1 = await newRun('2026-11-16', '2026-11-30');
    await calculate(run1);
    expect((await salary(run1, ana)).amount).toBe('450.00');

    const approved = await approve(anaAbsence);
    expect(approved).toMatchObject({
      status: 'aprobada',
      reopenedRunIds: [run1],
    });
    await calculate(run1);
    expect(await salary(run1, ana)).toMatchObject({
      amount: '390.00', // 450 − 900 ÷ 30 × 2
      formula:
        '900.00 ÷ 2 − 900.00 ÷ 30 × 2 días (Ausencia injustificada, 17 nov 2026 al 18 nov 2026)',
    });
  });

  it('refuses overlaps and changes to an approved absence', async () => {
    const overlap = await post(absencesUrl(), rrhh, {
      employeeId: ana,
      type: 'permiso_remunerado',
      startDate: '2026-11-18',
      endDate: '2026-11-20',
    }).expect(409);
    expect(overlap.body.code).toBe('ABSENCE_OVERLAP');
    const edit = await request(http)
      .patch(api(absencesUrl(`/${anaAbsence}`)))
      .set(rrhh)
      .send({
        type: 'injustificada',
        startDate: '2026-11-17',
        endDate: '2026-11-17',
      })
      .expect(409);
    expect(edit.body.code).toBe('INVALID_ABSENCE_TRANSITION');
    await post(absencesUrl(`/${anaAbsence}/approve`), rrhh).expect(409);
  });

  it('pays the first days of an incapacidad, or the ones of the certificate', async () => {
    const sick = await register(
      beto,
      'incapacidad',
      '2026-11-16',
      '2026-11-20',
      { certificate: 'C-123' },
    );
    expect(sick).toMatchObject({
      employerDays: 3,
      unpaidDays: 2,
      certificate: 'C-123',
    });
    const edited = await request(http)
      .patch(api(absencesUrl(`/${sick.id}`)))
      .set(rrhh)
      .send({
        type: 'incapacidad',
        startDate: '2026-11-16',
        endDate: '2026-11-20',
        certificate: 'C-123',
        employerDays: 1,
      })
      .expect(200);
    expect(edited.body.data).toMatchObject({ unpaidDays: 4 });
    expect(edited.body.data.reopenedRunIds).toEqual([]);
    await approve(sick.id);
    // A paid leave never changes the salary, nor reopens a run.
    const paid = await register(
      caro,
      'permiso_remunerado',
      '2026-11-23',
      '2026-11-25',
      { employerDays: 0 },
    );
    expect(paid).toMatchObject({ employerDays: null, unpaidDays: 0 });
    await calculate(run1);
    expect((await approve(paid.id)).reopenedRunIds).toEqual([]);
    expect((await salary(run1, beto)).amount).toBe('330.00'); // 450 − 30 × 4
    expect((await salary(run1, caro)).amount).toBe('450.00');
  });

  it('records the discounted days on approval; then it cannot be annulled', async () => {
    await toReview(run1);
    await post(`/payroll-runs/${run1}/approve`, admin).expect(200);
    const list = await request(http)
      .get(api(absencesUrl(`?employeeId=${ana}`)))
      .set(consulta)
      .expect(200);
    expect(list.body.data[0].discounts).toEqual([
      {
        payrollRunId: run1,
        periodStart: '2026-11-16',
        periodEnd: '2026-11-30',
        days: 2,
        lastDay: '2026-11-18',
      },
    ]);
    const cancel = await post(absencesUrl(`/${anaAbsence}/cancel`), rrhh, {
      reason: 'Error',
    }).expect(409);
    expect(cancel.body.code).toBe('ABSENCE_DISCOUNTED');
    const end = await post(absencesUrl(`/${anaAbsence}/end`), rrhh, {
      endDate: '2026-11-17',
    }).expect(400);
    expect(end.body.fields.endDate).toContain('ya descontó hasta el 18 nov');
  });

  it('moves days of a closed period, or after the cut-off, to the next run (RN-AUS-02, #24)', async () => {
    const late = await register(
      ana,
      'injustificada',
      '2026-11-30',
      '2026-11-30',
    );
    await approve(late.id);
    const around = await register(
      beto,
      'licencia_sin_sueldo',
      '2026-12-09',
      '2026-12-12',
    );
    await approve(around.id);
    run2 = await newRun('2026-12-01', '2026-12-15', '2026-12-10');
    run3 = await newRun('2026-12-16', '2026-12-31');
    await toReview(run2);
    expect(await salary(run2, ana)).toMatchObject({
      amount: '420.00',
      formula: expect.stringContaining('30 nov 2026'),
    });
    expect((await salary(run2, beto)).amount).toBe('390.00'); // 9 and 10 dic

    // Calculated before run 2 closes, run 3 takes the late day too…
    await toReview(run3);
    expect((await salary(run3, ana)).amount).toBe('420.00');
    await post(`/payroll-runs/${run2}/approve`, admin).expect(200);
    // …so it has to be calculated again: a day is never discounted twice.
    const stale = await post(`/payroll-runs/${run3}/approve`, admin).expect(
      409,
    );
    expect(stale.body.code).toBe('ABSENCES_CHANGED');
    await post(`/payroll-runs/${run3}/return`, admin, {
      comment: 'Recalcular',
    }).expect(200);
    await calculate(run3);
    expect((await salary(run3, ana)).amount).toBe('450.00');
    expect((await salary(run3, beto)).amount).toBe('390.00'); // 11 and 12 dic
  });

  it('pays nothing in a period entirely on leave, and lets it end earlier', async () => {
    const leave = await register(
      caro,
      'maternidad',
      '2026-12-16',
      '2027-03-31',
    );
    expect(leave.warning).toBe('Pasa de los 98 días con derecho.');
    expect((await approve(leave.id)).reopenedRunIds).toEqual([run3]);
    await calculate(run3);
    expect((await salary(run3, caro)).amount).toBe('0.00');

    await post(absencesUrl(`/${leave.id}/end`), rrhh, {
      endDate: '2027-04-10',
    }).expect(400);
    const ended = await post(absencesUrl(`/${leave.id}/end`), rrhh, {
      endDate: '2026-12-17',
    }).expect(200);
    expect(ended.body.data).toMatchObject({
      endDate: '2026-12-17',
      reopenedRunIds: [run3],
    });
    await calculate(run3);
    expect((await salary(run3, caro)).amount).toBe('390.00');

    await post(absencesUrl(`/${leave.id}/cancel`), rrhh, {
      reason: ' ',
    }).expect(400);
    const cancelled = await post(absencesUrl(`/${leave.id}/cancel`), rrhh, {
      reason: 'Registrada por error',
    }).expect(200);
    expect(cancelled.body.data).toMatchObject({
      status: 'anulada',
      cancelledReason: 'Registrada por error',
      reopenedRunIds: [run3],
    });
    await calculate(run3);
    expect((await salary(run3, caro)).amount).toBe('450.00');
    await post(absencesUrl(`/${leave.id}/approve`), rrhh).expect(409);
  });

  it('lists by status with the count of each', async () => {
    const res = await request(http)
      .get(api(absencesUrl('?status=aprobada&pageSize=2')))
      .set(consulta)
      .expect(200);
    expect(res.body.data).toHaveLength(2);
    expect(res.body.meta).toMatchObject({
      total: 5,
      counts: { registrada: 0, aprobada: 5, anulada: 1, todas: 6 },
    });
    await post(
      absencesUrl('/00000000-0000-4000-8000-000000000000/approve'),
      rrhh,
    ).expect(404);
  });

  it('records every step in the audit log, without health data (FR-AUS-06)', async () => {
    const { db, pool } = createDb(e2e.adminUrl);
    try {
      const { rows } = await db.execute<{ action: string; after: object }>(
        sql`select action, after from audit_log where entity_type = 'absence' order by id`,
      );
      expect(new Set(rows.map((r) => r.action))).toEqual(
        new Set([
          'absence.create',
          'absence.approve',
          'absence.update',
          'absence.end',
          'absence.cancel',
        ]),
      );
      expect(JSON.stringify(rows)).not.toContain('C-123');
    } finally {
      await pool.end();
    }
  });
});
