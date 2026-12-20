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
    return { el, settle };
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
      'Guardamos el cambio de salario. 2 planillas que lo usaban volvieron a borrador para recalcularla.',
    );
  });

  it('marks an inactive employee and hides the actions', async () => {
    const { el, settle } = await open();
    ctrl.expectOne(BASE).flush({
      data: {
        ...MARIA,
        status: 'inactivo',
        terminationDate: '2026-11-30',
        bankAccount: null,
      },
    });
    ctrl.expectOne(`${BASE}/salary-history`).flush({ data: HISTORY });
    await settle();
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
