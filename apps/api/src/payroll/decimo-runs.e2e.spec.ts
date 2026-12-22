/**
 * The décimo tercer mes run end to end (FRD-05 FR-DTM-01/02): one per
 * company and partida, its window from the legal table, its earnings from
 * the approved regular runs, no novedades, and its own payslips. Runs only
 * when TEST_DATABASE_URL is set.
 */
import request from 'supertest';
import type { App } from 'supertest/types';
import { type E2eApp, onboardAdmin, startE2eApp } from '../app/e2e.testing';

const base = process.env['TEST_DATABASE_URL'];

const COMPANY = {
  legalName: 'Panadería La Espiga, S.A.',
  ruc: '155700001-2-2020',
  dv: '12',
  cssEmployerNumber: '87-111-2222',
  riskRate: '0.98',
  payFrequency: 'quincenal',
};

interface Line {
  employeeId: string;
  firstName: string;
  gross: string;
  result: { lines: { code: string; amount: string; formula: string }[] };
}

describe.skipIf(!base)('décimo runs (e2e)', () => {
  let e2e: E2eApp;
  let http: App;
  let admin: Record<string, string>;
  let company: string;
  let ana: string;
  let luis: string;
  const regular: string[] = [];
  let decimo: string;

  const runs = () => `/api/v1/companies/${company}/payroll-runs`;
  const post = (path: string, body?: object) =>
    request(http).post(`/api/v1${path}`).set(admin).send(body);

  /** Creates and calculates a regular run; approves it unless told not to. */
  async function regularRun(
    periodStart: string,
    payDate: string,
    novelties: object[] = [],
    approve = true,
  ) {
    const id = (
      await post(`/companies/${company}/payroll-runs`, {
        periodStart,
        payDate,
      }).expect(201)
    ).body.data.id as string;
    for (const n of novelties)
      await post(`/payroll-runs/${id}/novelties`, n).expect(201);
    await post(`/payroll-runs/${id}/calculate`).expect(200);
    if (approve) {
      await post(`/payroll-runs/${id}/submit`).expect(200);
      await post(`/payroll-runs/${id}/approve`).expect(200);
    }
    regular.push(id);
    return id;
  }

  beforeAll(async () => {
    e2e = await startE2eApp(base as string, 'decimo', { legalTables: true });
    http = e2e.http;
    admin = await onboardAdmin(http, 'admin@decimo.test', 'Grupo Espiga');
    company = (
      await request(http)
        .post('/api/v1/companies')
        .set(admin)
        .send(COMPANY)
        .expect(201)
    ).body.data.id;
    const hire = async (body: Record<string, string>) =>
      (
        await request(http)
          .post(`/api/v1/companies/${company}/employees`)
          .set(admin)
          .send({ hireDate: '2026-11-01', position: 'Panadero', ...body })
          .expect(201)
      ).body.data.id as string;
    ana = await hire({
      firstName: 'Ana',
      lastName: 'Batista',
      idDocument: '8-800-2001',
      monthlySalary: '1300',
    });
    luis = await hire({
      firstName: 'Luis',
      lastName: 'Castillo',
      idDocument: '8-800-2002',
      monthlySalary: '900',
    });
    await regularRun('2026-11-01', '2026-11-15', [
      {
        employeeId: ana,
        kind: 'bonificacion',
        amount: '120',
        description: 'Ventas',
      },
      {
        employeeId: luis,
        kind: 'bonificacion_exenta',
        amount: '500',
        description: 'Reparto de utilidades',
      },
    ]);
    await regularRun('2026-11-16', '2026-11-30');
  });

  afterAll(async () => {
    await e2e?.app.close();
  });

  it('creates one run per partida, with the window and pay date of the legal table (FR-DTM-01)', async () => {
    const bad = await post(`/companies/${company}/payroll-runs`, {
      kind: 'decimo',
      year: 2026,
      partida: 4,
    }).expect(400);
    expect(bad.body.fields).toEqual({ partida: 'Elige la partida.' });

    const early = await post(`/companies/${company}/payroll-runs`, {
      kind: 'decimo',
      year: 2026,
      partida: 3,
      payDate: '2026-12-10',
    }).expect(400);
    expect(early.body.fields).toEqual({
      payDate:
        'El décimo se paga después de cerrar la partida, el 15 dic 2026 o más tarde.',
    });

    const res = await post(`/companies/${company}/payroll-runs`, {
      kind: 'decimo',
      year: 2026,
      partida: 3,
    }).expect(201);
    decimo = res.body.data.id;
    expect(res.body.data).toMatchObject({
      kind: 'decimo',
      status: 'borrador',
      periodStart: '2026-08-16',
      periodEnd: '2026-12-15',
      payDate: '2026-12-15',
      cutoffDate: '2026-12-15',
    });

    const twice = await post(`/companies/${company}/payroll-runs`, {
      kind: 'decimo',
      year: 2026,
      partida: 3,
    }).expect(409);
    expect(twice.body).toMatchObject({
      code: 'PAYROLL_PERIOD_EXISTS',
      fields: { partida: 'Esta partida ya tiene planilla.' },
    });

    // The regular 2ª quincena de agosto starts the same day: no clash.
    await post(`/companies/${company}/payroll-runs`, {
      periodStart: '2026-08-16',
      payDate: '2026-08-31',
    }).expect(201);
    const list = await request(http).get(runs()).set(admin).expect(200);
    expect(
      list.body.data.filter((r: { kind: string }) => r.kind === 'decimo'),
    ).toHaveLength(1);
  });

  it('takes no novedades', async () => {
    const res = await post(`/payroll-runs/${decimo}/novelties`, {
      employeeId: ana,
      kind: 'bonificacion',
      amount: '10',
      description: 'No va',
    }).expect(409);
    expect(res.body.code).toBe('NOVELTIES_NOT_ALLOWED');
  });

  it('waits for every regular run of the window to be approved (FR-DTM-02)', async () => {
    // The empty August draft from the previous test is in the window too.
    const augustDraft = (
      await request(http).get(runs()).set(admin).expect(200)
    ).body.data.find(
      (r: { kind: string; periodStart: string }) =>
        r.kind === 'regular' && r.periodStart === '2026-08-16',
    ).id;
    await request(http)
      .delete(`/api/v1/payroll-runs/${augustDraft}`)
      .set(admin)
      .expect(204);

    await regularRun('2026-12-01', '2026-12-15', [], false);
    const res = await post(`/payroll-runs/${decimo}/calculate`).expect(409);
    expect(res.body).toEqual({
      code: 'DECIMO_OPEN_RUNS',
      message:
        'Aprueba primero las planillas del período de la partida: 1ª quincena de diciembre 2026.',
    });
    // The provision leaves it out, and says so.
    const provision = await request(http)
      .get(`/api/v1/companies/${company}/decimo-provision`)
      .query({ year: 2026, partida: 3 })
      .set(admin)
      .expect(200);
    expect(provision.body.data.openRuns).toEqual([
      '1ª quincena de diciembre 2026',
    ]);
    expect(provision.body.data.totals.byMonth).toEqual({ '2026-11': '193.33' });
    const december = regular[regular.length - 1];
    await post(`/payroll-runs/${december}/submit`).expect(200);
    await post(`/payroll-runs/${december}/approve`).expect(200);
  });

  it('shows the décimo accrued per employee and month (FR-DTM-03)', async () => {
    const url = `/api/v1/companies/${company}/decimo-provision`;
    const half = await request(http)
      .get(url)
      .query({ year: 2026 })
      .set(admin)
      .expect(400);
    expect(half.body.fields).toEqual({
      partida: 'Indica el año y la partida, o ninguno.',
    });

    const res = await request(http)
      .get(url)
      .query({ year: 2026, partida: 3 })
      .set(admin)
      .expect(200);
    expect(res.body.data).toEqual({
      year: 2026,
      partida: 3,
      start: '2026-08-16',
      end: '2026-12-15',
      payDate: '2026-12-15',
      months: ['2026-08', '2026-09', '2026-10', '2026-11', '2026-12'],
      employees: [
        {
          employeeId: ana,
          firstName: 'Ana',
          lastName: 'Batista',
          position: 'Panadero',
          // November: 650.00 × 2 + 120.00 bonus = 1,420.00 ÷ 12.
          byMonth: { '2026-11': '118.33', '2026-12': '54.17' },
          earnings: '2070.00',
          provision: '172.50',
        },
        {
          employeeId: luis,
          firstName: 'Luis',
          lastName: 'Castillo',
          position: 'Panadero',
          // His exempt bonus is not counted (#33).
          byMonth: { '2026-11': '75.00', '2026-12': '37.50' },
          earnings: '1350.00',
          provision: '112.50',
        },
      ],
      totals: {
        byMonth: { '2026-11': '193.33', '2026-12': '91.67' },
        earnings: '3420.00',
        provision: '285.00',
      },
      openRuns: [],
      decimoRun: { id: decimo, status: 'borrador' },
    });
  });

  it('pays computable earnings ÷ 12, with the décimo CSS and no Seguro Educativo (FR-DTM-02, FR-PLA-09)', async () => {
    await post(`/payroll-runs/${decimo}/calculate`).expect(200);
    const detail = (
      await request(http)
        .get(`/api/v1/payroll-runs/${decimo}`)
        .set(admin)
        .expect(200)
    ).body.data;
    expect(detail.staff).toEqual([]);
    const byName = Object.fromEntries(
      (detail.lines as Line[]).map((l) => [l.firstName, l]),
    );
    const decimoOf = (l: Line) =>
      l.result.lines.find((p) => p.code === 'DECIMO');
    // Ana: 650.00 × 3 quincenas + 120.00 bonus = 2,070.00 ÷ 12.
    expect(byName['Ana'].gross).toBe('172.50');
    expect(decimoOf(byName['Ana'])?.formula).toBe(
      'Ingresos computables 2026-08-16 – 2026-12-15: 2,070.00 ÷ 12',
    );
    // Luis: 450.00 × 3; his exempt bonus is not salary for the décimo (#33).
    expect(byName['Luis'].gross).toBe('112.50');
    const codes = byName['Ana'].result.lines.map((p) => p.code);
    expect(codes).toEqual([
      'DECIMO',
      'CSS_DECIMO',
      'ISR',
      'CSS_DECIMO_PATRONAL',
    ]);
    expect(
      byName['Ana'].result.lines.find((p) => p.code === 'CSS_DECIMO')?.amount,
    ).toBe('12.51');
  });

  it('goes through the same cycle and gives its own payslips', async () => {
    await post(`/payroll-runs/${decimo}/submit`).expect(200);
    await post(`/payroll-runs/${decimo}/approve`).expect(200);
    const res = await request(http)
      .get(`/api/v1/payroll-runs/${decimo}/payslips/${ana}`)
      .set(admin)
      .buffer(true)
      .parse((r, done) => {
        r.on('data', () => undefined);
        r.on('end', () => done(null, null));
      })
      .expect(200);
    expect(res.headers['content-disposition']).toBe(
      'attachment; filename="155700001-2-2020-decimo-2026-12-15-ana-batista.pdf"',
    );
  });
});
