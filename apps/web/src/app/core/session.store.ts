import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import type {
  ApiErrorBody,
  Company,
  Envelope,
  Me,
  Membership,
} from './api.types';
import { AUTH_CLIENT } from './auth.client';
import { CompanyLogos } from './company-logos';
import { TokenStore } from './token.store';

const ACTIVE_COMPANY_KEY = 'pt.activeCompany';

export type SignInResult = 'ok' | 'totp';

/** Thrown with a user-facing Spanish message and optional field errors. */
export class UserFacingError extends Error {
  constructor(
    message: string,
    readonly fields: Record<string, string> = {},
    readonly code?: string,
  ) {
    super(message);
  }
}

/**
 * The signed-in user, their organizations and the company being worked on.
 * Single source of truth for guards, the shell and feature pages.
 */
@Injectable({ providedIn: 'root' })
export class SessionStore {
  private readonly logos = inject(CompanyLogos);
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AUTH_CLIENT);
  private readonly tokens = inject(TokenStore);

  private readonly _me = signal<Me | null>(null);
  private readonly _companies = signal<Company[] | null>(null);
  private readonly _activeCompanyId = signal<string | null>(
    readActiveCompany(),
  );

  readonly me = this._me.asReadonly();
  /** Every company, archived ones included (settings, reports). */
  readonly companies = this._companies.asReadonly();
  /** The companies to work in: the selector leaves archived ones out (#28). */
  readonly activeCompanies = computed(() =>
    (this._companies() ?? []).filter((c) => !c.archivedAt),
  );
  readonly isSignedIn = computed(() => this.tokens.token() !== null);

  /** The MVP works in one organization at a time: the first membership. */
  readonly membership = computed<Membership | null>(
    () => this._me()?.memberships[0] ?? null,
  );
  readonly needsOrganization = computed(
    () => this._me() !== null && this._me()?.memberships.length === 0,
  );
  readonly needsMfa = computed(
    () =>
      this.membership()?.role === 'admin_org' &&
      this._me()?.user.twoFactorEnabled === false,
  );

  /**
   * The chosen company, even archived (to look at its runs), else the first
   * one not archived, else the first (all archived).
   */
  readonly activeCompany = computed<Company | null>(() => {
    const list = this._companies() ?? [];
    return (
      list.find((c) => c.id === this._activeCompanyId()) ??
      list.find((c) => !c.archivedAt) ??
      list[0] ??
      null
    );
  });

  can(permission: string): boolean {
    return this.membership()?.permissions.includes(permission) ?? false;
  }

  // ── Session ─────────────────────────────────────────────────────────────
  async loadMe(force = false): Promise<Me | null> {
    if (!this.isSignedIn()) return null;
    if (this._me() && !force) return this._me();
    try {
      const res = await firstValueFrom(
        this.http.get<Envelope<Me>>('/api/v1/me'),
      );
      this._me.set(res.data);
      return res.data;
    } catch (err) {
      if (err instanceof HttpErrorResponse && err.status === 401) {
        this.clear();
        return null;
      }
      throw err;
    }
  }

  async signIn(email: string, password: string): Promise<SignInResult> {
    const { data, error } = await this.auth.signIn.email({ email, password });
    if (error) throw authError(error);
    if (data && 'twoFactorRedirect' in data && data.twoFactorRedirect)
      return 'totp';
    await this.loadMe(true);
    return 'ok';
  }

  async verifyTotp(code: string, trustDevice = false): Promise<void> {
    const { error } = await this.auth.twoFactor.verifyTotp({
      code,
      trustDevice,
    });
    if (error) throw authError(error);
    await this.loadMe(true);
  }

  /** Creates the account, then the organization with the user as administrator. */
  async signUp(input: {
    name: string;
    email: string;
    password: string;
    organizationName: string;
  }) {
    const { error } = await this.auth.signUp.email({
      name: input.name,
      email: input.email,
      password: input.password,
    });
    if (error) throw authError(error);
    await this.createOrganization(input.organizationName);
  }

  /** Account only (invited users join an existing organization instead). */
  async signUpAccount(input: {
    name: string;
    email: string;
    password: string;
  }) {
    const { error } = await this.auth.signUp.email(input);
    if (error) throw authError(error);
  }

  async acceptInvitation(token: string): Promise<void> {
    await this.request(() =>
      firstValueFrom(this.http.post('/api/v1/invitations/accept', { token })),
    );
    await this.loadMe(true);
    this._companies.set(null);
  }

  async createOrganization(name: string): Promise<void> {
    await this.request(() =>
      firstValueFrom(this.http.post('/api/v1/organizations', { name })),
    );
    await this.loadMe(true);
  }

  /** Starts TOTP enrolment; returns the otpauth URI and one-time backup codes. */
  async startTotp(
    password: string,
  ): Promise<{ totpURI: string; backupCodes: string[] }> {
    const { data, error } = await this.auth.twoFactor.enable({ password });
    if (error || !data || !('totpURI' in data)) throw authError(error);
    return { totpURI: data.totpURI, backupCodes: data.backupCodes };
  }

  async confirmTotp(code: string): Promise<void> {
    await this.verifyTotp(code);
  }

  async signOut(): Promise<void> {
    try {
      await this.auth.signOut();
    } finally {
      this.clear();
    }
  }

  /** Forget everything local (expired or revoked session). */
  clear(): void {
    this.tokens.set(null);
    this._me.set(null);
    this._companies.set(null);
    this.logos.clear();
  }

  // ── Companies ───────────────────────────────────────────────────────────
  async loadCompanies(force = false): Promise<Company[]> {
    const current = this._companies();
    if (current && !force) return current;
    const res = await firstValueFrom(
      this.http.get<Envelope<Company[]>>('/api/v1/companies'),
    );
    this._companies.set(res.data);
    return res.data;
  }

  selectCompany(id: string): void {
    this._activeCompanyId.set(id);
    try {
      localStorage.setItem(ACTIVE_COMPANY_KEY, id);
    } catch {
      // per-viewer convenience only
    }
  }

  async createCompany(input: Record<string, string>): Promise<Company> {
    const res = await this.request(() =>
      firstValueFrom(
        this.http.post<Envelope<Company>>('/api/v1/companies', input),
      ),
    );
    await this.loadCompanies(true);
    this.selectCompany(res.data.id);
    return res.data;
  }

  /** Runs an API call and turns HTTP errors into {@link UserFacingError}. */
  async request<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      throw toUserFacing(err);
    }
  }
}

export function toUserFacing(err: unknown): UserFacingError {
  if (err instanceof UserFacingError) return err;
  if (err instanceof HttpErrorResponse) {
    const body = (err.error ?? {}) as ApiErrorBody;
    if (err.status === 0) {
      return new UserFacingError(
        'No pudimos conectar con Peopletrak. Revisa tu conexión e inténtalo de nuevo.',
      );
    }
    return new UserFacingError(
      body.message ?? 'Algo salió mal. Inténtalo de nuevo en unos minutos.',
      body.fields ?? {},
      body.code,
    );
  }
  return new UserFacingError(
    'Algo salió mal. Inténtalo de nuevo en unos minutos.',
  );
}

/** Better Auth error codes → Spanish copy that says what to do next. */
function authError(
  error: { code?: string; message?: string; status?: number } | null,
): UserFacingError {
  const code = error?.code ?? '';
  const messages: Record<string, string> = {
    INVALID_EMAIL_OR_PASSWORD:
      'El correo o la contraseña no coinciden. Revísalos e inténtalo de nuevo.',
    USER_ALREADY_EXISTS: 'Ya existe una cuenta con ese correo. Inicia sesión.',
    USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL:
      'Ya existe una cuenta con ese correo. Inicia sesión.',
    PASSWORD_TOO_SHORT: 'La contraseña debe tener al menos 10 caracteres.',
    INVALID_PASSWORD: 'La contraseña no es correcta.',
    INVALID_CODE:
      'El código no es correcto o ya venció. Escribe el código que muestra tu app ahora.',
    INVALID_TWO_FACTOR_COOKIE:
      'Tu inicio de sesión venció. Vuelve a escribir tu correo y contraseña.',
    TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE:
      'Demasiados intentos. Vuelve a iniciar sesión.',
  };
  if (error?.status === 429)
    return new UserFacingError(
      'Demasiados intentos. Espera un minuto e inténtalo de nuevo.',
    );
  return new UserFacingError(
    messages[code] ?? error?.message ?? 'Algo salió mal. Inténtalo de nuevo.',
    {},
    code,
  );
}

function readActiveCompany(): string | null {
  try {
    return localStorage.getItem(ACTIVE_COMPANY_KEY);
  } catch {
    return null;
  }
}
