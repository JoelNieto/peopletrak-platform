import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { button, query } from '../../testing/dom';
import type {
  PayrollRunDetail,
  PayrollRunLine,
  PayrollStatus,
} from '../core/api.types';
import { SessionStore } from '../core/session.store';
import { PlanillaPage } from './planilla.page';

const URL = '/api/v1/payroll-runs/r1';

const MARIA: PayrollRunLine = {
  employeeId: 'e1',
  firstName: 'María',
  lastName: 'González',
  position: 'Analista contable',
  gross: '925.00',
  deductions: '177.04',
  net: '747.96',
  employerCost: '1061.44',
  previousNet: '700.00',
  netDifference: '47.96',
  alerts: [],
  result: {
    lines: [
      {
        code: 'SALARIO',
        label: 'Salario quincenal',
        kind: 'earning',
        amount: '925.00',
        formula: '1,850.00 ÷ 2',
      },
      {
        code: 'CSS',
        label: 'Seguro Social (CSS)',
        kind: 'deduction',
        amount: '90.19',
        formula: '9.75% × 925.00',
        tableVersion: 'CSS 2025-04',
      },
      {
        code: 'SE',
        label: 'Seguro Educativo',
        kind: 'deduction',
        amount: '11.56',
        formula: '1.25% × 925.00',
      },
      {
        code: 'ISR',
        label: 'Impuesto sobre la renta',
        kind: 'deduction',
        amount: '75.29',
        formula: 'Proyección anual 24,050.00',
      },
      {
        code: 'CSS_PATRONAL',
        label: 'CSS patronal',
        kind: 'employer',
        amount: '122.56',
        formula: '13.25% × 925.00',
      },
    ],
    tableVersions: {
      css: 'CSS 2025-04',
      isr: 'ISR 2026',
      seguroEducativo: 'SE 2026',
    },
  },
};
const JORGE: PayrollRunLine = {
  ...MARIA,
  employeeId: 'e2',
  firstName: 'Jorge',
  lastName: 'Him',
  previousNet: null,
  netDifference: null,
  alerts: [
    {
      code: 'NO_BANK_ACCOUNT',
      message:
        'Falta la cuenta bancaria: no se podrá incluir en el archivo ACH.',
    },
  ],
};

function run(
  status: PayrollStatus,
  over: Partial<PayrollRunDetail> = {},
): PayrollRunDetail {
  const calculated = status !== 'borrador';
  return {
    id: 'r1',
    companyId: 'c1',
    kind: 'regular',
    frequency: 'quincenal',
    periodStart: '2026-12-01',
    periodEnd: '2026-12-15',
    payDate: '2026-12-15',
    cutoffDate: '2026-12-15',
    status,
    employeeCount: calculated ? 2 : 0,
    totals: calculated
      ? {
          gross: '1850.00',
          deductions: '354.08',
          net: '1495.92',
          employerCost: '2122.88',
        }
      : {
          gross: '0.00',
          deductions: '0.00',
          net: '0.00',
          employerCost: '0.00',
        },
    tableVersions: null,
    createdBy: 'u1',
    calculatedBy: calculated ? 'u1' : null,
    calculatedAt: calculated ? '2026-12-14T13:12:00Z' : null,
    submittedBy: null,
    submittedAt: null,
    returnedBy: null,
    returnedAt: null,
    returnComment: null,
    approvedBy: null,
    approvedAt: null,
    paidAt: null,
    createdAt: '2026-12-14T13:00:00Z',
    previousRun: calculated
      ? { id: 'r0', periodStart: '2026-11-16', periodEnd: '2026-11-30' }
      : null,
    alertCount: calculated ? 1 : 0,
    lines: calculated ? [MARIA, JORGE] : [],
    people: { u1: 'Ana Rodríguez', u2: 'Joel Nieto' },
    novelties: [],
    noveltyWindow: { from: '2026-12-01', to: '2026-12-15' },
    adjustableRuns: [],
    adjustments: [],
    staff: [
      {
        id: 'e1',
        firstName: 'María',
        lastName: 'González',
        position: 'Analista contable',
      },
    ],
    ...over,
  };
}

describe('PlanillaPage', () => {
  let ctrl: HttpTestingController;
  let navigate: ReturnType<typeof vi.spyOn>;

  async function open(
    detail: PayrollRunDetail,
    permissions = ['planilla.preparar', 'planilla.aprobar'],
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
    const fixture = TestBed.createComponent(PlanillaPage);
    fixture.componentRef.setInput('id', 'r1');
    for (const [k, v] of Object.entries(inputs))
      fixture.componentRef.setInput(k, v);
    const el = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    fixture.detectChanges();
    ctrl.expectOne(URL).flush({ data: detail });
    await settle();
    // jsdom has no <dialog> methods; the page's and the novedades' one.
    for (const dialog of el.querySelectorAll('dialog')) {
      dialog.showModal ??= () => dialog.setAttribute('open', '');
      dialog.close ??= () => {
        dialog.removeAttribute('open');
        dialog.dispatchEvent(new Event('close'));
      };
    }
    /** Answers a cycle action, then the detail reload that follows it. */
    const answer = async (
      path: string,
      reply: PayrollRunDetail | { status: number; body: object },
    ) => {
      await Promise.resolve();
      const req = ctrl.expectOne(`${URL}${path}`);
      if (
        'status' in reply &&
        typeof reply.status === 'number' &&
        'body' in reply
      ) {
        req.flush(reply.body, { status: reply.status, statusText: 'Error' });
      } else {
        req.flush({ data: reply });
        await new Promise((r) => setTimeout(r));
        await Promise.resolve();
        ctrl.expectOne(URL).flush({ data: reply });
      }
      await new Promise((r) => setTimeout(r));
      await settle();
      return req.request;
    };
    return { el, settle, answer };
  }
  afterEach(() => ctrl.verify());

  const text = (el: Element) =>
    el.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  it('shows totals, the line per employee with deductions and the difference, and alerts (FR-CIC-03/04)', async () => {
    const { el } = await open(run('calculada'));
    expect(text(query(el, 'h1'))).toBe('1ª quincena de diciembre 2026');
    expect(text(query(el, '.pt-page-subtitle'))).toBe(
      'Período 1–15 dic 2026 · pago 15 dic 2026 · calculada por Ana Rodríguez el 14 dic 2026, 8:12 a. m.',
    );
    expect(text(query(el, '[aria-current="step"]'))).toContain('Calculada');
    const hero = query(el, '.total-hero');
    expect(text(query(hero, '.total-value'))).toBe('B/. 1,495.92');
    expect(text(query(hero, '.total-meta'))).toBe('2 colaboradores');

    const [maria, jorge] = [...el.querySelectorAll('tbody tr')].map((tr) =>
      [...tr.querySelectorAll('td')].map(text),
    );
    expect(maria).toEqual([
      'María GonzálezAnalista contable', // name + position line
      '925.00',
      '90.19',
      '11.56',
      '75.29',
      '0.00',
      '747.96',
      '+47.96',
    ]);
    expect(jorge[0]).toContain('Jorge Him, con alertas');
    expect(jorge[7]).toBe('Nuevo');
    expect(text(query(el, '.pt-alert-warning'))).toContain(
      '1 alerta antes de aprobar Jorge Him: Falta la cuenta bancaria',
    );
  });

  it('explains how a line was calculated, with employer contributions and table versions', async () => {
    const { el, settle } = await open(run('calculada'));
    expect(el.querySelector('.how')).toBeNull();
    query<HTMLButtonElement>(el, '.row-btn').click();
    await settle();
    const how = text(query(el, '.how'));
    expect(how).toContain('Salario quincenal 1,850.00 ÷ 2 925.00');
    expect(how).toContain('Seguro Social (CSS) 9.75% × 925.00 −90.19');
    expect(text(query(el, '.how-net'))).toBe('Neto a pagarB/. 747.96'); // dt + dd
    expect(how).toContain('Aporte patronal: CSS patronal 122.56.');
    expect(how).toContain(
      'Tablas aplicadas: CSS 2025-04 · ISR 2026 · SE 2026.',
    );
    expect(query(el, 'tbody tr[aria-selected="true"]')).toBeTruthy();
  });

  it('offers only the actions the status and the permissions allow (FR-CIC-06/08)', async () => {
    const actions = async (status: PayrollStatus, permissions?: string[]) => {
      TestBed.resetTestingModule();
      const { el } = await open(run(status), permissions);
      return [...el.querySelectorAll('.run-actions button')].map(text);
    };
    expect(await actions('borrador')).toEqual(['Borrar borrador', 'Calcular']);
    expect(await actions('calculada')).toEqual([
      'Recalcular',
      'Enviar a revisión',
    ]);
    expect(await actions('en_revision')).toEqual([
      'Devolver a borrador',
      'Aprobar planilla',
    ]);
    expect(await actions('aprobada')).toEqual(['Marcar como pagada']);
    expect(await actions('pagada')).toEqual([]);
    // RR. HH. prepares but does not approve; consulta only looks.
    expect(await actions('en_revision', ['planilla.preparar'])).toEqual([]);
    expect(await actions('calculada', [])).toEqual([]);
  });

  it('calculates a draft and shows the result', async () => {
    const { el, answer } = await open(run('borrador'));
    expect(text(query(el, '.pt-empty-title'))).toBe(
      'Todavía no está calculada',
    );
    button(query(el, '.run-actions'), 'Calcular').click();
    const req = await answer('/calculate', run('calculada'));
    expect(req.method).toBe('POST');
    expect(text(query(el, '[role="status"]'))).toBe('Calculamos la planilla.');
    expect(el.querySelectorAll('tbody tr').length).toBe(2);
  });

  it('shows why a calculation failed', async () => {
    const { el, answer } = await open(run('borrador'));
    button(query(el, '.run-actions'), 'Calcular').click();
    await answer('/calculate', {
      status: 422,
      body: {
        code: 'LEGAL_TABLES_UNAVAILABLE',
        message: 'No hay tablas legales vigentes para el período.',
      },
    });
    expect(text(query(el, '.pt-alert-danger'))).toBe(
      'No hay tablas legales vigentes para el período.',
    );
  });

  it('returns to draft only with a comment, and shows it (FR-CIC-06)', async () => {
    const { el, settle, answer } = await open(run('en_revision'));
    button(query(el, '.run-actions'), 'Devolver a borrador').click();
    await settle();
    const dialog = query(el, ':scope > dialog');
    button(dialog, 'Devolver a borrador').click();
    await settle();
    expect(text(query(dialog, 'pt-field-error'))).toBe(
      'Explica qué hay que corregir.',
    );

    const comment = query<HTMLTextAreaElement>(dialog, '#comment');
    comment.value = 'Falta la cuenta de Jorge.';
    comment.dispatchEvent(new Event('input'));
    button(dialog, 'Devolver a borrador').click();
    const req = await answer(
      '/return',
      run('borrador', {
        returnedBy: 'u2',
        returnedAt: '2026-12-14T15:00:00Z',
        returnComment: 'Falta la cuenta de Jorge.',
      }),
    );
    expect(req.body).toEqual({ comment: 'Falta la cuenta de Jorge.' });
    expect(text(query(el, '[role="note"]'))).toBe(
      'Devuelta a borrador por Joel Nieto Falta la cuenta de Jorge.',
    );
    expect(text(query(el, '[role="status"]'))).toBe(
      'Devolvimos la planilla a borrador.',
    );
  });

  it('approves after confirming, with the net and the open alerts in view (FR-CIC-07)', async () => {
    const { el, settle, answer } = await open(run('en_revision'));
    button(query(el, '.run-actions'), 'Aprobar planilla').click();
    await settle();
    const dialog = query(el, ':scope > dialog');
    expect(text(dialog)).toContain(
      'Neto a pagar B/. 1,495.92 a 2 colaboradores.',
    );
    expect(text(dialog)).toContain('Tiene 1 alerta sin resolver.');
    button(dialog, 'Aprobar planilla').click();
    await answer(
      '/approve',
      run('aprobada', { approvedBy: 'u2', approvedAt: '2026-12-14T16:00:00Z' }),
    );
    expect(text(query(el, '.pt-page-subtitle'))).toContain(
      'aprobada por Joel Nieto',
    );
    expect(text(query(el, '[role="status"]'))).toBe(
      'Aprobamos la planilla. Ya no se puede cambiar.',
    );
  });

  it('marks an approved run as paid on a date that is not in the future (FR-CIC-09)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-20T15:00:00Z'));
    try {
      const { el, settle, answer } = await open(run('aprobada'));
      button(query(el, '.run-actions'), 'Marcar como pagada').click();
      await settle();
      const dialog = query(el, ':scope > dialog');
      expect(query<HTMLInputElement>(dialog, '#paidAt').value).toBe(
        '15/12/2026',
      );
      button(dialog, 'Marcar como pagada').click();
      const req = await answer('/pay', run('pagada', { paidAt: '2026-12-15' }));
      expect(req.body).toEqual({ paidAt: '2026-12-15' });
      expect(text(query(el, '.pt-page-subtitle'))).toContain(
        'pagada el 15 dic 2026',
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('deletes a draft after confirming and goes back to the list (FR-CIC-10)', async () => {
    const { el, settle } = await open(run('borrador'));
    button(query(el, '.run-actions'), 'Borrar borrador').click();
    await settle();
    button(query(el, ':scope > dialog'), 'Borrar borrador').click();
    await Promise.resolve();
    const req = ctrl.expectOne(URL);
    expect(req.request.method).toBe('DELETE');
    req.flush(null, { status: 204, statusText: 'No Content' });
    await new Promise((r) => setTimeout(r));
    expect(navigate).toHaveBeenCalledWith(['/planillas'], {
      queryParams: { borrada: 1 },
    });
  });

  it('shows the novedades while they can change, or when there are some (FR-NOV-01)', async () => {
    const NOVELTY = {
      id: 'n1',
      employeeId: 'e1',
      firstName: 'María',
      lastName: 'González',
      kind: 'bonificacion' as const,
      workDate: null,
      overtimeKind: null,
      hours: null,
      amount: '100.00',
      description: 'Meta',
      createdBy: 'u1',
      createdAt: '2026-12-14T13:00:00Z',
      warning: null,
    };
    const draft = await open(run('borrador'));
    expect(draft.el.querySelector('pt-novedades')).toBeTruthy();
    expect(text(query(draft.el, 'pt-empty-state'))).toContain(
      'su salario vigente y sus novedades',
    );
    TestBed.resetTestingModule();

    // Nothing to show to someone who cannot add any.
    const reader = await open(run('borrador'), []);
    expect(reader.el.querySelector('pt-novedades')).toBeNull();
    TestBed.resetTestingModule();

    const approved = await open(
      run('aprobada', { novelties: [NOVELTY], lines: [MARIA] }),
    );
    expect(text(query(approved.el, 'pt-novedades'))).toContain('Meta');
    expect(approved.el.textContent).not.toContain('Agregar novedad');
    TestBed.resetTestingModule();

    // Deleting the draft takes its novedades with it.
    const withOne = await open(run('borrador', { novelties: [NOVELTY] }));
    button(query(withOne.el, '.run-actions'), 'Borrar borrador').click();
    await withOne.settle();
    expect(text(query(withOne.el, ':scope > dialog'))).toContain(
      'Se borran también su novedad.',
    );
  });

  it('shows what a change to a novedad did and reloads the run (FR-CIC-05)', async () => {
    const { el, settle } = await open(run('calculada'));
    const novedades = query(el, 'pt-novedades');
    button(novedades, 'Agregar novedad').click();
    await settle();
    const select = query<HTMLSelectElement>(novedades, '#nov-employee');
    select.value = 'e1';
    select.dispatchEvent(new Event('change'));
    for (const [id, value] of [
      ['#nov-workDate', '10/12/2026'],
      ['#nov-hours', '2'],
      ['#nov-description', 'Cierre'],
    ]) {
      const input = query<HTMLInputElement>(novedades, id);
      input.value = value;
      input.dispatchEvent(new Event('input'));
    }
    query(novedades, 'form').dispatchEvent(new Event('submit'));
    await Promise.resolve();
    ctrl
      .expectOne(`${URL}/novelties`)
      .flush({ data: { id: 'n9', reopened: true, runStatus: 'borrador' } });
    await new Promise((r) => setTimeout(r));
    await Promise.resolve();
    ctrl.expectOne(URL).flush({ data: run('borrador') });
    await settle();
    expect(text(query(el, '[role="status"]'))).toBe(
      'Agregamos la novedad. La planilla volvió a borrador: calcúlala otra vez.',
    );
    expect(text(query(el, '.pt-badge'))).toContain('Borrador');
  });

  it('lists what later payrolls corrected, and signs a deduction given back (FR-CIC-11)', async () => {
    const at = {
      payrollRunId: 'r9',
      periodStart: '2027-01-01',
      periodEnd: '2027-01-15',
      status: 'calculada' as const,
      employeeId: 'e1',
      firstName: 'María',
      lastName: 'González',
    };
    const refund = {
      code: 'AJUSTE_DESCUENTO',
      label: 'Devolución de descuento: Uniforme',
      kind: 'deduction' as const,
      amount: '-25.00',
      formula: 'Corrige una planilla',
    };
    const { el, settle } = await open(
      run('aprobada', {
        adjustments: [
          {
            ...at,
            kind: 'ajuste_salario_faltante',
            amount: '60.00',
            description: 'Aumento',
          },
          {
            ...at,
            kind: 'vacaciones_no_tomadas',
            amount: '150.00',
            description: null,
          },
        ],
        lines: [
          {
            ...MARIA,
            result: {
              ...MARIA.result,
              lines: [...MARIA.result.lines, refund],
            },
          },
        ],
      }),
    );
    const card = query(el, '[aria-labelledby="adj-title"]');
    const rows = [...card.querySelectorAll('tbody tr')].map((r) =>
      r.textContent?.replace(/\s+/g, ' ').trim(),
    );
    expect(rows[0]).toContain('Salario que faltó pagar Aumento');
    expect(rows[0]).toMatch(/1ª quincena.*Calculada 60\.00$/);
    expect(rows[1]).toMatch(/Vacaciones no tomadas.*−150\.00$/);
    expect(query(card, 'a').getAttribute('href')).toBe('/planillas/r9');

    query<HTMLButtonElement>(el, '.row-btn').click();
    await settle();
    const values = [...el.querySelectorAll('.how-lines dd')].map((d) =>
      d.textContent?.trim(),
    );
    expect(values).toContain('25.00');
    expect(values.some((v) => v?.startsWith('−'))).toBe(true);
  });

  it('says so when the run does not exist', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: SessionStore,
          useValue: { activeCompany: () => ({ id: 'c1' }), can: () => true },
        },
      ],
    });
    ctrl = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(PlanillaPage);
    fixture.componentRef.setInput('id', 'r1');
    fixture.detectChanges();
    ctrl
      .expectOne(URL)
      .flush(
        { code: 'PAYROLL_RUN_NOT_FOUND' },
        { status: 404, statusText: 'Not Found' },
      );
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(text(query(fixture.nativeElement, '[role="alert"]'))).toContain(
      'No encontramos esa planilla en esta empresa.',
    );
  });

  it('confirms a new draft, and leaves calculating to who prepares runs', async () => {
    const { el } = await open(run('borrador'), ['reportes.ver'], {
      creada: '1',
    });
    expect(text(query(el, '[role="status"]'))).toBe(
      'Creamos el borrador. Calcúlalo para ver el detalle por colaborador.',
    );
    expect(query(el, '.pt-empty-actions').children.length).toBe(0);
    expect(text(query(el, '.pt-page-subtitle'))).toBe(
      'Período 1–15 dic 2026 · pago 15 dic 2026',
    );
  });

  it('sends a calculated run to review and recalculates', async () => {
    const { el, answer } = await open(run('calculada'));
    button(query(el, '.run-actions'), 'Enviar a revisión').click();
    await answer(
      '/submit',
      run('en_revision', {
        submittedBy: 'u1',
        submittedAt: '2026-12-14T14:00:00Z',
        alertCount: 0,
      }),
    );
    expect(text(query(el, '[role="status"]'))).toBe(
      'Enviamos la planilla a revisión.',
    );
    expect(text(query(el, '.pt-page-subtitle'))).toContain(
      'enviada a revisión por Ana Rodríguez',
    );

    TestBed.resetTestingModule();
    const again = await open(run('calculada'));
    button(query(again.el, '.run-actions'), 'Recalcular').click();
    await again.answer('/calculate', run('calculada', { people: {} }));
    expect(text(query(again.el, '.pt-page-subtitle'))).toContain(
      '· calculada el 14 dic 2026',
    );
  });

  it('approves without the alert warning when there is none', async () => {
    const { el, settle } = await open(
      run('en_revision', { alertCount: 0, lines: [MARIA], employeeCount: 1 }),
    );
    expect(el.querySelector('.pt-alert-warning')).toBeNull();
    button(query(el, '.run-actions'), 'Aprobar planilla').click();
    await settle();
    const dialog = query(el, ':scope > dialog');
    expect(text(dialog)).toContain('a 1 colaborador.');
    expect(text(dialog)).not.toContain('sin resolver');
    button(dialog, 'Cancelar').click();
    await settle();
    expect(dialog.hasAttribute('open')).toBe(false);
  });

  it('keeps the dialog open with the API field error when a payment date is refused', async () => {
    const { el, settle, answer } = await open(
      run('aprobada', { payDate: '2027-01-15' }),
    );
    button(query(el, '.run-actions'), 'Marcar como pagada').click();
    await settle();
    const dialog = query(el, ':scope > dialog');
    button(dialog, 'Marcar como pagada').click();
    await answer('/pay', {
      status: 400,
      body: {
        code: 'VALIDATION_FAILED',
        message: 'Revisa los datos.',
        fields: { paidAt: 'La fecha de pago no puede ser futura.' },
      },
    });
    expect(dialog.hasAttribute('open')).toBe(true);
    expect(text(dialog)).toContain('La fecha de pago no puede ser futura.');
  });

  it('shows the paid date, and toggles the calculation panel', async () => {
    const { el, settle } = await open(
      run('pagada', { paidAt: '2026-12-15', alertCount: 0, lines: [MARIA] }),
    );
    expect(text(query(el, '.pt-page-subtitle'))).toContain(
      '· pagada el 15 dic 2026',
    );
    expect(el.querySelectorAll('.run-actions button').length).toBe(0);
    const row = query<HTMLButtonElement>(el, '.row-btn');
    row.click();
    await settle();
    query<HTMLButtonElement>(el, '[aria-label="Cerrar detalle"]').click();
    await settle();
    expect(el.querySelector('.how')).toBeNull();
    row.click();
    await settle();
    row.click();
    await settle();
    expect(el.querySelector('.how')).toBeNull();
  });

  it('names a décimo run by its partida and takes no novedades (FR-DTM-01)', async () => {
    const { el } = await open(
      run('borrador', {
        kind: 'decimo',
        periodStart: '2026-08-16',
        periodEnd: '2026-12-15',
        cutoffDate: '2026-12-15',
        lines: [],
        novelties: [],
        alertCount: 0,
      }),
    );
    expect(text(query(el, 'h1'))).toBe('Décimo tercer mes · 3ª partida 2026');
    expect(text(query(el, '.pt-page-subtitle'))).toContain(
      'Período 16 ago – 15 dic 2026',
    );
    expect(el.querySelector('pt-novedades')).toBeNull();
    expect(text(query(el, 'pt-empty-state'))).toContain(
      'los divide entre 12 y aplica la CSS del décimo e ISR, sin Seguro Educativo',
    );
  });

  it('tells a load failure apart from a missing run', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: SessionStore,
          useValue: { activeCompany: () => ({ id: 'c1' }), can: () => true },
        },
      ],
    });
    ctrl = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(PlanillaPage);
    fixture.componentRef.setInput('id', 'r1');
    fixture.detectChanges();
    expect(text(fixture.nativeElement)).toContain('Cargando planilla…');
    ctrl.expectOne(URL).flush(null, { status: 500, statusText: 'Error' });
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(text(query(fixture.nativeElement, '[role="alert"]'))).toContain(
      'No pudimos cargar la planilla. Intenta de nuevo.',
    );
  });

  describe('payment files (FRD-08)', () => {
    let saved: string[];
    beforeEach(() => {
      saved = [];
      globalThis.URL.createObjectURL = vi.fn(() => 'blob:x');
      globalThis.URL.revokeObjectURL = vi.fn();
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(
        function (this: HTMLAnchorElement) {
          saved.push(this.download);
        },
      );
    });
    afterEach(() => vi.restoreAllMocks());

    const flushFile = async (
      settle: () => Promise<void>,
      path: string,
      name: string,
    ) => {
      ctrl.expectOne(`${URL}${path}`).flush(new Blob(['x']), {
        headers: { 'Content-Disposition': `attachment; filename="${name}"` },
      });
      await new Promise((r) => setTimeout(r));
      await settle();
    };

    it('appear only once the run is approved (RN-SAL-01)', async () => {
      for (const status of ['calculada', 'en_revision'] as const) {
        const { el } = await open(run(status), [
          'planilla.aprobar',
          'reportes.ver',
        ]);
        expect(el.querySelector('.pay-files')).toBeNull();
        ctrl.verify();
        TestBed.resetTestingModule();
      }
      const { el } = await open(run('aprobada'), [
        'planilla.aprobar',
        'reportes.ver',
      ]);
      expect(text(query(el, '.pay-files'))).toContain('Archivos de pago');
      expect(el.querySelector('#descargar-comprobantes')).toBeTruthy();
      expect(el.querySelector('#descargar-ach')).toBeTruthy();
    });

    it('keeps the ACH file to who approves runs', async () => {
      const { el } = await open(run('pagada', { paidAt: '2026-12-15' }), [
        'reportes.ver',
      ]);
      expect(el.querySelector('#descargar-comprobantes')).toBeTruthy();
      expect(el.querySelector('#descargar-ach')).toBeNull();
      expect(text(query(el, '.pay-files'))).not.toContain('ACH');
    });

    it('downloads the payslips ZIP and one payslip from the line detail', async () => {
      const { el, settle } = await open(run('aprobada'), ['reportes.ver']);
      query<HTMLButtonElement>(el, '#descargar-comprobantes').click();
      await settle();
      expect(text(query(el, '#descargar-comprobantes'))).toBe('Preparando…');
      await flushFile(settle, '/payslips', 'comprobantes-x.zip');
      expect(text(query(el, '#descargar-comprobantes'))).toBe(
        'Comprobantes (ZIP)',
      );

      query<HTMLButtonElement>(el, '.row-btn').click();
      await settle();
      query<HTMLButtonElement>(el, '#descargar-comprobante').click();
      await settle();
      await flushFile(settle, '/payslips/e1', 'x-maria.pdf');
      expect(saved).toEqual(['comprobantes-x.zip', 'x-maria.pdf']);
    });

    it("downloads the ACH file, or says why it can't", async () => {
      const { el, settle } = await open(run('aprobada'));
      query<HTMLButtonElement>(el, '#descargar-ach').click();
      await settle();
      ctrl.expectOne(`${URL}/ach`).flush(
        new Blob([
          JSON.stringify({
            code: 'ACH_MISSING_ACCOUNTS',
            message: 'Sin cuenta bancaria: María Pérez.',
          }),
        ]),
        { status: 409, statusText: 'Conflict' },
      );
      // jsdom reads the error Blob with a FileReader: wait until it's shown.
      await vi.waitFor(async () => {
        await settle();
        expect(el.querySelector('#download-error')).not.toBeNull();
      });
      expect(text(query(el, '#download-error'))).toBe(
        'Sin cuenta bancaria: María Pérez.',
      );

      query<HTMLButtonElement>(el, '#descargar-ach').click();
      await settle();
      expect(el.querySelector('#download-error')).toBeNull();
      await flushFile(settle, '/ach', 'ach-x.csv');
      expect(saved).toEqual(['ach-x.csv']);
    });
  });
});
