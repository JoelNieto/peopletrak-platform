import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { button, query } from '../../testing/dom';
import type { EmployeeDetail, SalaryHistoryEntry } from '../core/api.types';
import { SessionStore } from '../core/session.store';
import { ExpedientePage } from './expediente.page';

const BASE = '/api/v1/companies/c1/employees/e1';
const MARIA: EmployeeDetail = {
  id: 'e1',
  firstName: 'María',
  lastName: 'González',
  idDocumentType: 'cedula',
  idDocument: '•••1450',
  socialSecurityNumber: '1234567',
  birthDate: '1992-06-14',
  sex: 'F',
  nationality: 'Panameña',
  hireDate: '2021-03-12',
  position: 'Analista contable',
  department: 'Contabilidad',
  contractType: 'indefinido',
  weeklyHours: 48,
  bankCode: 'BANCO_GENERAL',
  bankAccountType: 'ahorros',
  bankAccount: '•••4821',
  status: 'activo',
  terminationDate: null,
  monthlySalary: '1850.00',
  salarySince: '2026-01-01',
};
const HISTORY: SalaryHistoryEntry[] = [
  {
    id: 'h3',
    monthlySalary: '1850.00',
    position: 'Analista contable',
    validFrom: '2026-01-01',
    reason: 'Ajuste anual',
  },
  {
    id: 'h2',
    monthlySalary: '1750.00',
    position: 'Analista contable',
    validFrom: '2025-01-01',
    reason: 'Promoción',
  },
  {
    id: 'h1',
    monthlySalary: '1500.00',
    position: 'Asistente contable',
    validFrom: '2021-03-12',
    reason: 'Salario de ingreso',
  },
];

describe('ExpedientePage', () => {
  let ctrl: HttpTestingController;

  async function open(
    permissions = [
      'colaboradores.gestionar',
      'datos_sensibles.ver',
      'salarios.ver',
    ],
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
    const fixture = TestBed.createComponent(ExpedientePage);
    fixture.componentRef.setInput('id', 'e1');
    for (const [k, v] of Object.entries(inputs))
      fixture.componentRef.setInput(k, v);
    const el = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    // Requests go out on the first render; tests answer them, then settle.
    fixture.detectChanges();
    await Promise.resolve();
    // Renders without waiting: the loans card issues its request on render,
    // and the fixture is not stable until the test answers it.
    const render = async () => {
      fixture.detectChanges();
      await new Promise((resolve) => setTimeout(resolve));
      fixture.detectChanges();
    };
    return { el, settle, render };
  }
  afterEach(() => ctrl.verify());

  const text = (el: HTMLElement) => el.textContent?.replace(/\s+/g, ' ') ?? '';
  const fact = (el: HTMLElement, label: string) => {
    const dt = [...el.querySelectorAll('dt')].find(
      (d) => d.textContent?.trim() === label,
    );
    return dt?.nextElementSibling?.textContent?.replace(/\s+/g, ' ').trim();
  };

  async function loaded(...args: Parameters<typeof open>) {
    const page = await open(...args);
    ctrl.expectOne(BASE).flush({ data: MARIA });
    if (args[0] === undefined || args[0].includes('salarios.ver'))
      ctrl.expectOne(`${BASE}/salary-history`).flush({ data: HISTORY });
    // The loans card asks for its own list once the page shows it.
    await page.render();
    for (const req of ctrl.match(`${BASE}/recurring-deductions`))
      req.flush({ data: [] });
    await page.settle();
    return page;
  }

  it('shows the employee masked, with seniority, contract and payment (FR-COL-15)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-19T15:00:00Z'));
    try {
      const { el } = await loaded();
      expect(query(el, 'h1').textContent?.trim()).toBe('María González');
      expect(text(query(el, '.pt-page-subtitle'))).toContain(
        'Analista contable · Contabilidad · desde 12 mar 2021 (5 años, 9 meses)',
      );
      expect(fact(el, 'Cédula')).toBe('•••1450');
      expect(fact(el, 'Sexo')).toBe('Femenino');
      expect(fact(el, 'Fecha de nacimiento')).toBe('14 jun 1992');
      expect(fact(el, 'Jornada')).toBe('48 h semanales');
      expect(fact(el, 'Salario mensual')).toBe('B/. 1,850.00desde 1 ene 2026'); // second line
      expect(fact(el, 'Banco')).toBe('Banco General');
      expect(fact(el, 'Cuenta ahorros')).toBe('•••4821');
      expect(query(el, '.pt-badge').textContent?.trim()).toBe('Activo');
    } finally {
      vi.useRealTimers();
    }
  });

  it('lists the salary history with each change and position change (FR-COL-14)', async () => {
    const { el } = await loaded();
    const items = [...el.querySelectorAll('.salary-list li')].map(text);
    expect(items[0]).toContain('B/. 1,850.00');
    expect(items[0]).toContain('+5.7%');
    expect(items[0]).toContain('1 ene 2026 · Ajuste anual');
    expect(items[1]).toContain('+16.7%');
    expect(items[1]).toContain('Cargo: Analista contable');
    expect(items[2]).toContain('Salario de ingreso');
    expect(items[2]).not.toContain('%');
  });

  describe('loans and deductions (FR-NOV-02)', () => {
    const LOAN = {
      id: 'd1',
      employeeId: 'e1',
      kind: 'prestamo',
      creditor: 'Caja de Ahorros',
      description: 'Préstamo personal',
      installment: '100.00',
      originalAmount: '250.00',
      balance: '150.00',
      startDate: '2026-11-01',
      status: 'activo',
      closedReason: null,
      movements: [
        {
          id: 'm1',
          payrollRunId: 'r1',
          periodStart: '2026-11-16',
          periodEnd: '2026-11-30',
          amount: '100.00',
          balanceAfter: '150.00',
        },
      ],
    };
    const url = `${BASE}/recurring-deductions`;

    async function withLoan(permissions?: string[], rows: object[] = [LOAN]) {
      const page = await open(permissions);
      ctrl.expectOne(BASE).flush({ data: MARIA });
      ctrl.expectOne(`${BASE}/salary-history`).flush({ data: HISTORY });
      await page.render();
      ctrl.expectOne(url).flush({ data: rows });
      await page.settle();
      const dialog = query<HTMLDialogElement>(page.el, 'dialog');
      dialog.showModal ??= () => dialog.setAttribute('open', '');
      dialog.close ??= () => {
        dialog.removeAttribute('open');
        dialog.dispatchEvent(new Event('close'));
      };
      return page;
    }
    const type = (el: HTMLElement, id: string, value: string) => {
      const input = query<HTMLInputElement>(el, `#${id}`);
      input.value = value;
      input.dispatchEvent(new Event('input'));
    };

    it('lists each one with its cuota, saldo and what runs took from it', async () => {
      const { el } = await withLoan();
      const item = text(query(el, '.ded-item'));
      expect(item).toContain('Préstamo · Caja de Ahorros');
      expect(item).toContain('Activo');
      expect(item).toContain('CuotaB/. 100.00');
      expect(item).toContain('Saldo pendienteB/. 150.00');
      expect(item).toContain('Monto totalB/. 250.00');
      expect(item).toContain('Desde1 nov 2026');
      expect(item).toContain('Descontado en 1 planilla');
      expect(item).toContain('16 nov 2026 al 30 nov 2026');
      expect(item).toContain('−B/. 100.00 · saldo B/. 150.00');
    });

    it('adds a deduction, validating first, and says which runs went back to draft', async () => {
      const { el, settle } = await withLoan();
      button(el, 'Agregar').click();
      await settle();
      button(el, 'Agregar descuento').click();
      await settle();
      expect(text(el)).toContain('Describe el descuento.');
      expect(text(el)).toContain('Escribe la cuota, por ejemplo 50.00.');
      expect(text(el)).toContain('Escribe el monto total, por ejemplo 600.00.');
      ctrl.expectNone(url);

      type(el, 'ded-description', 'Préstamo de la cooperativa');
      type(el, 'ded-installment', '50');
      type(el, 'ded-original', '600');
      type(el, 'ded-start', '01/12/2026');
      await settle();
      button(el, 'Agregar descuento').click();
      const req = ctrl.expectOne(url);
      expect(req.request.method).toBe('POST');
      expect(req.request.body).toMatchObject({
        kind: 'prestamo',
        description: 'Préstamo de la cooperativa',
        installment: '50',
        originalAmount: '600',
        startDate: '2026-12-01',
      });
      req.flush({ data: { ...LOAN, id: 'd2', reopenedRunIds: ['r9'] } });
      await settle();
      ctrl.expectOne(url).flush({ data: [LOAN] });
      await settle();
      expect(text(query(el, '[role="status"]'))).toBe(
        'Agregamos el descuento. Una planilla volvió a borrador para recalcularla.',
      );
    });

    it('closes an active deduction with a reason', async () => {
      const { el, settle } = await withLoan();
      button(el, 'Cerrar').click();
      await settle();
      button(el, 'Cerrar descuento').click();
      await settle();
      expect(text(el)).toContain('Explica el motivo.');
      ctrl.expectNone(`${url}/d1/close`);

      const reason = query<HTMLInputElement>(el, '#ded-reason');
      reason.value = 'Liquidó con el banco';
      reason.dispatchEvent(new Event('input'));
      button(el, 'Cerrar descuento').click();
      const req = ctrl.expectOne(`${url}/d1/close`);
      expect(req.request.body).toEqual({ reason: 'Liquidó con el banco' });
      req.flush({ data: { ...LOAN, status: 'cerrado', reopenedRunIds: [] } });
      await settle();
      ctrl.expectOne(url).flush({ data: [] });
    });

    it('edits an active deduction, with its start date fixed once discounted', async () => {
      const { el, settle } = await withLoan();
      button(el, 'Editar').click();
      await settle();
      expect(text(query(el, '#ded-dialog-title'))).toContain(
        'Editar descuento',
      );
      expect(el.querySelector('#ded-kind')).toBeNull();
      expect(el.querySelector('#ded-original')).toBeNull();
      expect(query<HTMLInputElement>(el, '#ded-start').disabled).toBe(true);
      expect(text(el)).toContain(
        'Ya se descontó en una planilla aprobada: la fecha no cambia.',
      );

      type(el, 'ded-installment', '300');
      button(el, 'Guardar cambios').click();
      await settle();
      expect(text(el)).toContain(
        'La cuota no puede ser mayor que el monto total.',
      );
      ctrl.expectNone(`${url}/d1`);

      type(el, 'ded-installment', '75.50');
      button(el, 'Guardar cambios').click();
      const req = ctrl.expectOne(`${url}/d1`);
      expect(req.request.method).toBe('PATCH');
      expect(req.request.body).toEqual({
        description: 'Préstamo personal',
        creditor: 'Caja de Ahorros',
        installment: '75.50',
        startDate: '2026-11-01',
      });
      req.flush({ data: { ...LOAN, reopenedRunIds: ['r8', 'r9'] } });
      await settle();
      ctrl.expectOne(url).flush({ data: [LOAN] });
      await settle();
      expect(text(query(el, '[role="status"]'))).toBe(
        'Guardamos los cambios del descuento. 2 planillas volvieron a borrador para recalcularlas.',
      );
    });

    it('asks for the creditor when the kind is «Acreedor»', async () => {
      const { el, settle } = await withLoan();
      button(el, 'Agregar').click();
      await settle();
      const kind = query<HTMLSelectElement>(el, '#ded-kind');
      kind.value = 'acreedor';
      kind.dispatchEvent(new Event('change'));
      button(el, 'Agregar descuento').click();
      await settle();
      expect(text(el)).toContain('Escribe el acreedor.');
      ctrl.expectNone(url);
    });

    it('shows a failed close in the dialog and keeps it open', async () => {
      const { el, settle } = await withLoan();
      button(el, 'Cerrar').click();
      await settle();
      type(el, 'ded-reason', 'Liquidó con el banco');
      button(el, 'Cerrar descuento').click();
      ctrl
        .expectOne(`${url}/d1/close`)
        .flush(
          { code: 'FORBIDDEN', message: 'No tienes permiso para esta acción.' },
          { status: 403, statusText: 'Forbidden' },
        );
      await settle();
      expect(text(query(el, '.form-error'))).toBe(
        'No tienes permiso para esta acción.',
      );
      expect(query<HTMLDialogElement>(el, 'dialog').open).toBe(true);
    });

    it('shows paid and closed ones without actions', async () => {
      const { el } = await withLoan(undefined, [
        { ...LOAN, status: 'pagado', balance: '0.00' },
        {
          ...LOAN,
          id: 'd2',
          kind: 'descuento_recurrente',
          creditor: null,
          description: 'Uniformes',
          status: 'cerrado',
          closedReason: 'Acuerdo con el colaborador',
          movements: [],
        },
      ]);
      const [paid, closed] = [...el.querySelectorAll('.ded-item')];
      expect(text(query(paid as HTMLElement, '.pt-badge-info'))).toBe('Pagado');
      expect(text(closed as HTMLElement)).toContain(
        'Descuento recurrente · Uniformes',
      );
      expect(text(closed as HTMLElement)).toContain(
        'Cerrado: Acuerdo con el colaborador',
      );
      expect(el.querySelector('.ded-actions')).toBeNull();
    });

    it('is read-only without colaboradores.gestionar', async () => {
      const { el } = await withLoan(['salarios.ver']);
      expect(text(query(el, '.ded-item'))).toContain('Saldo pendiente');
      expect(el.querySelector('.ded-actions')).toBeNull();
      expect(text(query(el, '.ded-head'))).not.toContain('Agregar');
    });
  });

  it('reveals the full cédula and account on request, and hides them again (FR-COL-16)', async () => {
    const { el, settle } = await loaded();
    button(el, 'Mostrar cédula y cuenta').click();
    ctrl.expectOne(`${BASE}/sensitive`).flush({
      data: { idDocument: '8-812-1450', bankAccount: '040199482100' },
    });
    await settle();
    expect(fact(el, 'Cédula')).toBe('8-812-1450');
    expect(fact(el, 'Cuenta ahorros')).toBe('040199482100');
    button(el, 'Ocultar datos').click();
    await settle();
    expect(fact(el, 'Cédula')).toBe('•••1450');
  });

  it('explains a failed reveal', async () => {
    const { el, settle } = await loaded();
    button(el, 'Mostrar cédula y cuenta').click();
    ctrl
      .expectOne(`${BASE}/sensitive`)
      .flush(
        { code: 'FORBIDDEN', message: 'No tienes permiso para esta acción.' },
        { status: 403, statusText: 'Forbidden' },
      );
    await settle();
    expect(query(el, 'p.pt-error').textContent?.trim()).toBe(
      'No tienes permiso para esta acción.',
    );
  });

  it('shows no actions, reveal or salary to a read-only role', async () => {
    const { el } = await loaded(['colaboradores.ver']);
    expect(el.querySelector('.profile-actions')).toBeNull();
    expect(text(el)).not.toContain('Mostrar cédula y cuenta');
    expect(el.querySelector('.salary-card')).toBeNull();
  });

  it('confirms an edit and a salary change that reopened runs', async () => {
    let page = await loaded(undefined, { editado: '1' });
    expect(query(page.el, '.pt-alert-success').textContent?.trim()).toBe(
      'Guardamos los cambios del colaborador.',
    );
    ctrl.verify();
    TestBed.resetTestingModule();
    page = await loaded(undefined, { salario: '1', reabiertas: '2' });
    expect(query(page.el, '.pt-alert-success').textContent?.trim()).toBe(
      'Guardamos el cambio de salario. 2 planillas calculadas volvieron a borrador para recalcularlas.',
    );
  });

  it('marks an inactive employee and hides the actions', async () => {
    const { el, settle, render } = await open();
    ctrl.expectOne(BASE).flush({
      data: {
        ...MARIA,
        status: 'inactivo',
        terminationDate: '2026-11-30',
        bankAccount: null,
      },
    });
    ctrl.expectOne(`${BASE}/salary-history`).flush({ data: HISTORY });
    await render();
    ctrl.expectOne(`${BASE}/recurring-deductions`).flush({ data: [] });
    await settle();
    expect(
      el.querySelector('pt-descuentos button.pt-btn-secondary'),
    ).toBeNull();
    expect(query(el, '.pt-badge').textContent?.trim()).toBe('Inactivo');
    expect(el.querySelector('.profile-actions')).toBeNull();
    expect(fact(el, 'Fecha de salida')).toBe('30 nov 2026');
    expect(text(el)).toContain(
      'Sin cuenta bancaria: no entrará en el archivo ACH',
    );
  });

  it('says when the employee does not exist', async () => {
    const { el, settle } = await open();
    ctrl.expectOne(BASE).flush(
      {
        code: 'EMPLOYEE_NOT_FOUND',
        message: 'No encontramos ese colaborador.',
      },
      { status: 404, statusText: 'Not Found' },
    );
    ctrl.expectOne(`${BASE}/salary-history`).flush({ data: [] });
    await settle();
    expect(query(el, '[role="alert"]').textContent).toContain(
      'No encontramos ese colaborador en esta empresa.',
    );
  });
});
