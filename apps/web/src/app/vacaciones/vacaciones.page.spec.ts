import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { button, must, query } from '../../testing/dom';
import type { Absence, AbsenceType } from '../core/api.types';
import { SessionStore } from '../core/session.store';
import { VacacionesPage } from './vacaciones.page';

const BASE = '/api/v1/companies/c1/absences';
const PENDING: Absence = {
  id: 'a1',
  employeeId: 'e1',
  firstName: 'Ana',
  lastName: 'Batista',
  position: 'Cajera',
  type: 'incapacidad',
  typeLabel: 'Incapacidad',
  startDate: '2026-12-01',
  endDate: '2026-12-05',
  days: 5,
  unpaidDays: 2,
  employerDays: 3,
  certificate: 'C-9',
  notes: null,
  status: 'registrada',
  cancelledReason: null,
  warning: null,
  discounts: [],
  payment: null,
  returns: [],
  daysToReturn: 0,
};
const VACATION: Absence = {
  ...PENDING,
  id: 'a4',
  type: 'vacaciones',
  typeLabel: 'Vacaciones',
  startDate: '2026-12-16',
  endDate: '2026-12-30',
  days: 15,
  unpaidDays: 15,
  employerDays: 0,
  certificate: null,
};
const APPROVED: Absence = {
  ...PENDING,
  id: 'a2',
  type: 'maternidad',
  typeLabel: 'Licencia de maternidad',
  startDate: '2026-11-16',
  endDate: '2027-03-31',
  days: 136,
  unpaidDays: 136,
  employerDays: 0,
  certificate: null,
  status: 'aprobada',
  warning: 'Pasa de los 98 días con derecho.',
  discounts: [
    {
      payrollRunId: 'r1',
      periodStart: '2026-11-16',
      periodEnd: '2026-11-30',
      days: 15,
      lastDay: '2026-11-30',
    },
  ],
};
const CANCELLED: Absence = {
  ...PENDING,
  id: 'a3',
  type: 'permiso_remunerado',
  typeLabel: 'Permiso remunerado',
  startDate: '2026-12-08',
  endDate: '2026-12-08',
  days: 1,
  unpaidDays: 0,
  employerDays: null,
  certificate: null,
  notes: 'Mudanza',
  status: 'anulada',
  cancelledReason: 'Se registró dos veces',
};
const type = (
  code: string,
  label: string,
  over: Partial<AbsenceType> = {},
) => ({
  code,
  label,
  employerDays: 0,
  employerDaysByCertificate: false,
  requiresCertificate: false,
  entitledDays: null,
  ...over,
});
const TYPES: AbsenceType[] = [
  type('vacaciones', 'Vacaciones'),
  type('incapacidad', 'Incapacidad', {
    employerDays: 3,
    employerDaysByCertificate: true,
    requiresCertificate: true,
  }),
  type('permiso_remunerado', 'Permiso remunerado', { employerDays: null }),
  type('injustificada', 'Ausencia injustificada'),
];
const STAFF = [
  {
    id: 'e1',
    firstName: 'Ana',
    lastName: 'Batista',
    position: 'Cajera',
    hireDate: '2024-01-15',
  },
];

describe('VacacionesPage', () => {
  let ctrl: HttpTestingController;
  const text = (el: Element) =>
    el.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  async function open(
    rows: Absence[] = [PENDING, APPROVED, CANCELLED],
    opts: {
      permissions?: string[];
      archivedAt?: string;
      inputs?: Record<string, string>;
      total?: number;
      fail?: boolean;
    } = {},
  ) {
    const permissions = opts.permissions ?? ['colaboradores.gestionar'];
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
              legalName: 'Clínica',
              archivedAt: opts.archivedAt ?? null,
            }),
            can: (p: string) => permissions.includes(p),
          },
        },
      ],
    });
    ctrl = TestBed.inject(HttpTestingController);
    const navigate = vi
      .spyOn(TestBed.inject(Router), 'navigate')
      .mockResolvedValue(true);
    const fixture = TestBed.createComponent(VacacionesPage);
    for (const [k, v] of Object.entries(opts.inputs ?? {}))
      fixture.componentRef.setInput(k, v);
    const el = fixture.nativeElement as HTMLElement;
    const render = async () => {
      fixture.detectChanges();
      await new Promise((r) => setTimeout(r));
      fixture.detectChanges();
    };
    const answerList = async () => {
      const req = ctrl.expectOne((r) => r.url === BASE && r.method === 'GET');
      if (opts.fail) req.flush({}, { status: 500, statusText: 'Err' });
      else
        req.flush({
          data: rows,
          meta: {
            page: 1,
            pageSize: 20,
            total: opts.total ?? rows.length,
            counts: { registrada: 1, aprobada: 1, anulada: 1, todas: 3 },
          },
        });
      await render();
      return req.request;
    };
    await render();
    const first = await answerList();
    const dialog = query<HTMLDialogElement>(el, 'dialog');
    dialog.showModal ??= () => dialog.setAttribute('open', '');
    dialog.close ??= () => {
      dialog.removeAttribute('open');
      dialog.dispatchEvent(new Event('close'));
    };
    const set = async (selector: string, value: string) => {
      const field = query<HTMLInputElement | HTMLSelectElement>(el, selector);
      field.value = value;
      field.dispatchEvent(
        new Event(field.tagName === 'SELECT' ? 'change' : 'input'),
      );
      field.dispatchEvent(new Event('blur'));
      await render();
    };
    const click = async (label: string) => {
      query<HTMLButtonElement>(el, `button[aria-label="${label}"]`).click();
      await render();
    };
    const answerForm = async (staff = true) => {
      ctrl.expectOne(`${BASE}/types`).flush({ data: TYPES });
      if (staff) ctrl.expectOne(`${BASE}/staff`).flush({ data: STAFF });
      await render();
    };
    const submit = async () => {
      query<HTMLFormElement>(el, 'form').dispatchEvent(new Event('submit'));
      await render();
    };
    const reply = async (
      method: string,
      url: string,
      body: object,
      status = 200,
    ) => {
      const req = ctrl.expectOne({ method, url });
      req.flush(body, { status, statusText: status === 200 ? 'OK' : 'Err' });
      await render();
      return req.request.body;
    };
    return {
      el,
      dialog,
      render,
      set,
      click,
      submit,
      reply,
      answerForm,
      answerList,
      navigate,
      first,
    };
  }
  afterEach(() => ctrl.verify());

  it('lists each absence with its dates, effect and status (FR-AUS-01/03)', async () => {
    const { el, first } = await open();
    expect(first.params.get('status')).toBe('todas');
    const rows = [...el.querySelectorAll('tbody tr')].map((tr) =>
      [...tr.querySelectorAll('td')].slice(0, 5).map(text),
    );
    expect(rows[0]).toEqual([
      'Ana BatistaCajera',
      'Incapacidad Certificado C-9',
      '1 dic 2026 al 5 dic 20265 días',
      'Descuenta 2 días',
      'Por aprobar',
    ]);
    expect(rows[1][2]).toContain('Pasa de los 98 días con derecho.');
    expect(rows[1][3]).toContain(
      '15 días en la planilla del 16 nov 2026 al 30 nov 2026',
    );
    expect(rows[2]).toEqual([
      'Ana BatistaCajera',
      'Permiso remunerado Mudanza',
      '8 dic 20261 día',
      'Sin descuento',
      'AnuladaSe registró dos veces',
    ]);
    expect(text(query(el, '.pt-page-subtitle'))).toBe('1 por aprobar');
    // Days already discounted: it can end earlier, not be annulled.
    expect(text(must(el.querySelectorAll('.row-actions')[1]))).toBe(
      'Terminar antes',
    );
  });

  it('is read-only without the permission or in an archived company', async () => {
    const { el } = await open([PENDING], { permissions: [] });
    expect(el.querySelector('.page-header button')).toBeNull();
    expect(el.querySelector('.row-actions')).toBeNull();
    TestBed.resetTestingModule();
    const archived = await open([PENDING], { archivedAt: '2026-12-01' });
    expect(archived.el.querySelector('.row-actions')).toBeNull();
  });

  it('registers an incapacidad, validating first and showing what it discounts', async () => {
    const t = await open([]);
    expect(t.el.textContent).toContain('Sin vacaciones ni ausencias');
    button(t.el, 'Registrar').click();
    await t.render();
    await t.answerForm();
    await t.submit();
    const errors = [...t.el.querySelectorAll('pt-field-error')].map(text);
    expect(errors).toEqual(
      expect.arrayContaining(['Elige un colaborador.', 'Elige el tipo.']),
    );
    await t.set('#aus-employee', 'e1');
    await t.set('#aus-type', 'incapacidad');
    expect(query<HTMLInputElement>(t.el, '#aus-employer-days').value).toBe('3');
    await t.set('#aus-start', '05/12/2026');
    await t.set('#aus-end', '01/12/2026');
    await t.set('#aus-employer-days', 'x');
    await t.submit();
    expect(t.dialog.textContent).toContain(
      'El último día no puede ser anterior al primero.',
    );
    expect(t.dialog.textContent).toContain(
      'Escribe el número del certificado.',
    );
    expect(t.dialog.textContent).toContain('Escribe los días, por ejemplo 3.');

    await t.set('#aus-start', '01/12/2026');
    await t.set('#aus-end', '05/12/2026');
    await t.set('#aus-employer-days', '4');
    await t.set('#aus-certificate', ' C-9 ');
    expect(text(query(t.el, '#aus-summary'))).toBe(
      '5 días calendario. Se descuenta 1 día en la planilla, a salario mensual ÷ 30.',
    );
    await t.submit();
    const body = await t.reply('POST', BASE, {
      data: { reopenedRunIds: [] },
    });
    expect(body).toEqual({
      employeeId: 'e1',
      type: 'incapacidad',
      startDate: '2026-12-01',
      endDate: '2026-12-05',
      employerDays: 4,
      certificate: 'C-9',
      notes: '',
    });
    await t.answerList();
    expect(text(query(t.el, '.pt-alert-success'))).toContain(
      'Apruébala para que llegue a la planilla.',
    );
  });

  it('registers and approves vacations, saying how they are paid (FR-VAC-03/04)', async () => {
    const t = await open([VACATION]);
    expect(t.el.textContent).toContain(
      'Se pagan en la planilla anterior a su inicio',
    );
    button(t.el, 'Registrar').click();
    await t.render();
    await t.answerForm();
    await t.set('#aus-employee', 'e1');
    await t.set('#aus-type', 'vacaciones');
    await t.set('#aus-start', '16/12/2026');
    await t.set('#aus-end', '30/12/2026');
    expect(text(query(t.el, '#aus-summary'))).toBe(
      '15 días calendario. Se pagan completas en la planilla anterior al primer día, y sus días se descuentan del salario.',
    );
    await t.submit();
    const body = await t.reply('POST', BASE, { data: { reopenedRunIds: [] } });
    expect(body).toEqual({
      employeeId: 'e1',
      type: 'vacaciones',
      startDate: '2026-12-16',
      endDate: '2026-12-30',
      notes: '',
    });
    await t.answerList();
    expect(text(query(t.el, '.pt-alert-success'))).toContain('Apruébalas');

    await t.click('Aprobar Vacaciones de Ana Batista');
    expect(text(t.dialog)).toContain('¿Aprobar estas vacaciones?');
    await t.submit();
    await t.reply('POST', `${BASE}/a4/approve`, {
      data: { reopenedRunIds: [] },
    });
    await t.answerList();
    expect(text(query(t.el, '.pt-alert-success'))).toBe(
      'Aprobamos las vacaciones.',
    );
  });

  it('ends or annuls paid vacations, saying the days are taken back (FR-CIC-11)', async () => {
    const { el, click } = await open([
      {
        ...VACATION,
        status: 'aprobada',
        daysToReturn: 1,
        returns: [
          {
            payrollRunId: 'r2',
            periodStart: '2026-12-16',
            periodEnd: '2026-12-31',
            days: 2,
          },
        ],
        payment: {
          days: 18,
          payrollRunId: 'r1',
          periodStart: '2026-12-01',
          periodEnd: '2026-12-15',
        },
      },
      {
        ...VACATION,
        id: 'a5',
        status: 'anulada',
        cancelledReason: 'Cambio de fechas',
      },
    ]);
    expect(el.textContent).toContain(
      'Pagadas en la planilla del 1 dic 2026 al 15 dic 2026',
    );
    expect(el.textContent).toContain('Sin efecto');
    expect(el.textContent?.replace(/\s+/g, ' ')).toContain(
      '2 días sin tomar: se descontaron en la planilla del 16 dic 2026',
    );
    expect(el.textContent?.replace(/\s+/g, ' ')).toContain(
      '1 día sin tomar: se descuenta en la planilla siguiente',
    );
    for (const name of ['Terminar antes', 'Anular']) {
      await click(`${name} Vacaciones de Ana Batista`);
      expect(text(query(el, 'dialog'))).toContain('Ya se pagaron');
      query<HTMLDialogElement>(el, 'dialog').close();
    }
  });

  it('switches to the balances and the calendar through the URL', async () => {
    const { el } = await open([], { inputs: { vista: 'saldos' } });
    ctrl.expectOne('/api/v1/companies/c1/vacations/balances');
    expect(el.querySelector('pt-saldos')).not.toBeNull();
    expect(el.querySelector('#ausencias-panel')).toBeNull();
    expect(text(query(el, '[aria-current="page"]'))).toBe(
      'Saldos de vacaciones',
    );
    TestBed.resetTestingModule();
    const other = await open([], { inputs: { vista: 'calendario' } });
    ctrl.expectOne((r) => r.url.endsWith('/vacations/calendar'));
    expect(other.el.querySelector('pt-calendario')).not.toBeNull();
  });

  it('edits a registered absence and shows the problems the API finds', async () => {
    const t = await open([PENDING]);
    await t.click('Editar Incapacidad de Ana Batista');
    await t.answerForm(false);
    expect(t.el.querySelector('#aus-employee')).toBeNull();
    await t.set('#aus-type', 'permiso_remunerado');
    expect(t.el.querySelector('#aus-certificate')).toBeNull();
    expect(text(query(t.el, '#aus-summary'))).toContain(
      'No descuenta salario.',
    );
    await t.submit();
    const body = await t.reply(
      'PATCH',
      `${BASE}/a1`,
      {
        code: 'ABSENCE_OVERLAP',
        message: 'Ya tiene una ausencia.',
        fields: { startDate: 'Ya tiene una ausencia del 3 dic 2026.' },
      },
      409,
    );
    expect(body).not.toHaveProperty('employeeId');
    expect(body).not.toHaveProperty('employerDays');
    expect(t.dialog.textContent).toContain(
      'Ya tiene una ausencia del 3 dic 2026.',
    );
    button(t.dialog, 'Cancelar').click();
    await t.render();
    expect(t.el.querySelector('form')).toBeNull();
  });

  it('approves, warning about the payrolls and saying which went back to draft', async () => {
    const t = await open([PENDING]);
    await t.click('Aprobar Incapacidad de Ana Batista');
    expect(text(t.dialog)).toContain(
      'Se descuentan 2 días en la planilla, cada uno a salario mensual ÷ 30.',
    );
    expect(text(t.dialog)).toContain('vuelven a borrador');
    await t.submit();
    await t.reply('POST', `${BASE}/a1/approve`, {
      data: { reopenedRunIds: ['r2'] },
    });
    await t.answerList();
    expect(text(query(t.el, '.pt-alert-success'))).toBe(
      'Aprobamos la ausencia. Una planilla volvió a borrador para recalcularla.',
    );
  });

  it('ends an approved absence earlier', async () => {
    const t = await open([APPROVED]);
    await t.click('Terminar antes Licencia de maternidad de Ana Batista');
    await t.submit();
    expect(t.dialog.textContent).toContain('Indica el último día.');
    // Before the last day a payroll discounted.
    await t.set('#aus-new-end', '20/11/2026');
    await t.submit();
    expect(t.dialog.textContent).toContain(
      'La fecha debe ser desde el 30 nov 2026.',
    );
    await t.set('#aus-new-end', '15/02/2027');
    await t.submit();
    const body = await t.reply('POST', `${BASE}/a2/end`, {
      data: { reopenedRunIds: ['r2', 'r3'] },
    });
    expect(body).toEqual({ endDate: '2027-02-15' });
    await t.answerList();
    expect(t.el.textContent).toContain('2 planillas volvieron a borrador');
  });

  it('annuls with a reason, and shows why it could not', async () => {
    const t = await open([PENDING]);
    await t.click('Anular Incapacidad de Ana Batista');
    await t.submit();
    expect(t.dialog.textContent).toContain('Explica el motivo.');
    await t.set('#aus-reason', 'Error');
    await t.submit();
    const body = await t.reply(
      'POST',
      `${BASE}/a1/cancel`,
      { code: 'ABSENCE_DISCOUNTED', message: 'Ya se descontó.' },
      409,
    );
    expect(body).toEqual({ reason: 'Error' });
    expect(text(query(t.el, '.form-error'))).toBe('Ya se descontó.');
  });

  it('filters by status and changes page through the URL', async () => {
    const t = await open([PENDING], {
      inputs: { estado: 'registrada', pagina: '2' },
      total: 45,
    });
    expect(t.first.params.get('status')).toBe('registrada');
    expect(t.first.params.get('page')).toBe('2');
    const last = () => t.navigate.mock.lastCall?.[1]?.queryParams;
    button(t.el, 'Aprobadas').click();
    expect(last()).toEqual({ estado: 'aprobada', pagina: null });
    query(t.el, '#tab-registrada').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowLeft' }),
    );
    expect(last()).toEqual({ estado: null, pagina: null });
    query<HTMLButtonElement>(t.el, '[aria-label="Página siguiente"]').click();
    expect(last()).toEqual({ pagina: 3 });
    query<HTMLButtonElement>(t.el, '[aria-label="Página anterior"]').click();
    expect(last()).toEqual({ pagina: null });
  });

  it('says when a tab is empty or the list fails', async () => {
    const { el } = await open([], { inputs: { estado: 'anulada' } });
    expect(el.textContent).toContain('Nada en esta pestaña');
    TestBed.resetTestingModule();
    const failed = await open([], { fail: true });
    expect(failed.el.textContent).toContain('No pudimos cargar las ausencias');
  });
});
