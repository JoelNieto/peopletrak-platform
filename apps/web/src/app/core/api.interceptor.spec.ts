import {
  HttpClient,
  provideHttpClient,
  withInterceptors,
} from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { apiInterceptor } from './api.interceptor';
import { SessionStore } from './session.store';
import { TokenStore } from './token.store';

describe('apiInterceptor', () => {
  const clear = vi.fn();
  const orgId = signal<string | null>(null);
  let http: HttpClient;
  let ctrl: HttpTestingController;
  let navigate: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    sessionStorage.clear();
    clear.mockClear();
    orgId.set(null);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([apiInterceptor])),
        provideHttpClientTesting(),
        {
          provide: SessionStore,
          useValue: {
            clear,
            membership: () => (orgId() ? { organizationId: orgId() } : null),
          },
        },
      ],
    });
    http = TestBed.inject(HttpClient);
    ctrl = TestBed.inject(HttpTestingController);
    navigate = vi
      .spyOn(TestBed.inject(Router), 'navigate')
      .mockResolvedValue(true);
  });
  afterEach(() => ctrl.verify());

  it('adds Authorization and X-Organization-Id to /api/v1 calls', () => {
    TestBed.inject(TokenStore).set('tok');
    orgId.set('org-1');
    http.get('/api/v1/companies').subscribe();
    const req = ctrl.expectOne('/api/v1/companies');
    expect(req.request.headers.get('Authorization')).toBe('Bearer tok');
    expect(req.request.headers.get('X-Organization-Id')).toBe('org-1');
    req.flush({});
  });

  it('omits both headers when there is no token or organization', () => {
    http.get('/api/v1/invitations/preview/x').subscribe();
    const req = ctrl.expectOne('/api/v1/invitations/preview/x');
    expect(req.request.headers.has('Authorization')).toBe(false);
    expect(req.request.headers.has('X-Organization-Id')).toBe(false);
    req.flush({});
  });

  it('never attaches the token to other URLs', () => {
    TestBed.inject(TokenStore).set('tok');
    orgId.set('org-1');
    http.get('https://example.com/api/v1/x').subscribe();
    http.get('/api/auth/get-session').subscribe();
    for (const req of ctrl.match(() => true)) {
      expect(req.request.headers.has('Authorization')).toBe(false);
      expect(req.request.headers.has('X-Organization-Id')).toBe(false);
      req.flush({});
    }
  });

  it('redirects to /seguridad/doble-factor on 403 MFA_REQUIRED and rethrows', () => {
    const onError = vi.fn();
    http.get('/api/v1/companies').subscribe({ error: onError });
    ctrl
      .expectOne('/api/v1/companies')
      .flush(
        { code: 'MFA_REQUIRED', message: 'x' },
        { status: 403, statusText: 'Forbidden' },
      );
    expect(navigate).toHaveBeenCalledWith(['/seguridad/doble-factor']);
    expect(onError).toHaveBeenCalled();
    expect(clear).not.toHaveBeenCalled();
  });

  it('does not redirect on other 403 errors', () => {
    http.get('/api/v1/companies').subscribe({ error: () => undefined });
    ctrl
      .expectOne('/api/v1/companies')
      .flush({ code: 'FORBIDDEN' }, { status: 403, statusText: 'Forbidden' });
    expect(navigate).not.toHaveBeenCalled();
  });

  it('clears the session and goes to /ingresar?vencida=1 on 401', () => {
    http.get('/api/v1/companies').subscribe({ error: () => undefined });
    ctrl
      .expectOne('/api/v1/companies')
      .flush({}, { status: 401, statusText: 'Unauthorized' });
    expect(clear).toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith(['/ingresar'], {
      queryParams: { vencida: 1 },
    });
  });

  it('leaves a 401 on /me to the caller (no redirect loop)', () => {
    http.get('/api/v1/me').subscribe({ error: () => undefined });
    ctrl
      .expectOne('/api/v1/me')
      .flush({}, { status: 401, statusText: 'Unauthorized' });
    expect(clear).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });
});
