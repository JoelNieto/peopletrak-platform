import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { query } from '../../testing/dom';
import { SessionStore } from '../core/session.store';
import { NuevoDecimoPage } from './nuevo-decimo.page';

const URL = '/api/v1/companies/c1/payroll-runs';

describe('NuevoDecimoPage', () => {
  let ctrl: HttpTestingController;
  let navigate: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-20T15:00:00Z'));
  });
  afterEach(() => {
    ctrl.verify();
    vi.useRealTimers();
  });

  async function open(existing: { kind: string; periodStart: string }[]) {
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
            }),
          },
        },
      ],
    });
    ctrl = TestBed.inject(HttpTestingController);
    navigate = vi
      .spyOn(TestBed.inject(Router), 'navigate')
      .mockResolvedValue(true);
    const fixture = TestBed.createComponent(NuevoDecimoPage);
    const el = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    fixture.detectChanges();
    ctrl
      .expectOne((r) => r.url === URL && r.method === 'GET')
      .flush({
        data: existing.map((p, i) => ({ id: `r${i}`, ...p })),
        meta: { page: 1, pageSize: 100, total: existing.length },
      });
    await settle();
    await settle();
    const select = query<HTMLSelectElement>(el, '#partida');
    const submit = async () => {
      query(el, 'form').dispatchEvent(new Event('submit'));
      await settle();
      await Promise.resolve();
    };
    return { el, select, settle, submit };
  }

  const options = (select: HTMLSelectElement) =>
    [...select.options].map(
      (o) => `${o.textContent?.trim()}${o.disabled ? ' (off)' : ''}`,
    );

  it('suggests the next partida without a run, paid on its legal date, and marks taken ones (FR-DTM-01)', async () => {
    const { el, select } = await open([
      // A regular run starting the same day doesn't take the partida.
      { kind: 'regular', periodStart: '2026-08-16' },
      { kind: 'decimo', periodStart: '2026-04-16' },
    ]);
    const list = options(select);
    expect(list[0]).toBe('Décimo tercer mes · 3ª partida 2027');
    expect(list).toContain(
      'Décimo tercer mes · 2ª partida 2026 · ya existe (off)',
    );
    expect(list.at(-1)).toBe('Décimo tercer mes · 1ª partida 2025');
    // On 20 dec 2026 the 3ª partida 2026 is already due: the next is the 1ª 2027.
    expect(select.value).toBe('2027-1');
    expect(query<HTMLInputElement>(el, '#payDate').value).toBe('15/04/2027');
    expect(query(el, '#partida-hint').textContent).toContain(
      '16 dic 2026 – 15 abr 2027',
    );
  });

  it('moves the pay date with the partida, and creates the draft', async () => {
    const { el, select, settle, submit } = await open([]);
    select.value = '2026-3';
    select.dispatchEvent(new Event('change'));
    await settle();
    expect(query<HTMLInputElement>(el, '#payDate').value).toBe('15/12/2026');
    await submit();
    const req = ctrl.expectOne((r) => r.url === URL && r.method === 'POST');
    expect(req.request.body).toEqual({
      kind: 'decimo',
      year: 2026,
      partida: 3,
      payDate: '2026-12-15',
    });
    req.flush({ data: { id: 'r9' } });
    await new Promise((r) => setTimeout(r));
    expect(navigate).toHaveBeenCalledWith(['/planillas', 'r9'], {
      queryParams: { creada: 1 },
    });
  });

  it('shows the API errors on their fields', async () => {
    const { el, submit, settle } = await open([]);
    await submit();
    ctrl
      .expectOne((r) => r.url === URL && r.method === 'POST')
      .flush(
        {
          code: 'PAYROLL_PERIOD_EXISTS',
          message:
            'Ya hay una planilla de décimo de esta empresa para esa partida.',
          fields: { partida: 'Esta partida ya tiene planilla.' },
        },
        { status: 409, statusText: 'Conflict' },
      );
    await new Promise((r) => setTimeout(r));
    await settle();
    expect(query(el, '[role="alert"]').textContent).toContain(
      'Ya hay una planilla de décimo de esta empresa para esa partida.',
    );
    expect(query(el, '#partida-error').textContent).toContain(
      'Esta partida ya tiene planilla.',
    );
  });
});
