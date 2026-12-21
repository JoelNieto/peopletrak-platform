/**
 * Company logo end to end (FR-EMP-12, #27), with in-memory file storage in
 * place of R2/SeaweedFS. Runs only when TEST_DATABASE_URL is set.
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
import type { MemoryObjectStorage } from '../storage/object-storage';

const base = process.env['TEST_DATABASE_URL'];

const PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4,
]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 5, 6, 7, 8]);

const COMPANY = {
  legalName: 'Comercial Las Brisas, S.A.',
  ruc: '155678912-2-2019',
  dv: '45',
  cssEmployerNumber: '87-654-3210',
  riskRate: '0.98',
  payFrequency: 'quincenal',
};

async function createCompany(
  http: App,
  admin: Record<string, string>,
  ruc = COMPANY.ruc,
): Promise<string> {
  return (
    await request(http)
      .post('/api/v1/companies')
      .set(admin)
      .send({ ...COMPANY, ruc })
      .expect(201)
  ).body.data.id;
}

describe.skipIf(!base)('company logo (e2e)', () => {
  let e2e: E2eApp;
  let http: App;
  let storage: MemoryObjectStorage;
  let admin: Record<string, string>;
  let consulta: Record<string, string>;
  let company: string;

  beforeAll(async () => {
    e2e = await startE2eApp(base as string, 'logo');
    http = e2e.http;
    storage = e2e.storage as MemoryObjectStorage;
    admin = await onboardAdmin(http, 'admin@logo.test', 'Grupo Brisas');
    company = await createCompany(http, admin);
    consulta = await addMember(http, admin, 'consulta@logo.test', 'consulta', [
      company,
    ]);
  });

  afterAll(async () => {
    await e2e?.app.close();
  });

  const upload = (
    auth: Record<string, string>,
    bytes: Uint8Array,
    name = 'logo.png',
    id = company,
  ) =>
    request(http)
      .post(`/api/v1/companies/${id}/logo`)
      .set(auth)
      .attach('logo', Buffer.from(bytes), name);
  const logo = (auth: Record<string, string>, id = company) =>
    request(http)
      .get(`/api/v1/companies/${id}/logo`)
      .set(auth)
      .buffer(true)
      .parse((res, done) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => done(null, Buffer.concat(chunks)));
      });

  it('stores a logo, serves it to who can see the company and replaces it (FR-EMP-12)', async () => {
    const empty = await request(http)
      .get(`/api/v1/companies/${company}`)
      .set(admin)
      .expect(200);
    expect(empty.body.data).toMatchObject({
      logoVersion: null,
      logoUploads: true,
    });
    const missing = await logo(admin).expect(404);
    expect(JSON.parse(String(missing.body))).toMatchObject({
      code: 'LOGO_NOT_FOUND',
    });

    const first = await upload(admin, PNG).expect(200);
    const v1 = first.body.data.logoVersion as string;
    expect(v1).toMatch(/^[0-9a-f-]{36}$/);
    const [key1] = [...storage.objects.keys()];
    expect(key1).toMatch(new RegExp(`/companies/${company}/logo-${v1}\\.png$`));
    expect(storage.objects.get(key1)?.contentType).toBe('image/png');

    // Read-only roles see it too, with the type from its bytes.
    const served = await logo(consulta).expect(200);
    expect(served.headers['content-type']).toBe('image/png');
    expect(new Uint8Array(served.body as Buffer)).toEqual(PNG);

    // A new one gets a new version, and the old file goes away.
    const second = await upload(admin, JPEG, 'logo.png').expect(200);
    const v2 = second.body.data.logoVersion as string;
    expect(v2).not.toBe(v1);
    // The list carries it too, for the company selector.
    const list = await request(http).get('/api/v1/companies').set(consulta);
    expect(list.body.data).toEqual([
      expect.objectContaining({ id: company, logoVersion: v2 }),
    ]);
    expect([...storage.objects.keys()]).toEqual([
      expect.stringMatching(new RegExp(`logo-${v2}\\.jpg$`)),
    ]);
    expect((await logo(admin).expect(200)).headers['content-type']).toBe(
      'image/jpeg',
    );
  });

  it('refuses files that are not PNG, JPG or WebP, empty or over 1 MB', async () => {
    const svg = new TextEncoder().encode(
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
    );
    for (const [bytes, name, message] of [
      [svg, 'logo.svg', 'Usa una imagen PNG, JPG o WebP.'],
      // The name says PNG; the bytes don't.
      [
        new TextEncoder().encode('%PDF-1.7'),
        'logo.png',
        'Usa una imagen PNG, JPG o WebP.',
      ],
      [
        new Uint8Array(1024 * 1024 + 10).fill(0xff),
        'grande.jpg',
        'El logo pesa más de 1 MB. Usa uno más liviano.',
      ],
    ] as const) {
      const res = await upload(admin, bytes, name).expect(400);
      expect(res.body).toMatchObject({ fields: { logo: message } });
    }
    // Exactly 1 MB is fine.
    const limit = new Uint8Array(1024 * 1024);
    limit.set(PNG);
    await upload(admin, limit).expect(200);

    const none = await request(http)
      .post(`/api/v1/companies/${company}/logo`)
      .set(admin)
      .expect(400);
    expect(none.body).toMatchObject({
      fields: { logo: 'Elige una imagen PNG, JPG o WebP.' },
    });
  });

  it('removes the logo and its file, and audits both changes', async () => {
    await upload(admin, PNG).expect(200);
    const removed = await request(http)
      .delete(`/api/v1/companies/${company}/logo`)
      .set(admin)
      .expect(200);
    expect(removed.body.data.logoVersion).toBeNull();
    expect(storage.objects.size).toBe(0);
    await logo(admin).expect(404);
    // Removing again changes nothing.
    await request(http)
      .delete(`/api/v1/companies/${company}/logo`)
      .set(admin)
      .expect(200);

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
            sql`select action, before, after from audit_log where action like 'company.logo%' order by id`,
          )
        ).rows;
        if (rows.some((r) => r.action === 'company.logo_remove')) break;
        await new Promise((r) => setTimeout(r, 100));
      }
      expect(rows.map((r) => r.action)).toEqual([
        'company.logo_update',
        'company.logo_update',
        'company.logo_update',
        'company.logo_update',
        'company.logo_remove',
      ]);
      expect(rows[0]).toMatchObject({
        before: { logo: null },
        after: { bytes: PNG.length },
      });
    } finally {
      await db.pool.end();
    }
  });

  it('keeps the logo to who manages companies, within the tenant', async () => {
    await upload(consulta, PNG).expect(403);
    await request(http)
      .delete(`/api/v1/companies/${company}/logo`)
      .set(consulta)
      .expect(403);

    const other = await onboardAdmin(http, 'admin@otra.test', 'Otra');
    const theirs = await createCompany(http, other, '155600001-2-2018');
    await upload(other, PNG, 'logo.png', theirs).expect(200);
    // Another tenant's company is not found, and nothing is stored for it.
    const before = storage.objects.size;
    await upload(admin, PNG, 'logo.png', theirs).expect(404);
    await logo(admin, theirs).expect(404);
    expect(storage.objects.size).toBe(before);
  });
});

describe.skipIf(!base)('company logo without file storage (e2e)', () => {
  let e2e: E2eApp;

  beforeAll(async () => {
    e2e = await startE2eApp(base as string, 'nologo', { storage: false });
  });

  afterAll(async () => {
    await e2e?.app.close();
  });

  it('says uploads are off instead of failing (503 STORAGE_DISABLED)', async () => {
    const admin = await onboardAdmin(e2e.http, 'admin@nologo.test', 'Sin S3');
    const id = await createCompany(e2e.http, admin);
    const detail = await request(e2e.http)
      .get(`/api/v1/companies/${id}`)
      .set(admin)
      .expect(200);
    expect(detail.body.data.logoUploads).toBe(false);
    for (const req of [
      request(e2e.http)
        .post(`/api/v1/companies/${id}/logo`)
        .set(admin)
        .attach('logo', Buffer.from(PNG), 'logo.png'),
      request(e2e.http).delete(`/api/v1/companies/${id}/logo`).set(admin),
    ]) {
      const res = await req.expect(503);
      expect(res.body).toMatchObject({ code: 'STORAGE_DISABLED' });
    }
    await request(e2e.http)
      .get(`/api/v1/companies/${id}/logo`)
      .set(admin)
      .expect(404);
  });
});
