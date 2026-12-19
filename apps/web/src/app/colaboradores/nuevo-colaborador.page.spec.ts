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
