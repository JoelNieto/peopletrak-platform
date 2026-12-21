import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import type { Company, Me, Membership } from './api.types';
import { AUTH_CLIENT } from './auth.client';
import { SessionStore, toUserFacing, UserFacingError } from './session.store';
import { TokenStore } from './token.store';

const membership = (over: Partial<Membership> = {}): Membership => ({
  organizationId: 'org-1',
  organizationName: 'Grupo Las Brisas',
  role: 'rrhh',
  companyIds: null,
  permissions: ['colaboradores.gestionar'],
  ...over,
});
const me = (
  memberships: Membership[] = [membership()],
  twoFactorEnabled = true,
): Me => ({
  user: { id: 'u1', name: 'Ana Pérez', email: 'ana@x.com', twoFactorEnabled },
  memberships,
});
const company = (id: string): Company => ({
  id,
  legalName: `Empresa ${id}`,
  ruc: '1',
  dv: '1',
  cssEmployerNumber: '1',
  payFrequency: 'quincenal',
  riskRate: '0.56',
  cutoffDays: 0,
  logoVersion: null,
  archivedAt: null,
});

describe('SessionStore', () => {
  const auth = {
    signIn: { email: vi.fn() },
    signUp: { email: vi.fn() },
    signOut: vi.fn(),
    twoFactor: { verifyTotp: vi.fn(), enable: vi.fn() },
  };
  let ctrl: HttpTestingController;

  function setup(token: string | null = 'tok') {
    sessionStorage.clear();
    if (token) sessionStorage.setItem('pt.session', token);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AUTH_CLIENT, useValue: auth },
      ],
    });
    ctrl = TestBed.inject(HttpTestingController);
    return TestBed.inject(SessionStore);
  }

  /** Resolves `loadMe` by answering GET /me. */
  async function answerMe(p: Promise<unknown>, body: Me) {
    await Promise.resolve();
    await Promise.resolve();
    ctrl.expectOne('/api/v1/me').flush({ data: body });
    return p;
  }

  beforeEach(() => {
    localStorage.clear();
    vi.resetAllMocks();
  });
  afterEach(() => ctrl.verify());

  describe('signIn', () => {
    it('returns "totp" without loading the profile when a code is needed', async () => {
      const s = setup();
      auth.signIn.email.mockResolvedValue({
        data: { twoFactorRedirect: true },
        error: null,
      });
      expect(await s.signIn('a@b.com', 'pw')).toBe('totp');
      expect(auth.signIn.email).toHaveBeenCalledWith({
        email: 'a@b.com',
        password: 'pw',
      });
      expect(s.me()).toBeNull();
    });

    it('loads the profile and returns "ok" on a plain sign-in', async () => {
      const s = setup();
      auth.signIn.email.mockResolvedValue({ data: {}, error: null });
      const p = s.signIn('a@b.com', 'pw');
      expect(await answerMe(p, me())).toBe('ok');
      expect(s.me()?.user.email).toBe('ana@x.com');
    });

    it('maps wrong credentials to Spanish copy', async () => {
      const s = setup();
      auth.signIn.email.mockResolvedValue({
        data: null,
        error: { code: 'INVALID_EMAIL_OR_PASSWORD', status: 401 },
      });
      await expect(s.signIn('a@b.com', 'x')).rejects.toMatchObject({
        message:
          'El correo o la contraseña no coinciden. Revísalos e inténtalo de nuevo.',
        code: 'INVALID_EMAIL_OR_PASSWORD',
      });
    });

    it('asks to wait a minute on 429', async () => {
      const s = setup();
      auth.signIn.email.mockResolvedValue({
        data: null,
        error: { status: 429 },
      });
      await expect(s.signIn('a@b.com', 'x')).rejects.toThrow(
        'Demasiados intentos. Espera un minuto e inténtalo de nuevo.',
      );
    });

    it('falls back to the server message, then to generic copy', async () => {
      const s = setup();
      auth.signIn.email.mockResolvedValueOnce({
        data: null,
        error: { code: 'OTHER', message: 'Mensaje del servidor' },
      });
      await expect(s.signIn('a', 'b')).rejects.toThrow('Mensaje del servidor');
      auth.signIn.email.mockResolvedValueOnce({ data: null, error: {} });
      await expect(s.signIn('a', 'b')).rejects.toThrow(
        'Algo salió mal. Inténtalo de nuevo.',
      );
    });
  });

  describe('two-factor', () => {
    it('verifyTotp sends code and trustDevice, then loads the profile', async () => {
      const s = setup();
      auth.twoFactor.verifyTotp.mockResolvedValue({ error: null });
      const p = s.verifyTotp('123456', true);
      await answerMe(p, me());
      expect(auth.twoFactor.verifyTotp).toHaveBeenCalledWith({
        code: '123456',
        trustDevice: true,
      });
      expect(s.me()).not.toBeNull();
    });

    it('verifyTotp defaults trustDevice to false', async () => {
      const s = setup();
      auth.twoFactor.verifyTotp.mockResolvedValue({ error: null });
      await answerMe(s.verifyTotp('123456'), me());
      expect(auth.twoFactor.verifyTotp).toHaveBeenCalledWith({
        code: '123456',
        trustDevice: false,
      });
    });

    it('verifyTotp turns a wrong code into Spanish copy and loads nothing', async () => {
      const s = setup();
      auth.twoFactor.verifyTotp.mockResolvedValue({
        error: { code: 'INVALID_CODE' },
      });
      await expect(s.verifyTotp('000000')).rejects.toThrow(
        'El código no es correcto o ya venció. Escribe el código que muestra tu app ahora.',
      );
    });

    it('startTotp returns the URI and backup codes', async () => {
      const s = setup();
      auth.twoFactor.enable.mockResolvedValue({
        data: { totpURI: 'otpauth://totp/x?secret=ABC', backupCodes: ['a'] },
        error: null,
      });
      expect(await s.startTotp('pw')).toEqual({
        totpURI: 'otpauth://totp/x?secret=ABC',
        backupCodes: ['a'],
      });
      expect(auth.twoFactor.enable).toHaveBeenCalledWith({ password: 'pw' });
    });

    it('startTotp reports a wrong password', async () => {
      const s = setup();
      auth.twoFactor.enable.mockResolvedValue({
        data: null,
        error: { code: 'INVALID_PASSWORD' },
      });
      await expect(s.startTotp('bad')).rejects.toThrow(
        'La contraseña no es correcta.',
      );
    });

    it('confirmTotp verifies the code', async () => {
      const s = setup();
      auth.twoFactor.verifyTotp.mockResolvedValue({ error: null });
      await answerMe(s.confirmTotp('111111'), me());
      expect(auth.twoFactor.verifyTotp).toHaveBeenCalledWith({
        code: '111111',
        trustDevice: false,
      });
    });
  });

  describe('sign-up', () => {
    it('creates the account and then the organization', async () => {
      const s = setup();
      auth.signUp.email.mockResolvedValue({ error: null });
      const p = s.signUp({
        name: 'Ana',
        email: 'a@b.com',
        password: 'longpassword',
        organizationName: 'Grupo',
      });
      await Promise.resolve();
      await Promise.resolve();
      const post = ctrl.expectOne('/api/v1/organizations');
      expect(post.request.method).toBe('POST');
      expect(post.request.body).toEqual({ name: 'Grupo' });
      post.flush({});
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      ctrl.expectOne('/api/v1/me').flush({ data: me() });
      await p;
      expect(auth.signUp.email).toHaveBeenCalledWith({
        name: 'Ana',
        email: 'a@b.com',
        password: 'longpassword',
      });
    });

    it('does not create the organization when the account fails', async () => {
      const s = setup();
      auth.signUp.email.mockResolvedValue({
        error: { code: 'USER_ALREADY_EXISTS' },
      });
      await expect(
        s.signUpAccount({ name: 'A', email: 'a@b.com', password: 'x' }),
      ).rejects.toThrow('Ya existe una cuenta con ese correo. Inicia sesión.');
      await expect(
        s.signUp({
          name: 'A',
          email: 'a@b.com',
          password: 'x',
          organizationName: 'O',
        }),
      ).rejects.toThrow('Ya existe una cuenta');
      ctrl.expectNone('/api/v1/organizations');
    });
  });

  describe('profile and permissions', () => {
    it('loadMe does nothing when signed out', async () => {
      const s = setup(null);
      expect(await s.loadMe()).toBeNull();
      expect(s.isSignedIn()).toBe(false);
    });

    it('caches the profile unless forced', async () => {
      const s = setup();
      await answerMe(s.loadMe(), me());
      expect(await s.loadMe()).not.toBeNull();
      ctrl.expectNone('/api/v1/me');
      const p = s.loadMe(true);
      await answerMe(p, me());
    });

    it('a 401 on /me clears the session and returns null', async () => {
      const s = setup();
      const p = s.loadMe();
      await Promise.resolve();
      ctrl
        .expectOne('/api/v1/me')
        .flush({}, { status: 401, statusText: 'Unauthorized' });
      expect(await p).toBeNull();
      expect(s.isSignedIn()).toBe(false);
      expect(sessionStorage.getItem('pt.session')).toBeNull();
    });

    it('rethrows other errors from /me', async () => {
      const s = setup();
      const p = s.loadMe();
      p.catch(() => undefined);
      await Promise.resolve();
      ctrl
        .expectOne('/api/v1/me')
        .flush({}, { status: 500, statusText: 'Server Error' });
      await expect(p).rejects.toBeTruthy();
      expect(s.isSignedIn()).toBe(true);
    });

    it('can() checks the first membership permissions', async () => {
      const s = setup();
      expect(s.can('colaboradores.gestionar')).toBe(false);
      await answerMe(
        s.loadMe(),
        me([membership({ permissions: ['salarios.ver'] })]),
      );
      expect(s.can('salarios.ver')).toBe(true);
      expect(s.can('usuarios.gestionar')).toBe(false);
    });

    it('flags a user without memberships as needing an organization', async () => {
      const s = setup();
      expect(s.needsOrganization()).toBe(false);
      await answerMe(s.loadMe(), me([]));
      expect(s.needsOrganization()).toBe(true);
      expect(s.membership()).toBeNull();
      expect(s.needsMfa()).toBe(false);
    });

    it('requires MFA only for administrators without 2FA', async () => {
      const s = setup();
      await answerMe(
        s.loadMe(),
        me([membership({ role: 'admin_org' })], false),
      );
      expect(s.needsMfa()).toBe(true);
      await answerMe(
        s.loadMe(true),
        me([membership({ role: 'admin_org' })], true),
      );
      expect(s.needsMfa()).toBe(false);
      await answerMe(s.loadMe(true), me([membership({ role: 'rrhh' })], false));
      expect(s.needsMfa()).toBe(false);
    });
  });

  describe('sign-out', () => {
    it('clears token, profile and companies', async () => {
      const s = setup();
      await answerMe(s.loadMe(), me());
      auth.signOut.mockResolvedValue(undefined);
      await s.signOut();
      expect(s.me()).toBeNull();
      expect(s.companies()).toBeNull();
      expect(TestBed.inject(TokenStore).token()).toBeNull();
      expect(sessionStorage.getItem('pt.session')).toBeNull();
    });

    it('clears local state even when the server call fails', async () => {
      const s = setup();
      auth.signOut.mockRejectedValue(new Error('offline'));
      await expect(s.signOut()).rejects.toThrow('offline');
      expect(s.isSignedIn()).toBe(false);
    });
  });

  describe('invitations', () => {
    it('acceptInvitation posts the token, reloads the profile and companies', async () => {
      const s = setup();
      const p = s.acceptInvitation('tkn');
      await Promise.resolve();
      const post = ctrl.expectOne('/api/v1/invitations/accept');
      expect(post.request.body).toEqual({ token: 'tkn' });
      post.flush({});
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      ctrl.expectOne('/api/v1/me').flush({ data: me() });
      await p;
      expect(s.companies()).toBeNull();
    });

    it('surfaces API errors as UserFacingError', async () => {
      const s = setup();
      const p = s.acceptInvitation('tkn');
      p.catch(() => undefined);
      await Promise.resolve();
      ctrl
        .expectOne('/api/v1/invitations/accept')
        .flush(
          { code: 'INVITATION_EXPIRED', message: 'La invitación venció.' },
          { status: 410, statusText: 'Gone' },
        );
      await expect(p).rejects.toMatchObject({
        message: 'La invitación venció.',
        code: 'INVITATION_EXPIRED',
      });
    });
  });

  describe('companies', () => {
    it('loads once and caches until forced', async () => {
      const s = setup();
      const p = s.loadCompanies();
      ctrl
        .expectOne('/api/v1/companies')
        .flush({ data: [company('a'), company('b')] });
      expect(await p).toHaveLength(2);
      await s.loadCompanies();
      ctrl.expectNone('/api/v1/companies');
      const forced = s.loadCompanies(true);
      ctrl.expectOne('/api/v1/companies').flush({ data: [company('a')] });
      expect(await forced).toHaveLength(1);
    });

    it('active company defaults to the first one', async () => {
      const s = setup();
      expect(s.activeCompany()).toBeNull();
      const p = s.loadCompanies();
      ctrl
        .expectOne('/api/v1/companies')
        .flush({ data: [company('a'), company('b')] });
      await p;
      expect(s.activeCompany()?.id).toBe('a');
    });

    it('selectCompany switches the active company and remembers it per browser', async () => {
      const s = setup();
      const p = s.loadCompanies();
      ctrl
        .expectOne('/api/v1/companies')
        .flush({ data: [company('a'), company('b')] });
      await p;
      s.selectCompany('b');
      expect(s.activeCompany()?.id).toBe('b');
      expect(localStorage.getItem('pt.activeCompany')).toBe('b');
    });

    it('restores the remembered company on a new session store', async () => {
      localStorage.setItem('pt.activeCompany', 'b');
      const s = setup();
      const p = s.loadCompanies();
      ctrl
        .expectOne('/api/v1/companies')
        .flush({ data: [company('a'), company('b')] });
      await p;
      expect(s.activeCompany()?.id).toBe('b');
    });

    it('falls back to the first company when the remembered one is gone', async () => {
      localStorage.setItem('pt.activeCompany', 'zzz');
      const s = setup();
      const p = s.loadCompanies();
      ctrl.expectOne('/api/v1/companies').flush({ data: [company('a')] });
      await p;
      expect(s.activeCompany()?.id).toBe('a');
    });

    it('leaves archived companies out of the selector, unless chosen (#28)', async () => {
      const s = setup();
      const p = s.loadCompanies();
      const old = { ...company('a'), archivedAt: '2026-12-20T10:00:00Z' };
      ctrl.expectOne('/api/v1/companies').flush({ data: [old, company('b')] });
      await p;
      expect(s.companies()?.map((c) => c.id)).toEqual(['a', 'b']);
      expect(s.activeCompanies().map((c) => c.id)).toEqual(['b']);
      // Not the default, even first in the list…
      expect(s.activeCompany()?.id).toBe('b');
      // …but it can be chosen to look at its runs.
      s.selectCompany('a');
      expect(s.activeCompany()?.id).toBe('a');
    });

    it('works in an archived company when every one is archived', async () => {
      localStorage.removeItem('pt.activeCompany');
      const s = setup();
      const p = s.loadCompanies();
      ctrl.expectOne('/api/v1/companies').flush({
        data: [{ ...company('a'), archivedAt: '2026-12-20T10:00:00Z' }],
      });
      await p;
      expect(s.activeCompany()?.id).toBe('a');
    });

    it('createCompany posts, reloads the list and selects the new company', async () => {
      const s = setup();
      const p = s.createCompany({ legalName: 'Nueva' });
      await Promise.resolve();
      const post = ctrl.expectOne('/api/v1/companies');
      expect(post.request.method).toBe('POST');
      expect(post.request.body).toEqual({ legalName: 'Nueva' });
      post.flush({ data: company('n') });
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      ctrl
        .expectOne('/api/v1/companies')
        .flush({ data: [company('a'), company('n')] });
      expect((await p).id).toBe('n');
      expect(s.activeCompany()?.id).toBe('n');
    });

    it('createCompany exposes the API field errors', async () => {
      const s = setup();
      const p = s.createCompany({});
      p.catch(() => undefined);
      await Promise.resolve();
      ctrl.expectOne('/api/v1/companies').flush(
        {
          code: 'VALIDATION_ERROR',
          message: 'Revisa los datos.',
          fields: { ruc: 'El RUC es obligatorio.' },
        },
        { status: 422, statusText: 'Unprocessable' },
      );
      await expect(p).rejects.toMatchObject({
        message: 'Revisa los datos.',
        fields: { ruc: 'El RUC es obligatorio.' },
      });
    });
  });

  describe('toUserFacing', () => {
    it('keeps an existing UserFacingError', () => {
      const e = new UserFacingError('x');
      expect(toUserFacing(e)).toBe(e);
    });

    it('explains a connection failure (status 0)', () => {
      expect(toUserFacing(new HttpErrorResponse({ status: 0 })).message).toBe(
        'No pudimos conectar con Peopletrak. Revisa tu conexión e inténtalo de nuevo.',
      );
    });

    it('uses the body message, fields and code of an API error', () => {
      const e = toUserFacing(
        new HttpErrorResponse({
          status: 422,
          error: { code: 'X', message: 'Hola', fields: { a: 'b' } },
        }),
      );
      expect([e.message, e.fields, e.code]).toEqual(['Hola', { a: 'b' }, 'X']);
    });

    it('uses generic copy when the API error has no body', () => {
      expect(toUserFacing(new HttpErrorResponse({ status: 500 })).message).toBe(
        'Algo salió mal. Inténtalo de nuevo en unos minutos.',
      );
    });

    it('uses generic copy for unknown errors', () => {
      expect(toUserFacing(new Error('boom')).message).toBe(
        'Algo salió mal. Inténtalo de nuevo en unos minutos.',
      );
    });
  });
});
