import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { query } from '../../testing/dom';
import { SessionStore } from '../core/session.store';
import { NuevaPlanillaPage } from './nueva-planilla.page';

const URL = '/api/v1/companies/c1/payroll-runs';

describe('NuevaPlanillaPage', () => {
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

  async function open(existing: { periodStart: string; periodEnd: string }[]) {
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
          },
        },
      ],
    });
    ctrl = TestBed.inject(HttpTestingController);
    navigate = vi
      .spyOn(TestBed.inject(Router), 'navigate')
      .mockResolvedValue(true);
    const fixture = TestBed.createComponent(NuevaPlanillaPage);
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
        data: existing.map((p, i) => ({ id: `r${i}`, kind: 'regular', ...p })),
        meta: { page: 1, pageSize: 100, total: existing.length },
      });
    await settle();
    await settle();
    const select = query<HTMLSelectElement>(el, '#periodStart');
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

  it('suggests the period after the latest run, pays on its last day, and marks taken periods (FR-CIC-01)', async () => {
    const { el, select } = await open([
      { periodStart: '2026-12-01', periodEnd: '2026-12-15' },
      { periodStart: '2026-11-16', periodEnd: '2026-11-30' },
    ]);
    expect(select.value).toBe('2026-12-16');
    expect(query<HTMLInputElement>(el, '#payDate').value).toBe('31/12/2026');
    expect(query(el, '#periodStart-hint').textContent).toContain(
      '16–31 dic 2026',
    );
    const list = options(select);
    expect(list[0]).toBe('1ª quincena de febrero 2027'); // three ahead of today's
    expect(list).toContain('1ª quincena de diciembre 2026 · ya existe (off)');
    expect(list.at(-1)).toBe('2ª quincena de septiembre 2026'); // six back
  });

  it('suggests the current period when there are no runs, and moves the pay date with the period', async () => {
    const { el, select, settle } = await open([]);
    expect(select.value).toBe('2026-12-16');
    select.value = '2026-12-01';
    select.dispatchEvent(new Event('change'));
    await settle();
    expect(query<HTMLInputElement>(el, '#payDate').value).toBe('15/12/2026');
  });

  it('creates the draft and opens it', async () => {
    const { submit } = await open([]);
    await submit();
    const req = ctrl.expectOne((r) => r.url === URL && r.method === 'POST');
    expect(req.request.body).toEqual({
      periodStart: '2026-12-16',
      payDate: '2026-12-31',
    });
    req.flush({ data: { id: 'r9' } });
    await new Promise((r) => setTimeout(r));
    expect(navigate).toHaveBeenCalledWith(['/planillas', 'r9'], {
      queryParams: { creada: 1 },
    });
  });

  it('shows the API answer when the period already exists', async () => {
    const { el, submit, settle } = await open([]);
    await submit();
    ctrl
      .expectOne((r) => r.method === 'POST')
      .flush(
        {
          code: 'PAYROLL_PERIOD_EXISTS',
          message: 'Ya existe una planilla para ese período.',
        },
        { status: 409, statusText: 'Conflict' },
      );
    await new Promise((r) => setTimeout(r));
    await settle();
    expect(query(el, '[role="alert"]').textContent?.trim()).toBe(
      'Ya existe una planilla para ese período.',
    );
    expect(navigate).not.toHaveBeenCalled();
  });
});
