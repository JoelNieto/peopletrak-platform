import { query } from '../../testing/dom';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { BANKS } from '@peopletrak/catalogs';
import { SessionStore } from '../core/session.store';
import { NuevoColaboradorPage } from './nuevo-colaborador.page';

describe('NuevoColaboradorPage', () => {
  let ctrl: HttpTestingController;
  let navigate: ReturnType<typeof vi.spyOn>;

  async function open(company: { id: string } | null = { id: 'c1' }) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: SessionStore, useValue: { activeCompany: () => company } },
      ],
    });
    ctrl = TestBed.inject(HttpTestingController);
    navigate = vi
      .spyOn(TestBed.inject(Router), 'navigate')
      .mockResolvedValue(true);
    const fixture = TestBed.createComponent(NuevoColaboradorPage);
    const el = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    await settle();
    const set = (id: string, value: string) => {
      const field = query<HTMLInputElement | HTMLSelectElement>(el, `#${id}`);
      field.value = value;
      field.dispatchEvent(
        new Event(field.tagName === 'SELECT' ? 'change' : 'input'),
      );
    };
    const fillValid = () => {
      set('firstName', 'María');
      set('lastName', 'González');
      set('idDocument', '8-123-456');
      set('hireDate', '2021-03-12');
      set('position', 'Cajera');
      set('monthlySalary', '950.00');
    };
    const submit = async () => {
      query(el, 'form').dispatchEvent(new Event('submit'));
      await settle();
    };
    const error = (id: string) =>
      el.querySelector(`#${id}-error`)?.textContent?.trim();
    return { el, set, fillValid, submit, error, settle };
  }
  afterEach(() => ctrl.verify());

  it('lists every required field when the form is empty', async () => {
    const { el, submit, error } = await open();
    await submit();
    ctrl.expectNone(() => true);
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'Revisa los datos marcados.',
    );
    expect(error('firstName')).toBe('Escribe el nombre.');
    expect(error('lastName')).toBe('Escribe el apellido.');
    expect(error('idDocument')).toBe('Escribe la cédula o el pasaporte.');
    expect(error('hireDate')).toBe('Indica la fecha de ingreso.');
    expect(error('position')).toBe('Escribe el cargo.');
    expect(error('monthlySalary')).toBe(
      'Escribe el salario mensual, por ejemplo 950.00.',
    );
  });

  it.each(['0', '0.00', '-5', 'abc', '950.123', '12345678', '1,500.00'])(
    'rejects the salary «%s»',
    async (salary) => {
      const { fillValid, set, submit, error } = await open();
      fillValid();
      set('monthlySalary', salary);
      await submit();
      ctrl.expectNone(() => true);
      expect(error('monthlySalary')).toBe(
        'Escribe el salario mensual, por ejemplo 950.00.',
      );
    },
  );

  it('requires bank and account type when an account number is given', async () => {
    const { fillValid, set, submit, error } = await open();
    fillValid();
    set('bankAccount', '0123456789');
    await submit();
    ctrl.expectNone(() => true);
    expect(error('bankCode')).toBe('Indica el banco y el tipo de cuenta.');
  });

  it('blocks a birth date that does not exist, even though it is optional (FR-FEC-03)', async () => {
    const { set, fillValid, submit, error } = await open();
    fillValid();
    set('birthDate', '31/02/1990');
    await submit();
    expect(error('birthDate')).toBe(
      'Esa fecha no existe. Revisa el día y el mes.',
    );
    ctrl.expectNone('/api/v1/companies/c1/employees');
  });

  it('limits birth and hire dates to the provisional ranges (#20)', async () => {
    const { set, fillValid, submit, error } = await open();
    fillValid();
    set('birthDate', '01/01/1929');
    set('hireDate', '31/12/1949');
    await submit();
    expect(error('birthDate')).toBe('La fecha debe ser desde el 1 ene 1930.');
    expect(error('hireDate')).toBe('La fecha debe ser desde el 1 ene 1950.');
    ctrl.expectNone('/api/v1/companies/c1/employees');
  });

  it('posts to the active company, omitting empty optional fields', async () => {
    const { fillValid, submit } = await open({ id: 'company-9' });
    fillValid();
    await submit();
    const req = ctrl.expectOne('/api/v1/companies/company-9/employees');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({
      firstName: 'María',
      lastName: 'González',
      idDocumentType: 'cedula',
      idDocument: '8-123-456',
      hireDate: '2021-03-12',
      position: 'Cajera',
      weeklyHours: 48,
      monthlySalary: '950.00',
    });
    req.flush({ data: {} });
    await Promise.resolve();
    await Promise.resolve();
    expect(navigate).toHaveBeenCalledWith(['/colaboradores'], {
      queryParams: { agregado: 1 },
    });
  });

  it('sends bank data when complete', async () => {
    const { fillValid, set, submit } = await open();
    fillValid();
    set('idDocumentType', 'pasaporte');
    set('bankCode', BANKS[0].code);
    set('bankAccountType', 'ahorros');
    set('bankAccount', '0123456789');
    await submit();
    const req = ctrl.expectOne('/api/v1/companies/c1/employees');
    expect(req.request.body).toMatchObject({
      idDocumentType: 'pasaporte',
      bankCode: BANKS[0].code,
      bankAccountType: 'ahorros',
      bankAccount: '0123456789',
    });
    req.flush({ data: {} });
  });

  it('shows the API message and per-field errors, and stays on the page', async () => {
    const { el, fillValid, submit, error, settle } = await open();
    fillValid();
    await submit();
    ctrl.expectOne('/api/v1/companies/c1/employees').flush(
      {
        code: 'VALIDATION_ERROR',
        message: 'Revisa los datos.',
        fields: { idDocument: 'Esa cédula ya existe en la empresa.' },
      },
      { status: 422, statusText: 'Unprocessable' },
    );
    await new Promise((r) => setTimeout(r));
    await settle();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'Revisa los datos.',
    );
    expect(error('idDocument')).toBe('Esa cédula ya existe en la empresa.');
    expect(navigate).not.toHaveBeenCalled();
  });

  it('does nothing without an active company', async () => {
    const { fillValid, submit } = await open(null);
    fillValid();
    await submit();
    ctrl.expectNone(() => true);
  });
});

describe('NuevoColaboradorPage, editing (FR-COL-17)', () => {
  const BASE = '/api/v1/companies/c1/employees/e1';
  let ctrl: HttpTestingController;
  let navigate: ReturnType<typeof vi.spyOn>;

  async function edit() {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: SessionStore,
          useValue: { activeCompany: () => ({ id: 'c1' }) },
        },
      ],
    });
    ctrl = TestBed.inject(HttpTestingController);
    navigate = vi
      .spyOn(TestBed.inject(Router), 'navigate')
      .mockResolvedValue(true);
    const fixture = TestBed.createComponent(NuevoColaboradorPage);
    fixture.componentRef.setInput('id', 'e1');
    const el = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      // The load awaits plain promises, which Angular does not track.
      await new Promise((r) => setTimeout(r));
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    fixture.detectChanges();
    await Promise.resolve();
    return { el, settle };
  }
  afterEach(() => ctrl.verify());

  const detail = {
    id: 'e1',
    firstName: 'María',
    lastName: 'González',
    idDocumentType: 'cedula',
    idDocument: '•••1450',
    socialSecurityNumber: null,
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
    bankAccount: '•••2100',
    status: 'activo',
    terminationDate: null,
    monthlySalary: '1850.00',
    salarySince: '2021-03-12',
    hireDateLocked: false,
  };

  it('fills the form with the full data, the hire date included, and hides position and salary (FR-COL-18)', async () => {
    const { el, settle } = await edit();
    expect(el.textContent).toContain('Cargando colaborador…');
    ctrl.expectOne(BASE).flush({ data: detail });
    ctrl.expectOne(`${BASE}/sensitive`).flush({
      data: { idDocument: '8-812-1450', bankAccount: '040199482100' },
    });
    await settle();
    expect(query(el, 'h1').textContent?.trim()).toBe('Editar colaborador');
    expect(query<HTMLInputElement>(el, '#idDocument').value).toBe('8-812-1450');
    expect(query<HTMLInputElement>(el, '#bankAccount').value).toBe(
      '040199482100',
    );
    expect(query<HTMLSelectElement>(el, '#sex').value).toBe('F');
    expect(query<HTMLInputElement>(el, '#birthDate').value).toBe('14/06/1992');
    for (const id of ['position', 'monthlySalary'])
      expect(el.querySelector(`#${id}`), id).toBeNull();
    expect(query<HTMLInputElement>(el, '#hireDate').value).toBe('12/03/2021');
    expect(query(el, '#hireDate-hint').textContent?.trim()).toBe(
      'Corrígela solo si se capturó mal: las planillas calculadas se recalculan.',
    );

    query<HTMLInputElement>(el, '#department').value = 'Finanzas';
    query(el, '#department').dispatchEvent(new Event('input'));
    query<HTMLInputElement>(el, '#socialSecurityNumber').value = '';
    query(el, 'form').dispatchEvent(new Event('submit'));
    await settle();
    const req = ctrl.expectOne(BASE);
    expect(req.request.method).toBe('PATCH');
    expect(req.request.body).toEqual({
      firstName: 'María',
      lastName: 'González',
      idDocumentType: 'cedula',
      idDocument: '8-812-1450',
      birthDate: '1992-06-14',
      sex: 'F',
      nationality: 'Panameña',
      hireDate: '2021-03-12',
      department: 'Finanzas',
      weeklyHours: 48,
      bankCode: 'BANCO_GENERAL',
      bankAccountType: 'ahorros',
      bankAccount: '040199482100',
    });
    req.flush({ data: { ...detail, reopenedRunIds: ['r1'] } });
    await Promise.resolve();
    await Promise.resolve();
    expect(navigate).toHaveBeenCalledWith(['/colaboradores', 'e1'], {
      queryParams: { editado: 1, reabiertas: 1 },
    });
  });

  it('keeps the hire date fixed once the employee is in an approved run (FR-COL-18)', async () => {
    const { el, settle } = await edit();
    ctrl.expectOne(BASE).flush({ data: { ...detail, hireDateLocked: true } });
    ctrl.expectOne(`${BASE}/sensitive`).flush({
      data: { idDocument: '8-812-1450', bankAccount: '040199482100' },
    });
    await settle();
    const input = query<HTMLInputElement>(el, '#hireDate');
    expect(input.disabled).toBe(true);
    expect(input.getAttribute('aria-describedby')).toBe(
      'hireDate-format hireDate-hint',
    );
    expect(query(el, '#hireDate-hint').textContent?.trim()).toBe(
      'No se puede cambiar: ya está en una planilla aprobada.',
    );
  });

  it('says why the employee could not be loaded', async () => {
    const { el, settle } = await edit();
    ctrl.expectOne(BASE).flush({ data: detail });
    ctrl
      .expectOne(`${BASE}/sensitive`)
      .flush(
        { code: 'FORBIDDEN', message: 'No tienes permiso para esta acción.' },
        { status: 403, statusText: 'Forbidden' },
      );
    await settle();
    expect(query(el, '[role="alert"]').textContent?.trim()).toBe(
      'No tienes permiso para esta acción.',
    );
    expect(el.querySelector('form')).toBeNull();
  });
});
