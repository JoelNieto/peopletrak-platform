/**
 * Loans and recurring deductions end to end (FRD-05, FR-NOV-02): register
 * them on an employee, discount the cuota in each calculated run, take it off
 * the saldo only when a run is approved, and cap it at the available net.
 * Runs only when TEST_DATABASE_URL is set (superuser), on its own
 * `<name>_deductions` database.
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

interface Deduction {
  id: string;
  status: string;
  balance: string;
  installment: string;
  movements: { amount: string; balanceAfter: string; periodEnd: string }[];
  reopenedRunIds?: string[];
}
interface Line {
  employeeId: string;
  net: string;
  alerts: { code: string; message: string }[];
  result: { lines: { code: string; amount: string; formula: string }[] };
}

describe.skipIf(!base)('recurring deductions (e2e)', () => {
  let e2e: E2eApp;
  let http: App;
  let admin: Record<string, string>;
  let rrhh: Record<string, string>;
  let consulta: Record<string, string>;
  let companyId: string;
  let ana: string;
  let beto: string;
  let anaLoan: string;
  let betoLoan: string;
  const runs: string[] = [];

  const api = (url: string) => `/api/v1${url}`;
  const deductionsUrl = (employee: string, company = companyId) =>
    api(`/companies/${company}/employees/${employee}/recurring-deductions`);
  const post = (url: string, auth: Record<string, string>, body?: object) =>
    request(http).post(api(url)).set(auth).send(body);
  const list = async (employee: string): Promise<Deduction[]> =>
    (await request(http).get(deductionsUrl(employee)).set(consulta).expect(200))
      .body.data;
  const detail = async (run: string) =>
    (
      await request(http)
        .get(api(`/payroll-runs/${run}`))
        .set(consulta)
    ).body.data;
  const lineOf = async (run: string, employee: string): Promise<Line> =>
    (await detail(run)).lines.find((l: Line) => l.employeeId === employee);
  const deductionLine = (line: Line, code = 'PRESTAMO') =>
    line.result.lines.find((l) => l.code === code);
  const newRun = async (periodStart: string, payDate: string) => {
    const res = await post(`/companies/${companyId}/payroll-runs`, rrhh, {
      periodStart,
      payDate,
    }).expect(201);
    runs.push(res.body.data.id);
    return res.body.data.id as string;
  };
  const toReview = async (run: string) => {
    await post(`/payroll-runs/${run}/calculate`, rrhh).expect(200);
    await post(`/payroll-runs/${run}/submit`, rrhh).expect(200);
  };

  beforeAll(async () => {
    e2e = await startE2eApp(base as string, 'deductions', {
      legalTables: true,
    });
    http = e2e.http;
    admin = await onboardAdmin(http, 'admin@descuentos.test', 'Grupo Cuota');
    const company = await request(http)
      .post(api('/companies'))
      .set(admin)
      .send({
        legalName: 'Ferretería La Cuota, S.A.',
        ruc: '155600003-2-2018',
        dv: '12',
        cssEmployerNumber: '87-000-3333',
        riskRate: '0.98',
        payFrequency: 'quincenal',
      })
      .expect(201);
    companyId = company.body.data.id;
    const hire = async (body: Record<string, string>) =>
      (
        await request(http)
          .post(api(`/companies/${companyId}/employees`))
          .set(admin)
          .send({ hireDate: '2024-01-15', position: 'Cajero', ...body })
          .expect(201)
      ).body.data.id as string;
    ana = await hire({
      firstName: 'Ana',
      lastName: 'Batista',
      idDocument: '8-700-3001',
      monthlySalary: '1300',
    });
    beto = await hire({
      firstName: 'Beto',
      lastName: 'Cedeño',
      idDocument: '8-700-3002',
      monthlySalary: '600',
    });
    rrhh = await addMember(http, admin, 'rrhh@descuentos.test', 'rrhh', [
      companyId,
    ]);
    consulta = await addMember(
      http,
      admin,
      'consulta@descuentos.test',
      'consulta',
    );
  });

  afterAll(async () => {
    await e2e?.app.close();
  });

  it('validates the data and the permissions', async () => {
    const bad = await request(http)
      .post(deductionsUrl(ana))
      .set(rrhh)
      .send({ kind: 'acreedor', description: ' ', installment: 'abc' })
      .expect(400);
    expect(bad.body.fields).toEqual({
      description: 'Describe el descuento.',
      installment: 'Escribe la cuota, por ejemplo 50.00.',
      startDate: 'Indica desde cuándo se descuenta.',
      originalAmount: 'Escribe el monto total, por ejemplo 600.00.',
    });
    const over = await request(http)
      .post(deductionsUrl(ana))
      .set(rrhh)
      .send({
        kind: 'acreedor',
        description: 'Cooperativa',
        installment: '300',
        originalAmount: '200',
        startDate: '2026-11-01',
      })
      .expect(400);
    expect(over.body.fields).toEqual({
      creditor: 'Escribe el acreedor.',
      installment: 'La cuota no puede ser mayor que el monto total.',
    });
    const early = await request(http)
      .post(deductionsUrl(ana))
      .set(rrhh)
      .send({
        kind: 'prestamo',
        description: 'Préstamo',
        installment: '50',
        originalAmount: '200',
        startDate: '2023-12-31',
      })
      .expect(400);
    expect(early.body.fields.startDate).toBe(
      'Ingresó el 15 ene 2024: elige una fecha desde ese día.',
    );

    const body = {
      kind: 'prestamo',
      description: 'Préstamo',
      installment: '50',
      originalAmount: '200',
      startDate: '2026-11-01',
    };
    await request(http)
      .post(deductionsUrl(ana))
      .set(consulta)
      .send(body)
      .expect(403);
    // Viewing needs salarios.ver, which consulta has; nobody outside the org sees it.
    const other = await onboardAdmin(http, 'admin@otra-cuota.test', 'Otra');
    await request(http).get(deductionsUrl(ana)).set(other).expect(404);
    await request(http)
      .post(deductionsUrl(ana))
      .set(other)
      .send(body)
      .expect(404);
    // A member of another company is kept out too.
    const second = await request(http)
      .post(api('/companies'))
      .set(admin)
      .send({
        legalName: 'Otra Empresa, S.A.',
        ruc: '155600004-2-2018',
        dv: '12',
        cssEmployerNumber: '87-000-4444',
        riskRate: '0.98',
        payFrequency: 'quincenal',
      })
      .expect(201);
    const scoped = await addMember(
      http,
      admin,
      'scoped@descuentos.test',
      'rrhh',
      [second.body.data.id],
    );
    await request(http).get(deductionsUrl(ana)).set(scoped).expect(404);
  });

  it('registers a loan and a creditor deduction with their saldo', async () => {
    const loan = await request(http)
      .post(deductionsUrl(ana))
      .set(rrhh)
      .send({
        kind: 'prestamo',
        creditor: 'Caja de Ahorros',
        description: 'Préstamo personal',
        installment: '100',
        originalAmount: '250',
        startDate: '2026-11-01',
      })
      .expect(201);
    expect(loan.body.data).toMatchObject({
      kind: 'prestamo',
      creditor: 'Caja de Ahorros',
      installment: '100.00',
      originalAmount: '250.00',
      balance: '250.00',
      status: 'activo',
      movements: [],
      reopenedRunIds: [],
    });
    anaLoan = loan.body.data.id;
    const heavy = await request(http)
      .post(deductionsUrl(beto))
      .set(rrhh)
      .send({
        kind: 'acreedor',
        creditor: 'Cooperativa Esperanza',
        description: 'Cuota de la cooperativa',
        installment: '400',
        originalAmount: '1000',
        startDate: '2026-11-01',
      })
      .expect(201);
    betoLoan = heavy.body.data.id;
    expect((await list(ana)).map((d) => d.id)).toEqual([anaLoan]);
  });

  it('discounts the cuota on calculate, with its formula, and leaves the saldo alone', async () => {
    const run1 = await newRun('2026-11-16', '2026-11-30');
    await post(`/payroll-runs/${run1}/calculate`, rrhh).expect(200);

    const anaLine = await lineOf(run1, ana);
    expect(deductionLine(anaLine)).toMatchObject({
      amount: '100.00',
      formula: 'Cuota B/. 100.00 · Saldo pendiente B/. 150.00',
    });
    // 650.00 − CSS 63.38 − SE 8.13 − ISR 34.04 − 100.00
    expect(anaLine.net).toBe('444.45');
    expect(anaLine.alerts.map((a) => a.code)).not.toContain(
      'RECURRING_DEDUCTION_CAPPED',
    );

    // Beto: net before the cuota is 267.00; the cuota of 400.00 is cut to that.
    const betoLine = await lineOf(run1, beto);
    expect(deductionLine(betoLine, 'ACREEDOR')).toMatchObject({
      amount: '267.00',
    });
    expect(betoLine.net).toBe('0.00');
    const capped = betoLine.alerts.filter(
      (a) => a.code === 'RECURRING_DEDUCTION_CAPPED',
    );
    expect(capped).toHaveLength(1);
    expect(capped[0].message).toBe(
      'Acreedor · Cooperativa Esperanza: se descontó B/. 267.00 de B/. 400.00 para que el neto no quede en negativo. La diferencia sigue en el saldo.',
    );

    // Calculating never moves a saldo.
    expect((await list(ana))[0].balance).toBe('250.00');
    expect((await list(beto))[0].balance).toBe('1000.00');
  });

  it('takes the cuota off the saldo only when the run is approved, with a movement', async () => {
    const [run1] = runs;
    await post(`/payroll-runs/${run1}/submit`, rrhh).expect(200);
    expect((await list(ana))[0].balance).toBe('250.00');
    await post(`/payroll-runs/${run1}/approve`, admin).expect(200);

    const [a] = await list(ana);
    expect(a).toMatchObject({ balance: '150.00', status: 'activo' });
    expect(a.movements).toMatchObject([
      { amount: '100.00', balanceAfter: '150.00', periodEnd: '2026-11-30' },
    ]);
    // What wasn't deducted from Beto stays in the saldo.
    const [b] = await list(beto);
    expect(b.balance).toBe('733.00');
    expect(b.movements[0]).toMatchObject({ amount: '267.00' });
  });

  it('refuses to approve a run whose saldos changed, until it is calculated again', async () => {
    // Two runs calculated from the same saldo: the first approval makes the other stale.
    const run2 = await newRun('2026-12-01', '2026-12-15');
    const run3 = await newRun('2026-12-16', '2026-12-31');
    await toReview(run2);
    await toReview(run3);
    await post(`/payroll-runs/${run2}/approve`, admin).expect(200);
    expect((await list(ana))[0].balance).toBe('50.00');

    const stale = await post(`/payroll-runs/${run3}/approve`, admin).expect(
      409,
    );
    expect(stale.body.code).toBe('RECURRING_DEDUCTIONS_CHANGED');
    expect(stale.body.message).toMatch(/vuelve a calcularla/);
    // Nothing moved.
    expect((await list(ana))[0].balance).toBe('50.00');

    await post(`/payroll-runs/${run3}/return`, admin, {
      comment: 'Cambió el saldo del préstamo.',
    }).expect(200);
    await toReview(run3);
    // The last cuota is what is left: 50.00, not 100.00.
    expect(deductionLine(await lineOf(run3, ana))).toMatchObject({
      amount: '50.00',
      formula:
        'Cuota B/. 100.00 · se descuenta B/. 50.00 · Saldo pendiente B/. 0.00',
    });
    await post(`/payroll-runs/${run3}/approve`, admin).expect(200);
    const [a] = await list(ana);
    expect(a).toMatchObject({ balance: '0.00', status: 'pagado' });
    expect(a.movements.map((m) => m.amount)).toEqual([
      '50.00',
      '100.00',
      '100.00',
    ]);
  });

  it('stops discounting once paid off, and refuses to change what ended', async () => {
    const run4 = await newRun('2027-01-01', '2027-01-15');
    await post(`/payroll-runs/${run4}/calculate`, rrhh).expect(200);
    expect(deductionLine(await lineOf(run4, ana))).toBeUndefined();
    // Beto still owes, and keeps being capped.
    expect(deductionLine(await lineOf(run4, beto), 'ACREEDOR')).toBeDefined();

    const ended = await request(http)
      .patch(`${deductionsUrl(ana)}/${anaLoan}`)
      .set(rrhh)
      .send({ description: 'x', installment: '10', startDate: '2026-11-01' })
      .expect(409);
    expect(ended.body.code).toBe('DEDUCTION_ENDED');
    await request(http)
      .post(`${deductionsUrl(ana)}/${anaLoan}/close`)
      .set(rrhh)
      .send({ reason: 'x' })
      .expect(409);
  });

  it('sends calculated runs back to draft when a deduction changes or closes (RN-NOV-07)', async () => {
    const run4 = runs[3];
    expect((await detail(run4)).status).toBe('calculada');

    const over = await request(http)
      .patch(`${deductionsUrl(beto)}/${betoLoan}`)
      .set(rrhh)
      .send({
        description: 'Cuota',
        installment: '1000.01',
        startDate: '2026-11-01',
      })
      .expect(400);
    expect(over.body.fields.installment).toBe(
      'La cuota no puede ser mayor que el monto total.',
    );

    const moved = await request(http)
      .patch(`${deductionsUrl(beto)}/${betoLoan}`)
      .set(rrhh)
      .send({
        description: 'Cuota',
        installment: '50',
        startDate: '2026-11-01',
      })
      .expect(200);
    expect(moved.body.data).toMatchObject({
      installment: '50.00',
      balance: '199.00',
      reopenedRunIds: [run4],
    });
    expect((await detail(run4)).status).toBe('borrador');

    // The start date does not move once it has been discounted.
    const started = await request(http)
      .patch(`${deductionsUrl(beto)}/${betoLoan}`)
      .set(rrhh)
      .send({
        description: 'Cuota',
        installment: '50',
        startDate: '2026-12-01',
      })
      .expect(409);
    expect(started.body.code).toBe('DEDUCTION_STARTED');

    await post(`/payroll-runs/${run4}/calculate`, rrhh).expect(200);
    // 50.00 now fits in the net: no alert.
    const line = await lineOf(run4, beto);
    expect(deductionLine(line, 'ACREEDOR')?.amount).toBe('50.00');
    expect(line.alerts.map((a) => a.code)).not.toContain(
      'RECURRING_DEDUCTION_CAPPED',
    );

    const closed = await request(http)
      .post(`${deductionsUrl(beto)}/${betoLoan}/close`)
      .set(rrhh)
      .send({ reason: 'Renunció y liquidó con la cooperativa' })
      .expect(201);
    expect(closed.body.data).toMatchObject({
      status: 'cerrado',
      balance: '199.00',
      closedReason: 'Renunció y liquidó con la cooperativa',
      reopenedRunIds: [run4],
    });
    await post(`/payroll-runs/${run4}/calculate`, rrhh).expect(200);
    expect(deductionLine(await lineOf(run4, beto), 'ACREEDOR')).toBeUndefined();
  });

  it('does not touch décimo runs', async () => {
    // An active deduction exists for Ana again; the décimo ignores it.
    await request(http)
      .post(deductionsUrl(ana))
      .set(rrhh)
      .send({
        kind: 'descuento_recurrente',
        description: 'Cuota sindical',
        installment: '10',
        originalAmount: '100',
        startDate: '2027-01-01',
      })
      .expect(201);
    const decimo = await post(`/companies/${companyId}/payroll-runs`, rrhh, {
      kind: 'decimo',
      year: 2026,
      partida: 3,
    }).expect(201);
    await post(`/payroll-runs/${decimo.body.data.id}/calculate`, rrhh).expect(
      200,
    );
    const line = await lineOf(decimo.body.data.id, ana);
    expect(
      line.result.lines.some((l) => l.code === 'DESCUENTO_RECURRENTE'),
    ).toBe(false);
  });

  it('limits the total to the legal % of the gross once the table sets one', async () => {
    const run4 = runs[3];
    const setLimit = async (value: string) => {
      const db = createDb(e2e.adminUrl);
      try {
        await db.db.execute(
          sql`update legal_table_versions set data = ${JSON.stringify({ maxPercentOfGross: value === 'null' ? null : value })}::jsonb where code = 'recurringDeductionLimit'`,
        );
      } finally {
        await db.pool.end();
      }
    };
    await setLimit('1');
    try {
      // 1% × 650.00 = 6.50 of the 10.00 cuota.
      await post(`/payroll-runs/${run4}/calculate`, rrhh).expect(200);
      const line = await lineOf(run4, ana);
      expect(deductionLine(line, 'DESCUENTO_RECURRENTE')).toMatchObject({
        amount: '6.50',
      });
      expect(line.alerts.map((a) => a.code)).toContain(
        'DEDUCTION_LIMIT_CAPPED',
      );
      expect((await detail(run4)).tableVersions.recurringDeductionLimit).toBe(
        'Descuentos recurrentes 2026',
      );
    } finally {
      await setLimit('null');
    }
    await post(`/payroll-runs/${run4}/calculate`, rrhh).expect(200);
    expect(
      deductionLine(await lineOf(run4, ana), 'DESCUENTO_RECURRENTE')?.amount,
    ).toBe('10.00');
  });

  it('keeps the saldo history immutable and isolated by tenant, in the database', async () => {
    const db = createDb(e2e.adminUrl);
    try {
      await expect(
        db.db.execute(sql`update recurring_deduction_movements set amount = 1`),
      ).rejects.toThrow();
      await expect(
        db.db.execute(
          sql`update recurring_deductions set balance = balance + 1 where id = ${betoLoan}`,
        ),
      ).rejects.toThrow();
      await expect(
        db.db.execute(sql`delete from recurring_deductions`),
      ).rejects.toThrow();
    } finally {
      await db.pool.end();
    }
  });

  it('records every change in the audit log', async () => {
    const db = createDb(e2e.adminUrl);
    try {
      let actions: string[] = [];
      for (let i = 0; i < 20; i++) {
        const rows = await db.db.execute<{ action: string }>(
          sql`select action from audit_log where entity_type = 'recurring_deduction' order by id`,
        );
        actions = rows.rows.map((r) => r.action);
        if (actions.length >= 5) break;
        await new Promise((r) => setTimeout(r, 100));
      }
      expect(actions.sort()).toEqual([
        'recurring_deduction.close',
        'recurring_deduction.create',
        'recurring_deduction.create',
        'recurring_deduction.create',
        'recurring_deduction.update',
      ]);
      const close = await db.db.execute<{
        before: { balance: string; status: string };
        after: { status: string };
        reason: string;
      }>(
        sql`select before, after, reason from audit_log where action = 'recurring_deduction.close'`,
      );
      expect(close.rows[0].before).toMatchObject({
        balance: '199.00',
        status: 'activo',
      });
      expect(close.rows[0].after.status).toBe('cerrado');
      expect(close.rows[0].reason).toBe(
        'Renunció y liquidó con la cooperativa',
      );
    } finally {
      await db.pool.end();
    }
  });
});
