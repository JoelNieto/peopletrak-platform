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

  async function open(
    existing: { periodStart: string; periodEnd: string }[],
    payFrequency = 'quincenal',
    cutoffDays = 0,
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
              payFrequency,
              cutoffDays,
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
      cutoffDate: '2026-12-31',
    });
    req.flush({ data: { id: 'r9' } });
    await new Promise((r) => setTimeout(r));
    expect(navigate).toHaveBeenCalledWith(['/planillas', 'r9'], {
      queryParams: { creada: 1 },
    });
  });

  it("cuts off the company's days before the pay date, until someone changes it (FR-CIC-14)", async () => {
    const { el, select, settle, submit } = await open([], 'quincenal', 3);
    const cutoff = () => query<HTMLInputElement>(el, '#cutoffDate');
    expect(cutoff().value).toBe('28/12/2026');
    expect(query(el, '#cutoffDate-hint').textContent).toContain(
      'La empresa corta 3 días antes del pago.',
    );
    // Moving the period moves the default cut-off with the pay date.
    select.value = '2026-12-01';
    select.dispatchEvent(new Event('change'));
    await settle();
    expect(cutoff().value).toBe('12/12/2026');

    // A cut-off typed by hand stays when the pay date moves.
    cutoff().value = '10/12/2026';
    cutoff().dispatchEvent(new Event('input'));
    await settle();
    const pay = query<HTMLInputElement>(el, '#payDate');
    pay.value = '14/12/2026';
    pay.dispatchEvent(new Event('input'));
    await settle();
    expect(cutoff().value).toBe('10/12/2026');
    await submit();
    const req = ctrl.expectOne((r) => r.url === URL && r.method === 'POST');
    expect(req.request.body).toEqual({
      periodStart: '2026-12-01',
      payDate: '2026-12-14',
      cutoffDate: '2026-12-10',
    });
    req.flush(
      {
        code: 'VALIDATION_FAILED',
        message: 'Revisa los datos marcados.',
        fields: {
          cutoffDate: 'El corte no puede ser después de la fecha de pago.',
        },
      },
      { status: 400, statusText: 'Bad Request' },
    );
    await new Promise((r) => setTimeout(r));
    await settle();
    expect(query(el, '#cutoffDate-error').textContent?.trim()).toBe(
      'El corte no puede ser después de la fecha de pago.',
    );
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

  it('lists months for a monthly company', async () => {
    const { el, select } = await open([], 'mensual');
    expect(select.value).toBe('2026-12-01');
    expect(query<HTMLInputElement>(el, '#payDate').value).toBe('31/12/2026');
    expect(select.options[0].textContent?.trim()).toBe('Marzo 2027');
    expect(query(el, '.pt-page-subtitle').textContent).toContain(
      'pago mensual',
    );
  });

  it('asks for a pay date before sending, and shows the API field errors', async () => {
    const { el, submit, settle } = await open([]);
    const pay = query<HTMLInputElement>(el, '#payDate');
    pay.value = '';
    pay.dispatchEvent(new Event('input'));
    await settle();
    await submit();
    expect(query(el, '#payDate-error').textContent?.trim()).toBe(
      'Elige la fecha de pago.',
    );
    expect(query(el, '[role="alert"]').textContent?.trim()).toBe(
      'Revisa los datos marcados.',
    );

    // Before the period the field itself refuses it; the API has the last word too.
    pay.value = '01/12/2026';
    pay.dispatchEvent(new Event('input'));
    await settle();
    await submit();
    expect(query(el, '#payDate-error').textContent?.trim()).not.toBe(
      'Elige la fecha de pago.',
    );
    ctrl.expectNone((r) => r.method === 'POST');

    pay.value = '20/12/2026';
    pay.dispatchEvent(new Event('input'));
    await settle();
    await submit();
    ctrl
      .expectOne((r) => r.method === 'POST')
      .flush(
        {
          code: 'VALIDATION_FAILED',
          message: 'Revisa los datos marcados.',
          fields: {
            payDate: 'La fecha de pago no puede ser anterior al período.',
          },
        },
        { status: 400, statusText: 'Bad Request' },
      );
    await new Promise((r) => setTimeout(r));
    await settle();
    expect(query(el, '#payDate-error').textContent?.trim()).toBe(
      'La fecha de pago no puede ser anterior al período.',
    );
  });

  it('stretches the list to include the suggestion when the latest run is long ago or far ahead', async () => {
    const old = await open([
      { periodStart: '2026-01-01', periodEnd: '2026-01-15' },
    ]);
    expect(old.select.value).toBe('2026-01-16');
    expect(
      old.select.options[old.select.options.length - 1].textContent?.trim(),
    ).toBe('2ª quincena de enero 2026');

    ctrl.verify();
    TestBed.resetTestingModule();
    const ahead = await open([
      { periodStart: '2027-06-01', periodEnd: '2027-06-15' },
    ]);
    expect(ahead.select.value).toBe('2027-06-16');
    expect(ahead.select.options[0].textContent?.trim()).toBe(
      '2ª quincena de junio 2027',
    );
  });
});
