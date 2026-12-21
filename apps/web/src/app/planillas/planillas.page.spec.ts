import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { button, query } from '../../testing/dom';
import type { PayrollRunSummary } from '../core/api.types';
import { SessionStore } from '../core/session.store';
import { PlanillasPage } from './planillas.page';

const URL = '/api/v1/companies/c1/payroll-runs';

function summary(over: Partial<PayrollRunSummary>): PayrollRunSummary {
  return {
    id: 'r1',
    companyId: 'c1',
    kind: 'regular',
    frequency: 'quincenal',
    periodStart: '2026-12-01',
    periodEnd: '2026-12-15',
    payDate: '2026-12-15',
    status: 'borrador',
    employeeCount: 0,
    totals: {
      gross: '0.00',
      deductions: '0.00',
      net: '0.00',
      employerCost: '0.00',
    },
    tableVersions: null,
    createdBy: null,
    calculatedBy: null,
    calculatedAt: null,
    submittedBy: null,
    submittedAt: null,
    returnedBy: null,
    returnedAt: null,
    returnComment: null,
    approvedBy: null,
    approvedAt: null,
    paidAt: null,
    createdAt: '2026-12-01T12:00:00Z',
    ...over,
  };
}

describe('PlanillasPage', () => {
  let ctrl: HttpTestingController;
  let archivedAt: string | null = null;

  async function open(
    runs: PayrollRunSummary[],
    permissions = ['planilla.preparar'],
    total = runs.length,
    inputs: Record<string, unknown> = {},
  ) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: SessionStore,
          useValue: {
            activeCompany: () => ({
              id: 'c1',
              legalName: 'Comercial Las Brisas, S.A.',
              payFrequency: 'quincenal',
              archivedAt,
            }),
            can: (p: string) => permissions.includes(p),
          },
        },
      ],
    });
    ctrl = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(PlanillasPage);
    for (const [k, v] of Object.entries(inputs))
      fixture.componentRef.setInput(k, v);
    fixture.detectChanges();
    const req = ctrl.expectOne((r) => r.url === URL);
    req.flush({ data: runs, meta: { page: 1, pageSize: 20, total } });
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return { el: fixture.nativeElement as HTMLElement, req: req.request };
  }
  afterEach(() => ctrl.verify());

  const text = (el: Element) =>
    el.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  it('lists runs with period, pay date, people, net and status', async () => {
    const { el, req } = await open([
      summary({
        id: 'r2',
        periodStart: '2026-12-01',
        periodEnd: '2026-12-15',
        status: 'en_revision',
        employeeCount: 62,
        totals: {
          gross: '52840.00',
          deductions: '7624.40',
          net: '45215.60',
          employerCost: '61151.73',
        },
      }),
      summary({
        id: 'r1',
        periodStart: '2026-11-16',
        periodEnd: '2026-11-30',
        payDate: '2026-11-30',
        status: 'pagada',
        paidAt: '2026-11-29',
        employeeCount: 61,
        totals: {
          gross: '51000.00',
          deductions: '7400.00',
          net: '43600.00',
          employerCost: '59000.00',
        },
      }),
    ]);
    expect(req.params.get('page')).toBe('1');
    expect(text(query(el, '.pt-page-subtitle'))).toBe(
      'Comercial Las Brisas, S.A. · pago quincenal',
    );
    const rows = [...el.querySelectorAll('tbody tr')].map((tr) =>
      [...tr.querySelectorAll('td')].map(text),
    );
    expect(rows).toEqual([
      [
        '1ª quincena de diciembre 20261–15 dic 2026',
        '15 dic 2026',
        '62',
        'B/. 45,215.60',
        'En revisión',
      ],
      [
        '2ª quincena de noviembre 202616–30 nov 2026',
        '29 nov 2026',
        '61',
        'B/. 43,600.00',
        'Pagada',
      ],
    ]);
    expect(query(el, 'tbody a').getAttribute('href')).toBe('/planillas/r2');
    expect(query(el, 'tbody .pt-badge').className).toContain(
      'pt-badge-warning',
    );
  });

  it('shows dashes for a draft not yet calculated', async () => {
    const { el } = await open([summary({})]);
    const cells = [...el.querySelectorAll('tbody td')].map(text);
    expect(cells.slice(2)).toEqual(['—', '—', 'Borrador']);
  });

  it('invites to create the first run, only to who can prepare it', async () => {
    const { el } = await open([]);
    expect(text(query(el, '.pt-empty-title'))).toBe('Aún no hay planillas');
    expect(query(el, '.pt-empty-actions a').getAttribute('href')).toBe(
      '/planillas/nueva',
    );

    TestBed.resetTestingModule();
    const viewer = await open([], ['reportes.ver']);
    expect(viewer.el.querySelector('a[href="/planillas/nueva"]')).toBeNull();
  });

  it('pages through older runs and confirms a deleted draft', async () => {
    const { el, req } = await open([summary({})], ['reportes.ver'], 45, {
      pagina: '2',
      borrada: '1',
    });
    expect(req.params.get('page')).toBe('2');
    expect(text(query(el, '[role="status"]'))).toBe(
      'Borramos el borrador de la planilla.',
    );
    expect(text(query(el, '.pt-pagination'))).toContain('Página 2 de 3');
    const navigate = vi
      .spyOn(TestBed.inject(Router), 'navigate')
      .mockResolvedValue(true);
    query<HTMLButtonElement>(el, '[aria-label="Página siguiente"]').click();
    expect(navigate).toHaveBeenCalledWith([], {
      queryParams: { pagina: 3, borrada: null },
      queryParamsHandling: 'merge',
    });
    query<HTMLButtonElement>(el, '[aria-label="Página anterior"]').click();
    expect(navigate).toHaveBeenLastCalledWith([], {
      queryParams: { pagina: null, borrada: null },
      queryParamsHandling: 'merge',
    });
  });

  it('offers to retry when the list fails to load', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: SessionStore,
          useValue: {
            activeCompany: () => ({
              id: 'c1',
              legalName: 'X',
              payFrequency: 'mensual',
            }),
            can: () => false,
          },
        },
      ],
    });
    ctrl = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(PlanillasPage);
    const el = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    expect(text(el)).toContain('Cargando planillas…');
    ctrl
      .expectOne((r) => r.url === URL)
      .flush(null, { status: 500, statusText: 'Error' });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(text(query(el, '.pt-page-subtitle'))).toBe('X · pago mensual');
    expect(text(query(el, '[role="alert"]'))).toContain(
      'No pudimos cargar las planillas',
    );
    button(el, 'Reintentar').click();
    fixture.detectChanges();
    await Promise.resolve();
    ctrl
      .expectOne((r) => r.url === URL)
      .flush({ data: [], meta: { page: 1, pageSize: 20, total: 0 } });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(text(query(el, '.pt-empty-title'))).toBe('Aún no hay planillas');
  });

  it('offers no new run in an archived company (FR-EMP-13)', async () => {
    archivedAt = '2026-12-20T10:00:00Z';
    try {
      const { el } = await open([]);
      expect(text(el)).toContain('Aún no hay planillas');
      expect(el.textContent).not.toContain('Nueva planilla');
      expect(el.textContent).not.toContain('Crear la primera planilla');
    } finally {
      archivedAt = null;
    }
  });
});
