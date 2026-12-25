import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { button, query } from '../../testing/dom';
import type { VacationBalance } from '../core/api.types';
import { SessionStore } from '../core/session.store';
import { Saldos } from './saldos';

const URL = '/api/v1/companies/c1/vacations/balances';
const ANA: VacationBalance = {
  employeeId: 'e1',
  firstName: 'Ana',
  lastName: 'Batista',
  position: 'Cajera',
  hireDate: '2024-01-15',
  earned: 62.27,
  taken: 5,
  scheduled: 3,
  pending: 57.27,
  available: 54.27,
  nextPeriod: '2027-10-15',
  opening: null,
  needsOpening: true,
  level: 'cerca',
};
const BETO: VacationBalance = {
  ...ANA,
  employeeId: 'e2',
  firstName: 'Beto',
  available: 61,
  opening: { date: '2026-11-30', days: 60.5 },
  needsOpening: false,
  level: 'maximo',
};

describe('Saldos', () => {
  let ctrl: HttpTestingController;
  const text = (el: Element) =>
    el.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  async function open(rows: VacationBalance[] | null, canManage = true) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: SessionStore,
          useValue: {
            activeCompany: () => ({ id: 'c1', archivedAt: null }),
            can: () => canManage,
          },
        },
      ],
    });
    ctrl = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(Saldos);
    const el = fixture.nativeElement as HTMLElement;
    const render = async () => {
      fixture.detectChanges();
      await new Promise((r) => setTimeout(r));
      fixture.detectChanges();
    };
    const answer = async () => {
      const req = ctrl.expectOne(URL);
      if (rows)
        req.flush({
          data: rows,
          meta: { date: '2026-12-24', alertDays: 45, maxDays: 60 },
        });
      else req.flush({}, { status: 500, statusText: 'Err' });
      await render();
    };
    await render();
    await answer();
    const dialog = query<HTMLDialogElement>(el, 'dialog');
    dialog.showModal ??= () => dialog.setAttribute('open', '');
    dialog.close ??= () => {
      dialog.removeAttribute('open');
      dialog.dispatchEvent(new Event('close'));
    };
    const set = async (selector: string, value: string) => {
      const field = query<HTMLInputElement>(el, selector);
      field.value = value;
      field.dispatchEvent(new Event('input'));
      field.dispatchEvent(new Event('blur'));
      await render();
    };
    const submit = async () => {
      query(el, 'form').dispatchEvent(new Event('submit'));
      await render();
    };
    return { el, dialog, render, answer, set, submit };
  }
  afterEach(() => ctrl.verify());

  it('shows the days of each employee and who is near the maximum (FR-VAC-02/05)', async () => {
    const { el } = await open([ANA, BETO], false);
    const cells = [...el.querySelectorAll('tbody tr')].map((tr) =>
      [...tr.querySelectorAll('td')].map(text),
    );
    expect(cells[0]).toEqual([
      'Ana BatistaCajera',
      '62.3Sin saldo inicial: cuenta desde el 15 ene 2024',
      '5',
      '3',
      '54.3Cerca del máximo',
      '15 oct 2027',
    ]);
    expect(cells[1][1]).toContain('Saldo inicial 60.5 al 30 nov 2026');
    expect(cells[1][4]).toBe('61.0En el máximo');
    expect(el.querySelector('tbody button')).toBeNull();
  });

  it('saves the opening balance, validating it first (FR-VAC-08)', async () => {
    const t = await open([ANA]);
    query<HTMLButtonElement>(
      t.el,
      '[aria-label="Saldo inicial de Ana Batista"]',
    ).click();
    await t.render();
    await t.submit();
    expect(t.dialog.textContent).toContain('Indica la fecha del saldo.');
    expect(t.dialog.textContent).toContain('Escribe los días');
    await t.set('#sal-date', '30/11/2026');
    await t.set('#sal-days', '12.5');
    await t.submit();
    const bad = ctrl.expectOne(`${URL}/e1/opening`);
    expect(bad.request.method).toBe('PUT');
    expect(bad.request.body).toEqual({ date: '2026-11-30', days: 12.5 });
    bad.flush(
      { message: 'Revisa', fields: { days: 'Usa 400 o menos.' } },
      { status: 400, statusText: 'Err' },
    );
    await t.render();
    expect(t.dialog.textContent).toContain('Usa 400 o menos.');
    await t.submit();
    ctrl
      .expectOne(`${URL}/e1/opening`)
      .flush(
        { code: 'EMPLOYEE_INACTIVE', message: 'Está inactivo.' },
        { status: 409, statusText: 'Err' },
      );
    await t.render();
    expect(text(query(t.el, '.form-error'))).toBe('Está inactivo.');
    await t.submit();
    ctrl.expectOne(`${URL}/e1/opening`).flush({ data: {} });
    await t.render();
    await t.answer();
    expect(text(query(t.el, '.pt-alert-success'))).toBe(
      'Guardamos el saldo inicial de Ana Batista.',
    );
  });

  it('fills in the current opening balance, and can be dismissed', async () => {
    const t = await open([BETO]);
    query<HTMLButtonElement>(t.el, 'tbody button').click();
    await t.render();
    expect(query<HTMLInputElement>(t.el, '#sal-days').value).toBe('60.5');
    button(t.dialog, 'Cancelar').click();
    await t.render();
    expect(t.el.querySelector('form')).toBeNull();
  });

  it('says when there is nobody or the balances fail', async () => {
    expect((await open([])).el.textContent).toContain(
      'Sin colaboradores activos',
    );
    TestBed.resetTestingModule();
    const failed = await open(null);
    expect(failed.el.textContent).toContain('No pudimos cargar los saldos');
    button(failed.el, 'Reintentar').click();
    await failed.render();
    await failed.answer();
  });
});
