import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { query } from '../../testing/dom';
import { SessionStore } from '../core/session.store';
import { CambiarSalarioPage } from './cambiar-salario.page';

const BASE = '/api/v1/companies/c1/employees/e1';

describe('CambiarSalarioPage', () => {
  let ctrl: HttpTestingController;
  let navigate: ReturnType<typeof vi.spyOn>;

  async function open() {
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
    const fixture = TestBed.createComponent(CambiarSalarioPage);
    fixture.componentRef.setInput('id', 'e1');
    const el = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    fixture.detectChanges();
    ctrl.expectOne(BASE).flush({
      data: {
        firstName: 'María',
        lastName: 'González',
        position: 'Analista contable',
        hireDate: '2021-03-12',
        monthlySalary: '1850.00',
      },
    });
    await settle();
    const set = (id: string, value: string) => {
      const field = query<HTMLInputElement>(el, `#${id}`);
      field.value = value;
      field.dispatchEvent(new Event('input'));
    };
    const submit = async () => {
      query(el, 'form').dispatchEvent(new Event('submit'));
      await settle();
    };
    const error = (id: string) =>
      el.querySelector(`#${id}-error`)?.textContent?.trim();
    return { el, set, submit, error, settle };
  }
  afterEach(() => ctrl.verify());

  it('shows who and the salary today', async () => {
    const { el } = await open();
    expect(
      query(el, '.pt-page-subtitle').textContent?.replace(/\s+/g, ' ').trim(),
    ).toBe('María González · Analista contable · hoy B/. 1,850.00');
    expect(query<HTMLInputElement>(el, '#position').placeholder).toBe(
      'Analista contable',
    );
  });

  it('asks for salary, date and reason (FR-COL-13)', async () => {
    const { submit, error } = await open();
    await submit();
    ctrl.expectNone(`${BASE}/salary-changes`);
    expect(error('monthlySalary')).toBe(
      'Escribe el salario mensual, por ejemplo 950.00.',
    );
    expect(error('validFrom')).toBe('Indica desde cuándo rige el cambio.');
    expect(error('reason')).toBe('Explica el motivo del cambio.');
  });

  it('refuses a date on or before the hire date in the field itself', async () => {
    const { set, submit, error } = await open();
    set('monthlySalary', '2000');
    set('validFrom', '12/03/2021');
    set('reason', 'Ajuste');
    await submit();
    ctrl.expectNone(`${BASE}/salary-changes`);
    expect(error('validFrom')).toBe('La fecha debe ser desde el 13 mar 2021.');
  });

  it('posts the change and returns to the profile with the reopened runs', async () => {
    const { set, submit } = await open();
    set('monthlySalary', ' 2000.00 ');
    set('validFrom', '01/01/2027');
    set('position', 'Contadora');
    set('reason', ' Promoción ');
    await submit();
    const req = ctrl.expectOne(`${BASE}/salary-changes`);
    expect(req.request.body).toEqual({
      monthlySalary: '2000.00',
      validFrom: '2027-01-01',
      position: 'Contadora',
      reason: 'Promoción',
    });
    req.flush({ data: { entry: {}, reopenedRunIds: ['r1', 'r2'] } });
    await Promise.resolve();
    await Promise.resolve();
    expect(navigate).toHaveBeenCalledWith(['/colaboradores', 'e1'], {
      queryParams: { salario: 1, reabiertas: 2 },
    });
  });

  it('shows the server reason when the period is closed', async () => {
    const { el, set, submit, error, settle } = await open();
    set('monthlySalary', '2000');
    set('validFrom', '01/12/2026');
    set('reason', 'Ajuste');
    await submit();
    ctrl.expectOne(`${BASE}/salary-changes`).flush(
      {
        code: 'SALARY_PERIOD_CLOSED',
        message: 'Ya hay una planilla aprobada hasta el 15 dic 2026.',
        fields: { validFrom: 'Elige una fecha posterior al 15 dic 2026.' },
      },
      { status: 409, statusText: 'Conflict' },
    );
    await settle();
    expect(query(el, '.pt-alert-danger').textContent?.trim()).toBe(
      'Ya hay una planilla aprobada hasta el 15 dic 2026.',
    );
    expect(error('validFrom')).toBe(
      'Elige una fecha posterior al 15 dic 2026.',
    );
    expect(navigate).not.toHaveBeenCalled();
  });
});
