import type { AppConfig } from '../config';
import { EmailService, parseAddress } from './email.service';
import { escapeHtml, invitationEmail } from './templates';

const base = {
  EMAIL_FROM: 'Peopletrak <notificaciones@peopletrak.test>',
} as AppConfig;
const msg = {
  to: 'ana@lasbrisas.test',
  subject: 'Hola',
  html: '<p>Hola</p>',
  text: 'Hola',
};

describe('EmailService (Resend)', () => {
  afterEach(() => vi.restoreAllMocks());

  it('is off without an API key', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const svc = new EmailService(base);
    expect(svc.enabled).toBe(false);
    expect(await svc.send(msg)).toEqual({ sent: false, reason: 'disabled' });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('posts to Resend with the sender, idempotency key and tags', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(Response.json({ id: 'em_123' }));
    const svc = new EmailService({
      ...base,
      RESEND_API_KEY: 're_test',
      EMAIL_REPLY_TO: 'rrhh@peopletrak.test',
    });
    const result = await svc.send({
      ...msg,
      idempotencyKey: 'invitation-1',
      tags: { type: 'invitation' },
    });
    expect(result).toEqual({ sent: true, id: 'em_123' });
    const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.resend.com/emails');
    expect(init.headers).toMatchObject({
      Authorization: 'Bearer re_test',
      'Idempotency-Key': 'invitation-1',
    });
    expect(JSON.parse(init.body as string)).toEqual({
      from: base.EMAIL_FROM,
      to: ['ana@lasbrisas.test'],
      reply_to: 'rrhh@peopletrak.test',
      subject: 'Hola',
      html: '<p>Hola</p>',
      text: 'Hola',
      tags: [{ name: 'type', value: 'invitation' }],
    });
  });

  it('never throws: rejected and unreachable are reported', async () => {
    const svc = new EmailService({ ...base, RESEND_API_KEY: 're_test' });
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response('{"message":"domain not verified"}', { status: 403 }),
    );
    expect(await svc.send(msg)).toEqual({ sent: false, reason: 'rejected' });
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(
      new TypeError('fetch failed'),
    );
    expect(await svc.send(msg)).toEqual({ sent: false, reason: 'unreachable' });
  });
});

describe('EmailService (Mailpit, development)', () => {
  afterEach(() => vi.restoreAllMocks());
  const mailpit = { ...base, MAILPIT_URL: 'http://localhost:8026' };

  it('posts to Mailpit when there is no Resend key', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(Response.json({ ID: 'mp_1' }));
    const svc = new EmailService({
      ...mailpit,
      EMAIL_REPLY_TO: 'rrhh@peopletrak.test',
    });
    expect(svc.enabled).toBe(true);
    expect(await svc.send({ ...msg, tags: { type: 'invitation' } })).toEqual({
      sent: true,
      id: 'mp_1',
    });
    const [url, init] = fetchSpy.mock.calls[0] as [URL, RequestInit];
    expect(String(url)).toBe('http://localhost:8026/api/v1/send');
    expect(JSON.parse(init.body as string)).toEqual({
      From: { Name: 'Peopletrak', Email: 'notificaciones@peopletrak.test' },
      To: [{ Email: 'ana@lasbrisas.test' }],
      ReplyTo: [{ Name: '', Email: 'rrhh@peopletrak.test' }],
      Subject: 'Hola',
      HTML: '<p>Hola</p>',
      Text: 'Hola',
      Tags: ['invitation'],
    });
  });

  it('uses a development sender when EMAIL_FROM is not set', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(Response.json({ ID: 'mp_2' }));
    await new EmailService({
      MAILPIT_URL: 'http://localhost:8026',
    } as AppConfig).send(msg);
    const [, init] = fetchSpy.mock.calls[0] as [URL, RequestInit];
    expect(JSON.parse(init.body as string).From).toEqual({
      Name: 'Peopletrak',
      Email: 'notificaciones@peopletrak.local',
    });
  });

  it('prefers Resend when both are set', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(Response.json({ id: 'em_1' }));
    await new EmailService({ ...mailpit, RESEND_API_KEY: 're_test' }).send(msg);
    expect(fetchSpy.mock.calls[0][0]).toBe('https://api.resend.com/emails');
  });

  it('never throws: rejected and unreachable are reported', async () => {
    const svc = new EmailService(mailpit);
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response('bad request', { status: 400 }),
    );
    expect(await svc.send(msg)).toEqual({ sent: false, reason: 'rejected' });
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(
      new TypeError('fetch failed'),
    );
    expect(await svc.send(msg)).toEqual({ sent: false, reason: 'unreachable' });
  });

  it('tolerates unreadable error bodies and non-JSON replies', async () => {
    const unreadable = {
      ok: false,
      status: 502,
      text: () => Promise.reject(new Error('body lost')),
    } as unknown as Response;
    for (const config of [mailpit, { ...base, RESEND_API_KEY: 're_test' }]) {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(unreadable);
      expect(await new EmailService(config).send(msg)).toEqual({
        sent: false,
        reason: 'rejected',
      });
    }
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response('ok', { status: 200 }),
    );
    expect(await new EmailService(mailpit).send(msg)).toEqual({
      sent: true,
      id: undefined,
    });
  });

  it('parses addresses with and without a display name', () => {
    expect(parseAddress('"Grupo X" <a@x.test>')).toEqual({
      Name: 'Grupo X',
      Email: 'a@x.test',
    });
    expect(parseAddress(' a@x.test ')).toEqual({ Name: '', Email: 'a@x.test' });
  });
});

describe('invitationEmail', () => {
  it('escapes user-provided names and includes the link in both versions', () => {
    const e = invitationEmail({
      organizationName: 'Grupo <script>alert(1)</script> & Hijos',
      inviterName: 'Joel "JR" Nieto',
      role: 'rrhh',
      url: 'https://app.peopletrak.test/invitacion/abc_123',
      expiresAt: '2026-12-09T15:00:00Z',
    });
    expect(e.subject).toBe(
      'Joel "JR" Nieto te invitó a Grupo <script>alert(1)</script> & Hijos en Peopletrak',
    );
    expect(e.html).not.toContain('<script>');
    expect(e.html).toContain(
      'Grupo &lt;script&gt;alert(1)&lt;/script&gt; &amp; Hijos',
    );
    expect(e.html).toContain(
      'href="https://app.peopletrak.test/invitacion/abc_123"',
    );
    expect(e.html).toContain('RR. HH. / Planilla');
    expect(e.text).toContain('https://app.peopletrak.test/invitacion/abc_123');
    expect(e.text).toContain('9 de diciembre de 2026');
    expect(escapeHtml(`'`)).toBe('&#39;');
  });
});
