import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { query } from '../../testing/dom';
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

  async function open(
    runs: PayrollRunSummary[],
    permissions = ['planilla.preparar'],
    total = runs.length,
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
            }),
            can: (p: string) => permissions.includes(p),
          },
        },
      ],
    });
    ctrl = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(PlanillasPage);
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
});
