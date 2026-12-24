import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { query } from '../../testing/dom';
import type { DecimoProvision } from '../core/api.types';
import { SessionStore } from '../core/session.store';
import { DecimoPage } from './decimo.page';

const URL = '/api/v1/companies/c1/decimo-provision';

const PROVISION: DecimoProvision = {
  year: 2026,
  partida: 3,
  start: '2026-08-16',
  end: '2026-12-15',
  payDate: '2026-12-15',
  months: ['2026-08', '2026-09', '2026-10', '2026-11', '2026-12'],
  employees: [
    {
      employeeId: 'e1',
      firstName: 'Ana',
      lastName: 'Batista',
      position: 'Panadera',
      byMonth: { '2026-11': '118.33', '2026-12': '54.17' },
      earnings: '2070.00',
      provision: '172.50',
    },
  ],
  totals: {
    byMonth: { '2026-11': '118.33', '2026-12': '54.17' },
    earnings: '2070.00',
    provision: '172.50',
  },
  openRuns: [],
  decimoRun: null,
};

describe('DecimoPage', () => {
  let ctrl: HttpTestingController;
  let navigate: ReturnType<typeof vi.spyOn>;
  afterEach(() => ctrl.verify());

  async function open(
    data: DecimoProvision,
    permissions = ['reportes.ver', 'planilla.preparar'],
    inputs: Record<string, string> = {},
  ) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: SessionStore,
          useValue: {
            activeCompany: () => ({ id: 'c1' }),
            can: (p: string) => permissions.includes(p),
          },
        },
      ],
    });
    ctrl = TestBed.inject(HttpTestingController);
    navigate = vi
      .spyOn(TestBed.inject(Router), 'navigate')
      .mockResolvedValue(true);
    const fixture = TestBed.createComponent(DecimoPage);
    for (const [k, v] of Object.entries(inputs))
      fixture.componentRef.setInput(k, v);
    const el = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    const req = ctrl.expectOne((r) => r.url === URL);
    req.flush({ data });
    await fixture.whenStable();
    fixture.detectChanges();
    return { el, req: req.request };
  }

  const text = (el: Element) =>
    el.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  it('shows what each employee has accrued, month by month (FR-DTM-03)', async () => {
    const { el, req } = await open(PROVISION);
    expect(req.params.keys()).toEqual([]); // the partida in course
    expect(text(query(el, '.partida-title'))).toBe(
      'Décimo tercer mes · 3ª partida 2026',
    );
    expect(text(query(el, '.partida-sub'))).toBe(
      'Ingresos del 16 ago – 15 dic 2026 · se paga el 15 dic 2026',
    );
    const head = [...el.querySelectorAll('thead th')].map(text);
    expect(head).toEqual([
      'Colaborador',
      'ago 2026',
      'sep 2026',
      'oct 2026',
      'nov 2026',
      'dic 2026',
      'Ingresos computables',
      'Décimo acumulado',
    ]);
    const row = [...el.querySelectorAll('tbody td')].map(text);
    expect(row).toEqual([
      '—',
      '—',
      '—',
      '118.33',
      '54.17',
      '2,070.00',
      '172.50',
    ]);
    expect(text(query(el, '#total-provision'))).toBe('B/. 172.50');
    expect(el.querySelector('#open-runs')).toBeNull();
    expect(text(query(el, '.page-header a'))).toBe('Planilla de décimo');
  });

  it('says which runs are not counted yet, and links the partida run', async () => {
    const { el } = await open({
      ...PROVISION,
      openRuns: ['1ª quincena de diciembre 2026'],
      decimoRun: { id: 'r9', status: 'calculada' },
    });
    expect(text(query(el, '#open-runs'))).toBe(
      'Sin contar 1ª quincena de diciembre 2026: se suman al aprobarse.',
    );
    const link = query<HTMLAnchorElement>(el, '.page-header a');
    expect(text(link)).toBe('Ver la planilla de la partida');
    expect(link.getAttribute('href')).toBe('/planillas/r9');
    expect(text(query(el, '.partida-sub'))).toContain('Calculada');
  });

  it('asks for a given partida and moves to the previous and next', async () => {
    const { el, req } = await open(
      { ...PROVISION, year: 2027, partida: 1 },
      ['reportes.ver'],
      { anio: '2027', partida: '1' },
    );
    expect(req.params.get('year')).toBe('2027');
    expect(req.params.get('partida')).toBe('1');
    // Without planilla.preparar there is nothing to create.
    expect(el.querySelector('.page-header a')).toBeNull();
    query<HTMLButtonElement>(el, '[aria-label="Partida anterior"]').click();
    expect(navigate).toHaveBeenLastCalledWith([], {
      queryParams: { anio: 2026, partida: 3 },
    });
    query<HTMLButtonElement>(el, '[aria-label="Partida siguiente"]').click();
    expect(navigate).toHaveBeenLastCalledWith([], {
      queryParams: { anio: 2027, partida: 2 },
    });
  });

  it('says when nothing has accrued yet', async () => {
    const { el } = await open({
      ...PROVISION,
      employees: [],
      totals: { byMonth: {}, earnings: '0.00', provision: '0.00' },
    });
    expect(text(query(el, 'pt-empty-state'))).toContain(
      'Nada acumulado todavía',
    );
  });
});
