import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { appRoutes } from './app.routes';
import { apiInterceptor } from './core/api.interceptor';
import type { Me } from './core/api.types';
import { TokenStore } from './core/token.store';
import { pageWindow } from './colaboradores/colaboradores.page';

const ME: Me = {
  user: {
    id: 'u1',
    name: 'Joel Nieto',
    email: 'joel@test',
    twoFactorEnabled: true,
  },
  memberships: [
    {
      organizationId: '00000000-0000-4000-8000-00000000000a',
      organizationName: 'Grupo Las Brisas',
      role: 'admin_org',
      companyIds: null,
      permissions: [
        'empresas.ver',
        'colaboradores.ver',
        'colaboradores.gestionar',
        'salarios.ver',
      ],
    },
  ],
};
const COMPANY = {
  id: '00000000-0000-4000-8000-0000000000ca',
  legalName: 'Comercial Las Brisas, S.A.',
  ruc: '155678912-2-2019',
  dv: '45',
  cssEmployerNumber: '87-654-3210',
  payFrequency: 'quincenal',
  riskRate: '0.98',
};

describe('App routes', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    try {
      sessionStorage.clear();
      localStorage.clear();
    } catch {
      /* ignore */
    }
    TestBed.configureTestingModule({
      providers: [
        provideRouter(appRoutes, withComponentInputBinding()),
        provideHttpClient(withInterceptors([apiInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  /**
   * Lets guards, effects and rendering run. (`whenStable()` would wait for
   * pending HTTP requests, so it is only used once nothing is outstanding.)
   */
  async function settle(harness: RouterTestingHarness, stable = false) {
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r));
    if (stable) await harness.fixture.whenStable();
  }

  it('sends signed-out users to sign in', async () => {
    const harness = await RouterTestingHarness.create('/colaboradores');
    await settle(harness, true);
    const el = harness.fixture.nativeElement as HTMLElement;
    expect(el.querySelector('h1')?.textContent).toContain('Inicia sesión');
  });

  it('lists employees with counts, masked documents and salaries', async () => {
    TestBed.inject(TokenStore).set('token');
    const harness = await RouterTestingHarness.create();
    const nav = harness.navigateByUrl('/colaboradores');
    await settle(harness);

    const me = http.expectOne('/api/v1/me');
    expect(me.request.headers.get('Authorization')).toBe('Bearer token');
    me.flush({ data: ME });
    await settle(harness);
    http.expectOne('/api/v1/companies').flush({ data: [COMPANY] });
    await nav;
    await settle(harness);

    const list = http.expectOne(
      (r) => r.url === `/api/v1/companies/${COMPANY.id}/employees`,
    );
    expect(list.request.params.get('status')).toBe('activos');
    expect(list.request.headers.get('X-Organization-Id')).toBe(
      ME.memberships[0].organizationId,
    );
    list.flush({
      data: [
        {
          id: 'e1',
          firstName: 'María',
          lastName: 'González',
          idDocument: '•••1450',
          idDocumentType: 'cedula',
          position: 'Analista contable',
          department: 'Contabilidad',
          hireDate: '2021-03-12',
          status: 'activo',
          monthlySalary: '1850.00',
          hasBankAccount: true,
        },
      ],
      meta: {
        page: 1,
        pageSize: 20,
        total: 1,
        counts: { activos: 1, inactivos: 0, incompletos: 0, todos: 1 },
        departments: ['Contabilidad'],
      },
    });
    await settle(harness, true);

    const el = harness.fixture.nativeElement as HTMLElement;
    const row = el
      .querySelector('.pt-table tbody tr')
      ?.textContent?.replace(/\s+/g, ' ');
    expect(row).toContain('María González');
    expect(row).toContain('•••1450');
    expect(row).toContain('B/. 1,850.00');
    expect(row).toContain('12 mar 2021');
    expect(
      el.querySelector('.pt-tab[aria-selected="true"]')?.textContent,
    ).toContain('Activos');
  });
});

describe('pageWindow', () => {
  it('collapses long page ranges', () => {
    expect(pageWindow(1, 1)).toEqual([1]);
    expect(pageWindow(1, 3)).toEqual([1, 2, 3]);
    expect(pageWindow(6, 12)).toEqual([1, null, 5, 6, 7, null, 12]);
  });
});
