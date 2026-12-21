import { button, query } from '../../testing/dom';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import type { EmployeeListItem, EmployeeListMeta } from '../core/api.types';
import { SessionStore } from '../core/session.store';
import { ColaboradoresPage, pageWindow } from './colaboradores.page';

const EMP: EmployeeListItem = {
  id: 'e1',
  firstName: 'María',
  lastName: 'González',
  idDocument: '•••1450',
  idDocumentType: 'cedula',
  position: 'Cajera',
  department: 'Ventas',
  hireDate: '2021-03-12',
  status: 'activo',
  monthlySalary: '1850',
  hasBankAccount: true,
};
const meta = (over: Partial<EmployeeListMeta> = {}): EmployeeListMeta => ({
  page: 1,
  pageSize: 20,
  total: 1,
  counts: { activos: 1, inactivos: 0, incompletos: 0, todos: 1 },
  departments: ['Ventas'],
  ...over,
});

describe('ColaboradoresPage', () => {
  let ctrl: HttpTestingController;
  let navigate: ReturnType<typeof vi.spyOn>;
  let archivedAt: string | null = null;
  const URL = '/api/v1/companies/c1/employees';

  async function open(
    permissions: string[],
    inputs: Record<string, unknown> = {},
    response: { data: EmployeeListItem[]; meta: EmployeeListMeta } | 'error' = {
      data: [EMP],
      meta: meta(),
    },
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
              legalName: 'Comercial Brisas',
              archivedAt,
            }),
            can: (p: string) => permissions.includes(p),
          },
        },
      ],
    });
    ctrl = TestBed.inject(HttpTestingController);
    navigate = vi
      .spyOn(TestBed.inject(Router), 'navigate')
      .mockResolvedValue(true);
    const fixture = TestBed.createComponent(ColaboradoresPage);
    for (const [k, v] of Object.entries(inputs))
      fixture.componentRef.setInput(k, v);
    const el = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      for (let i = 0; i < 3; i++) {
        fixture.detectChanges();
        await new Promise((r) => setTimeout(r));
      }
    };
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r));
    const req = ctrl.expectOne((r) => r.url === URL);
    if (response === 'error')
      req.flush({}, { status: 500, statusText: 'Error' });
    else req.flush(response);
    await settle();
    return { el, settle, req: req.request };
  }
  afterEach(() => ctrl.verify());

  it('requests the active tab, page size and no filters by default', async () => {
    const { req } = await open([]);
    expect(req.params.get('status')).toBe('activos');
    expect(req.params.get('page')).toBe('1');
    expect(req.params.get('pageSize')).toBe('20');
    expect(req.params.has('q')).toBe(false);
    expect(req.params.has('department')).toBe(false);
  });

  it('sends the URL filters to the API', async () => {
    const { req } = await open([], {
      estado: 'inactivos',
      q: 'maria',
      departamento: 'Ventas',
      pagina: '3',
    });
    expect(req.params.get('status')).toBe('inactivos');
    expect(req.params.get('q')).toBe('maria');
    expect(req.params.get('department')).toBe('Ventas');
    expect(req.params.get('page')).toBe('3');
  });

  it('falls back to «activos» for an unknown status', async () => {
    const { req } = await open([], { estado: 'cualquiera' });
    expect(req.params.get('status')).toBe('activos');
  });

  it('shows salary and formats dates only with salarios.ver', async () => {
    const { el } = await open(['salarios.ver']);
    expect(el.textContent).toContain('Salario mensual');
    expect(el.textContent).toContain('B/. 1,850.00');
    expect(el.textContent).toContain('12 mar 2021');
  });

  it('hides the salary column without salarios.ver', async () => {
    const { el } = await open(['colaboradores.ver']);
    expect(el.textContent).toContain('María González');
    expect(el.textContent).not.toContain('Salario mensual');
    expect(el.textContent).not.toContain('1,850');
  });

  it('shows «—» for a missing salary', async () => {
    const { el } = await open(
      ['salarios.ver'],
      {},
      {
        data: [{ ...EMP, monthlySalary: null }],
        meta: meta(),
      },
    );
    expect(el.querySelector('td.pt-col-num')?.textContent?.trim()).toBe('—');
  });

  it('offers add and import only with colaboradores.gestionar', async () => {
    const without = await open(['colaboradores.ver']);
    expect(without.el.textContent).not.toContain('Agregar colaborador');
    expect(without.el.textContent).not.toContain('Importar Excel');
    TestBed.resetTestingModule();
    const withPerm = await open(['colaboradores.gestionar']);
    expect(withPerm.el.textContent).toContain('Agregar colaborador');
    expect(withPerm.el.textContent).toContain('Importar Excel');
  });

  it('offers neither in an archived company (FR-EMP-13)', async () => {
    archivedAt = '2026-12-20T10:00:00Z';
    try {
      const { el } = await open(['colaboradores.gestionar']);
      expect(el.textContent).not.toContain('Agregar colaborador');
      expect(el.textContent).not.toContain('Importar Excel');
    } finally {
      archivedAt = null;
    }
  });

  it('marks status badges: inactive, without bank account, active', async () => {
    const { el } = await open(
      [],
      {},
      {
        data: [
          { ...EMP, id: '1', status: 'inactivo' },
          { ...EMP, id: '2', hasBankAccount: false },
          { ...EMP, id: '3' },
        ],
        meta: meta({ total: 3 }),
      },
    );
    const badges = [...el.querySelectorAll('tbody .pt-badge')].map((b) =>
      b.textContent?.trim(),
    );
    expect(badges).toEqual(['Inactivo', 'Sin cuenta bancaria', 'Activo']);
  });

  it('shows the empty state with actions when there are no employees at all', async () => {
    const { el } = await open(
      ['colaboradores.gestionar'],
      {},
      {
        data: [],
        meta: meta({
          total: 0,
          counts: { activos: 0, inactivos: 0, incompletos: 0, todos: 0 },
        }),
      },
    );
    expect(el.textContent).toContain('Aún no hay colaboradores');
    const actions = el.querySelector('.pt-empty-actions');
    expect(actions?.textContent).toContain('Agregar colaborador');
    expect(actions?.textContent).toContain('Importar Excel');
  });

  it('shows the empty tab state when others have employees', async () => {
    const { el } = await open(
      [],
      { estado: 'inactivos' },
      {
        data: [],
        meta: meta({ total: 0 }),
      },
    );
    expect(el.textContent).toContain('Nada en esta pestaña');
  });

  it('shows «sin resultados» with «Limpiar filtros» when filtering', async () => {
    const { el, settle } = await open(
      [],
      { q: 'zzz' },
      {
        data: [],
        meta: meta({ total: 0 }),
      },
    );
    expect(el.textContent).toContain('Ningún colaborador coincide');
    button(el, 'Limpiar filtros').click();
    await settle();
    expect(navigate).toHaveBeenCalledWith([], {
      queryParams: { q: null, departamento: null, pagina: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  });

  it('shows an error with «Reintentar» that reloads', async () => {
    const { el, settle } = await open([], {}, 'error');
    expect(el.textContent).toContain('No pudimos cargar los colaboradores');
    button(el, 'Reintentar').click();
    await settle();
    ctrl.expectOne((r) => r.url === URL).flush({ data: [EMP], meta: meta() });
    await settle();
    expect(el.textContent).toContain('María González');
  });

  it('shows the range and counts, and paginates', async () => {
    const { el, settle } = await open(
      [],
      { pagina: '2' },
      {
        data: [EMP],
        meta: meta({
          page: 2,
          total: 45,
          counts: { activos: 45, inactivos: 0, incompletos: 0, todos: 45 },
        }),
      },
    );
    expect(el.querySelector('.pt-pagination')?.textContent).toContain('21–40');
    expect(el.querySelector('.pt-pagination')?.textContent).toContain('45');
    query<HTMLButtonElement>(el, '[aria-label="Página siguiente"]').click();
    await settle();
    expect(navigate).toHaveBeenCalledWith([], {
      queryParams: { pagina: 3 },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  });

  it('changing tab resets the page; «activos» clears the URL param', async () => {
    const { el, settle } = await open([]);
    const tabs = el.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    tabs[2].click();
    await settle();
    expect(navigate).toHaveBeenLastCalledWith([], {
      queryParams: { estado: 'inactivos', pagina: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
    tabs[0].click();
    await settle();
    expect(navigate).toHaveBeenLastCalledWith([], {
      queryParams: { estado: null, pagina: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  });

  it('arrow keys move between tabs (wrapping)', async () => {
    const { el, settle } = await open([]);
    const tabs = el.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    tabs[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
    await settle();
    expect(navigate).toHaveBeenLastCalledWith([], {
      queryParams: { estado: 'todos', pagina: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
    navigate.mockClear();
    tabs[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(navigate).not.toHaveBeenCalled();
  });

  it('debounces the search before updating the URL', async () => {
    vi.useFakeTimers();
    try {
      TestBed.configureTestingModule({
        providers: [
          provideRouter([]),
          provideHttpClient(),
          provideHttpClientTesting(),
          {
            provide: SessionStore,
            useValue: { activeCompany: () => null, can: () => false },
          },
        ],
      });
      navigate = vi
        .spyOn(TestBed.inject(Router), 'navigate')
        .mockResolvedValue(true);
      const fixture = TestBed.createComponent(ColaboradoresPage);
      fixture.detectChanges();
      const input = query<HTMLInputElement>(fixture.nativeElement, '#q');
      input.value = ' mar ';
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      await vi.advanceTimersByTimeAsync(299);
      expect(navigate).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(2);
      expect(navigate).toHaveBeenCalledWith([], {
        queryParams: { q: 'mar', pagina: null },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      });
      ctrl = TestBed.inject(HttpTestingController);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('pageWindow', () => {
  it('shows every page when there are few', () => {
    expect(pageWindow(1, 3)).toEqual([1, 2, 3]);
  });
  it('inserts gaps around the current page', () => {
    expect(pageWindow(6, 12)).toEqual([1, null, 5, 6, 7, null, 12]);
  });
  it('has no gap at the edges', () => {
    expect(pageWindow(1, 12)).toEqual([1, 2, null, 12]);
    expect(pageWindow(12, 12)).toEqual([1, null, 11, 12]);
  });
  it('handles a single page', () => {
    expect(pageWindow(1, 1)).toEqual([1]);
  });
});
