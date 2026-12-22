/**
 * Payslips and the ACH file end to end (FRD-08): only from an approved run,
 * the same bytes on every download, the ACH total equal to the run's net, and
 * every ACH download audited. Runs only when TEST_DATABASE_URL is set.
 */
import { createDb } from '@peopletrak/db';
import { sql } from 'drizzle-orm';
import { strFromU8, unzipSync } from 'fflate';
import request from 'supertest';
import type { App } from 'supertest/types';
import {
  addMember,
  type E2eApp,
  onboardAdmin,
  startE2eApp,
} from '../../app/e2e.testing';

const base = process.env['TEST_DATABASE_URL'];

const COMPANY = {
  legalName: 'Comercial Las Brisas, S.A.',
  ruc: '155678912-2-2019',
  dv: '45',
  cssEmployerNumber: '87-654-3210',
  riskRate: '0.98',
  payFrequency: 'quincenal',
  address: 'Vía España, Panamá',
};

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Reads a binary response body. */
const binary = (req: request.Test) =>
  req.buffer(true).parse((res, done) => {
    const chunks: Buffer[] = [];
    res.on('data', (c: Buffer) => chunks.push(c));
    res.on('end', () => done(null, Buffer.concat(chunks)));
  });

describe.skipIf(!base)('payslips and ACH (e2e)', () => {
  let e2e: E2eApp;
  let http: App;
  let admin: Record<string, string>;
  let rrhh: Record<string, string>;
  let consulta: Record<string, string>;
  let company: string;
  let ana: string;
  let luis: string;
  let run: string;

  beforeAll(async () => {
    e2e = await startE2eApp(base as string, 'outputs', { legalTables: true });
    http = e2e.http;
    admin = await onboardAdmin(http, 'admin@salidas.test', 'Grupo Brisas');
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
          .send({ hireDate: '2024-01-15', ...body })
          .expect(201)
      ).body.data.id as string;
    ana = await hire({
      firstName: 'Ana',
      lastName: 'Batista Núñez',
      idDocument: '8-700-1001',
      position: 'Bodeguera',
      monthlySalary: '1300',
      bankCode: 'BANCO_GENERAL',
      bankAccountType: 'ahorros',
      bankAccount: '03-72-01-123456-7',
    });
    luis = await hire({
      firstName: 'Luis',
      lastName: 'Castillo',
      idDocument: '8-700-1002',
      position: 'Cajero',
      monthlySalary: '900',
    });
    run = (
      await request(http)
        .post(`/api/v1/companies/${company}/payroll-runs`)
        .set(admin)
        .send({ periodStart: '2027-01-01', payDate: '2027-01-15' })
        .expect(201)
    ).body.data.id;
    await request(http)
      .post(`/api/v1/payroll-runs/${run}/calculate`)
      .set(admin)
      .expect(200);
    rrhh = await addMember(http, admin, 'rrhh@salidas.test', 'rrhh', [company]);
    consulta = await addMember(
      http,
      admin,
      'consulta@salidas.test',
      'consulta',
      [company],
    );
  });

  afterAll(async () => {
    await e2e?.app.close();
  });

  const get = (path: string, auth: Record<string, string>) =>
    binary(request(http).get(`/api/v1/payroll-runs/${run}${path}`).set(auth));

  it('gives nothing until the run is approved (RN-SAL-01)', async () => {
    for (const path of ['/payslips', `/payslips/${ana}`, '/ach']) {
      const res = await get(path, admin).expect(409);
      expect(JSON.parse(String(res.body))).toMatchObject({
        code: 'RUN_NOT_APPROVED',
      });
    }
    await request(http)
      .post(`/api/v1/payroll-runs/${run}/submit`)
      .set(admin)
      .expect(200);
    await request(http)
      .post(`/api/v1/payroll-runs/${run}/approve`)
      .set(admin)
      .expect(200);
  });

  it('serves each payslip as a PDF, the same bytes every time (FR-COM-01, RN-SAL-03)', async () => {
    const first = await get(`/payslips/${ana}`, consulta).expect(200);
    expect(first.headers['content-type']).toBe('application/pdf');
    expect(first.headers['content-disposition']).toBe(
      'attachment; filename="155678912-2-2019-2027-01-01-ana-batista-nunez.pdf"',
    );
    const pdf = first.body as Buffer;
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.length).toBeGreaterThan(1000);
    const again = await get(`/payslips/${ana}`, consulta).expect(200);
    expect(Buffer.compare(again.body as Buffer, pdf)).toBe(0);

    // An employee outside the run.
    const other = await get(`/payslips/${run}`, consulta).expect(404);
    expect(JSON.parse(String(other.body))).toMatchObject({
      code: 'PAYSLIP_NOT_FOUND',
    });
  });

  it('puts every payslip in a ZIP, one PDF per employee (FR-COM-03)', async () => {
    const res = await get('/payslips', consulta).expect(200);
    expect(res.headers['content-type']).toBe('application/zip');
    const files = unzipSync(new Uint8Array(res.body as Buffer));
    expect(Object.keys(files).sort()).toEqual([
      'comprobante-ana-batista-nunez.pdf',
      'comprobante-luis-castillo.pdf',
    ]);
    for (const f of Object.values(files))
      expect(strFromU8(f.subarray(0, 5))).toBe('%PDF-');
    const again = await get('/payslips', consulta).expect(200);
    expect(Buffer.compare(again.body as Buffer, res.body as Buffer)).toBe(0);
  });

  it('keeps the ACH file to who approves runs', async () => {
    await get('/ach', rrhh).expect(403);
    await get('/ach', consulta).expect(403);
  });

  it('refuses the ACH file without the company account or with employees unpaid', async () => {
    const noCompany = await get('/ach', admin).expect(409);
    expect(JSON.parse(String(noCompany.body))).toEqual({
      code: 'ACH_NO_COMPANY_ACCOUNT',
      message:
        'Agrega la cuenta de la empresa en Configuración › Empresas para generar el archivo ACH.',
    });
    await request(http)
      .patch(`/api/v1/companies/${company}`)
      .set(admin)
      .send({
        ...COMPANY,
        bankCode: 'BANISTMO',
        bankAccountType: 'corriente',
        bankAccount: '0100-555-666',
      })
      .expect(200);
    const missing = await get('/ach', admin).expect(409);
    expect(JSON.parse(String(missing.body))).toMatchObject({
      code: 'ACH_MISSING_ACCOUNTS',
      message: expect.stringContaining('Sin cuenta bancaria: Luis Castillo.'),
    });
  });

  it('writes one payment per employee, adding up to the run net, audited with its hash (FR-ACH-01..03, FR-REP-02)', async () => {
    // Luis gets an account; the run is approved, so his payslip line doesn't change.
    const db = createDb(e2e.adminUrl);
    try {
      const enc = await request(http)
        .get(`/api/v1/companies/${company}/employees/${ana}/sensitive`)
        .set(admin)
        .expect(200);
      expect(enc.body.data.bankAccount).toBe('0372011234567');
      // Copy Ana's encrypted account to Luis: the run is fixed, only the
      // account matters here.
      await db.db.execute(sql`
        update employees set
          bank_code = 'BAC', bank_account_type = 'corriente',
          bank_account_encrypted = (select bank_account_encrypted from employees where id = ${ana}),
          bank_account_last4 = '4567'
        where id = ${luis}`);
    } finally {
      await db.pool.end();
    }

    const detail = await request(http)
      .get(`/api/v1/payroll-runs/${run}`)
      .set(admin)
      .expect(200);
    const net = (id: string) =>
      detail.body.data.lines.find(
        (l: { employeeId: string }) => l.employeeId === id,
      ).net as string;

    const res = await get('/ach', admin).expect(200);
    expect(res.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(res.headers['content-disposition']).toBe(
      'attachment; filename="ach-155678912-2-2019-2027-01-01.csv"',
    );
    const lines = String(res.body).split('\r\n');
    expect(lines).toEqual([
      'RUTA,BANCO,CUENTA,TIPO DE CUENTA,MONTO,NOMBRE,IDENTIFICACION,REFERENCIA',
      `71,BANCO GENERAL,0372011234567,AHORROS,${net(ana)},BATISTA NUNEZ ANA,8-700-1001,PLANILLA 1 QUINCENA DE ENERO 2`,
      `1384,BAC CREDOMATIC,0372011234567,CORRIENTE,${net(luis)},CASTILLO LUIS,8-700-1002,PLANILLA 1 QUINCENA DE ENERO 2`,
      '',
    ]);
    const total = (Number(net(ana)) + Number(net(luis))).toFixed(2);
    expect(Number(detail.body.data.totals.net).toFixed(2)).toBe(total);

    const again = await get('/ach', admin).expect(200);
    expect(String(again.body)).toBe(String(res.body));

    const audit = createDb(e2e.adminUrl);
    try {
      let rows: { after: Record<string, unknown> }[] = [];
      for (let i = 0; i < 20; i++) {
        rows = (
          await audit.db.execute<{ after: Record<string, unknown> }>(
            sql`select after from audit_log where action = 'payroll_run.ach_download' order by id`,
          )
        ).rows;
        if (rows.length >= 2) break;
        await new Promise((r) => setTimeout(r, 100));
      }
      expect(rows).toHaveLength(2);
      const { createHash } = await import('node:crypto');
      expect(rows[0].after).toEqual({
        fileName: 'ach-155678912-2-2019-2027-01-01.csv',
        sha256: createHash('sha256')
          .update(res.body as Buffer)
          .digest('hex'),
        payments: 2,
        total,
        layout: 'generico-csv',
        routesVerified: false,
      });
      // Never the account numbers.
      expect(JSON.stringify(rows)).not.toContain('0372011234567');
    } finally {
      await audit.pool.end();
    }
  });

  it('still renders when the logo can not be decoded', async () => {
    await request(http)
      .post(`/api/v1/companies/${company}/logo`)
      .set(admin)
      .attach('logo', PNG, 'logo.png')
      .expect(200);
    // PNG by its first bytes, but no image after them: the company name
    // takes its place.
    const res = await get(`/payslips/${ana}`, admin).expect(200);
    expect((res.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
  });
});
