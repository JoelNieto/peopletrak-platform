import { httpResource } from '@angular/common/http';
import {
  Component,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  numberAttribute,
  untracked,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import type {
  EmployeeListItem,
  EmployeeListMeta,
  EmployeeStatusFilter,
  Envelope,
} from '../core/api.types';
import { fmtBalboas, fmtDate, fmtInt } from '../core/format';
import { SessionStore } from '../core/session.store';
import { EmptyState } from '../ui/empty-state';
import { Icon } from '../ui/icon';

const PAGE_SIZE = 20;
const TABS: { id: EmployeeStatusFilter; label: string }[] = [
  { id: 'activos', label: 'Activos' },
  { id: 'incompletos', label: 'Datos incompletos' },
  { id: 'inactivos', label: 'Inactivos' },
  { id: 'todos', label: 'Todos' },
];

@Component({
  selector: 'pt-colaboradores',
  imports: [RouterLink, Icon, EmptyState],
  template: `
    <header class="page-header">
      <div>
        <h1 class="pt-page-title">Colaboradores</h1>
        <p class="pt-page-subtitle">
          @if (meta(); as m) {
            <span class="pt-num">{{ fmtInt(m.counts.activos) }}</span>
            {{ m.counts.activos === 1 ? 'activo' : 'activos' }}
          }
        </p>
      </div>
      @if (canManage()) {
        <div class="header-actions">
          <a
            class="pt-btn pt-btn-secondary"
            routerLink="/colaboradores/importar"
          >
            <pt-icon name="upload" />Importar Excel
          </a>
          <a class="pt-btn pt-btn-primary" routerLink="/colaboradores/nuevo">
            <pt-icon name="plus" />Agregar colaborador
          </a>
        </div>
      }
    </header>

    <div class="pt-tabs" role="tablist" aria-label="Estado">
      @for (tab of tabs; track tab.id; let i = $index) {
        <button
          type="button"
          class="pt-tab"
          role="tab"
          [attr.aria-selected]="status() === tab.id"
          [attr.tabindex]="status() === tab.id ? 0 : -1"
          aria-controls="colaboradores-panel"
          (click)="setTab(tab.id)"
          (keydown)="onTabKey($event, i)"
        >
          {{ tab.label }}
          @if (meta(); as m) {
            <span class="pt-tab-count">{{ fmtInt(m.counts[tab.id]) }}</span>
          }
        </button>
      }
    </div>

    <div id="colaboradores-panel" role="tabpanel" class="panel">
      <div class="filters">
        <div class="pt-field search">
          <label class="pt-label" for="q">Buscar</label>
          <span class="pt-select-wrap">
            <input
              id="q"
              class="pt-input"
              type="search"
              placeholder="Nombre, cédula o cargo"
              [value]="search()"
              (input)="search.set($any($event.target).value)"
            />
            <span class="search-icon"><pt-icon name="search" /></span>
          </span>
        </div>
        <div class="pt-field">
          <label class="pt-label" for="dep">Departamento</label>
          <span class="pt-select-wrap">
            <select
              id="dep"
              class="pt-select"
              [value]="departamento() ?? ''"
              (change)="setDepartment($any($event.target).value)"
            >
              <option value="">Todos</option>
              @for (d of meta()?.departments ?? []; track d) {
                <option [value]="d" [selected]="d === departamento()">
                  {{ d }}
                </option>
              }
            </select>
            <pt-icon name="chevronDown" />
          </span>
        </div>
      </div>

      @if (employees.error()) {
        <div class="pt-alert pt-alert-danger" role="alert">
          <pt-icon name="warning" />
          <div>
            <p class="pt-alert-title">No pudimos cargar los colaboradores</p>
            <p class="pt-alert-text">
              Revisa tu conexión e inténtalo de nuevo.
            </p>
          </div>
          <button
            type="button"
            class="pt-btn pt-btn-secondary pt-btn-sm retry"
            (click)="employees.reload()"
          >
            Reintentar
          </button>
        </div>
      } @else if (employees.isLoading() && !employees.hasValue()) {
        <div
          class="pt-table-wrap"
          aria-busy="true"
          aria-label="Cargando colaboradores"
        >
          <table class="pt-table">
            <tbody>
              @for (i of [1, 2, 3, 4, 5, 6]; track i) {
                <tr>
                  <td>
                    <span
                      class="pt-skeleton pt-skeleton-text"
                      style="width: 180px"
                    ></span>
                  </td>
                  <td>
                    <span
                      class="pt-skeleton pt-skeleton-text"
                      style="width: 140px"
                    ></span>
                  </td>
                  <td>
                    <span
                      class="pt-skeleton pt-skeleton-text"
                      style="width: 90px"
                    ></span>
                  </td>
                  <td>
                    <span
                      class="pt-skeleton pt-skeleton-text"
                      style="width: 90px; margin-left: auto"
                    ></span>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      } @else if (rows().length === 0) {
        <section class="pt-card">
          @if (filtered()) {
            <pt-empty-state
              icon="search"
              title="Ningún colaborador coincide"
              text="Prueba con otro nombre o cédula, o quita el filtro de departamento."
            >
              <button
                type="button"
                class="pt-btn pt-btn-secondary"
                (click)="clearFilters()"
              >
                Limpiar filtros
              </button>
            </pt-empty-state>
          } @else if ((meta()?.counts?.todos ?? 0) === 0) {
            <pt-empty-state
              icon="users"
              title="Aún no hay colaboradores"
              text="Agrega a tu equipo con su salario, cuenta bancaria y fecha de ingreso para calcular la primera planilla."
            >
              @if (canManage()) {
                <a
                  class="pt-btn pt-btn-primary"
                  routerLink="/colaboradores/nuevo"
                  >Agregar colaborador</a
                >
                <a
                  class="pt-btn pt-btn-secondary"
                  routerLink="/colaboradores/importar"
                  >Importar Excel</a
                >
              }
            </pt-empty-state>
          } @else {
            <pt-empty-state
              icon="check"
              title="Nada en esta pestaña"
              text="No hay colaboradores con este estado."
            />
          }
        </section>
      } @else {
        <div class="pt-table-wrap" [attr.aria-busy]="employees.isLoading()">
          <table class="pt-table">
            <caption class="pt-visually-hidden">
              Colaboradores de
              {{
                company()?.legalName
              }}
            </caption>
            <thead>
              <tr>
                <th scope="col">Colaborador</th>
                <th scope="col">Cargo</th>
                <th scope="col">Ingreso</th>
                @if (showSalary()) {
                  <th scope="col" class="pt-col-num">Salario mensual</th>
                }
                <th scope="col">Estado</th>
              </tr>
            </thead>
            <tbody>
              @for (e of rows(); track e.id) {
                <tr>
                  <td>
                    <a
                      class="employee-link"
                      [routerLink]="['/colaboradores', e.id]"
                      ><strong>{{ e.firstName }} {{ e.lastName }}</strong></a
                    >
                    <span class="pt-cell-sub pt-code">
                      <span class="pt-visually-hidden">{{
                        e.idDocumentType === 'cedula'
                          ? 'Cédula terminada en'
                          : 'Pasaporte terminado en'
                      }}</span>
                      {{ e.idDocument }}
                    </span>
                  </td>
                  <td>
                    {{ e.position }}
                    @if (e.department) {
                      <span class="pt-cell-sub">{{ e.department }}</span>
                    }
                  </td>
                  <td class="pt-num">{{ fmtDate(e.hireDate) }}</td>
                  @if (showSalary()) {
                    <td class="pt-col-num">
                      {{ e.monthlySalary ? fmtBalboas(e.monthlySalary) : '—' }}
                    </td>
                  }
                  <td>
                    @if (e.status === 'inactivo') {
                      <span class="pt-badge">Inactivo</span>
                    } @else if (!e.hasBankAccount) {
                      <span class="pt-badge pt-badge-warning"
                        >Sin cuenta bancaria</span
                      >
                    } @else {
                      <span class="pt-badge pt-badge-success">Activo</span>
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>

        @if (range(); as r) {
          <nav class="pt-pagination" aria-label="Paginación">
            <span
              ><span class="pt-num"
                >{{ fmtInt(r.from) }}–{{ fmtInt(r.to) }}</span
              >
              de
              <span class="pt-num">{{ fmtInt(r.total) }}</span>
              colaboradores</span
            >
            @if (lastPage() > 1) {
              <ul class="pt-pages">
                <li>
                  <button
                    type="button"
                    class="pt-page"
                    aria-label="Página anterior"
                    [disabled]="pagina() === 1"
                    (click)="goTo(pagina() - 1)"
                  >
                    <pt-icon name="chevronLeft" />
                  </button>
                </li>
                @for (p of pages(); track $index) {
                  <li>
                    @if (p === null) {
                      <span class="pt-page" aria-hidden="true">…</span>
                    } @else {
                      <button
                        type="button"
                        class="pt-page"
                        [attr.aria-current]="p === pagina() ? 'page' : null"
                        (click)="goTo(p)"
                      >
                        {{ p }}
                      </button>
                    }
                  </li>
                }
                <li>
                  <button
                    type="button"
                    class="pt-page"
                    aria-label="Página siguiente"
                    [disabled]="pagina() === lastPage()"
                    (click)="goTo(pagina() + 1)"
                  >
                    <pt-icon name="chevronRight" />
                  </button>
                </li>
              </ul>
            }
          </nav>
        }
      }
    </div>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-6);
    }
    .page-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      gap: var(--space-4);
      flex-wrap: wrap;
    }
    .panel {
      display: flex;
      flex-direction: column;
      gap: var(--space-4);
    }
    .filters {
      display: flex;
      gap: var(--space-4);
      flex-wrap: wrap;
      align-items: flex-end;
    }
    .filters .pt-field {
      flex: 1 1 200px;
    }
    .filters .search {
      flex: 2 1 320px;
    }
    .search .pt-input {
      width: 100%;
      padding-left: 40px;
    }
    .search-icon {
      position: absolute;
      left: 12px;
      top: 10px;
      color: var(--ink-muted);
      pointer-events: none;
    }
    .retry {
      margin-left: auto;
      align-self: center;
    }

    .header-actions {
      display: flex;
      gap: var(--space-3);
      flex-wrap: wrap;
    }
    @media (max-width: 600px) {
      .page-header,
      .header-actions {
        flex-direction: column;
        align-items: stretch;
      }
      /* Primary action first on a phone. */
      .header-actions {
        flex-direction: column-reverse;
      }
      /* Tabs scroll sideways: fade the edge so the hidden ones read as more. */
      .pt-tabs {
        mask-image: linear-gradient(
          to right,
          #000 calc(100% - 32px),
          transparent
        );
      }
    }

    /* The name opens the profile; it reads as the row's title, not as a link. */
    .employee-link {
      color: var(--ink);
      text-decoration: none;
    }
    .employee-link:hover {
      text-decoration: underline;
    }
  `,
})
export class ColaboradoresPage {
  private readonly session = inject(SessionStore);
  private readonly router = inject(Router);

  // URL query params (bound via withComponentInputBinding) are the source of truth.
  // Absent query params arrive as `undefined`, so defaults are applied below.
  readonly estado = input<EmployeeStatusFilter | undefined>();
  readonly q = input<string | undefined>();
  readonly departamento = input<string | undefined>();
  readonly pagina = input(1, {
    transform: (v: unknown) => Math.max(1, numberAttribute(v, 1)),
  });

  protected readonly status = computed<EmployeeStatusFilter>(() => {
    const v = this.estado();
    return TABS.some((t) => t.id === v)
      ? (v as EmployeeStatusFilter)
      : 'activos';
  });
  protected readonly tabs = TABS;
  protected readonly company = this.session.activeCompany;
  /** Not in an archived company: it is read-only (FR-EMP-13). */
  protected readonly canManage = computed(
    () =>
      this.session.can('colaboradores.gestionar') &&
      !this.session.activeCompany()?.archivedAt,
  );
  protected readonly search = linkedSignal(() => this.q() ?? '');

  protected readonly employees = httpResource<
    Envelope<EmployeeListItem[], EmployeeListMeta>
  >(() => {
    const company = this.company();
    if (!company) return undefined;
    const params: Record<string, string | number> = {
      page: this.pagina(),
      pageSize: PAGE_SIZE,
      status: this.status(),
    };
    const q = this.q();
    if (q) params['q'] = q;
    const department = this.departamento();
    if (department) params['department'] = department;
    return { url: `/api/v1/companies/${company.id}/employees`, params };
  });

  protected readonly rows = computed(() =>
    this.employees.hasValue() ? this.employees.value().data : [],
  );
  protected readonly meta = computed(() =>
    this.employees.hasValue() ? this.employees.value().meta : null,
  );
  protected readonly showSalary = computed(() =>
    this.session.can('salarios.ver'),
  );
  protected readonly filtered = computed(() =>
    Boolean(this.q() || this.departamento()),
  );
  protected readonly lastPage = computed(() =>
    Math.max(1, Math.ceil((this.meta()?.total ?? 0) / PAGE_SIZE)),
  );
  protected readonly range = computed(() => {
    const m = this.meta();
    if (!m || m.total === 0) return null;
    const from = (m.page - 1) * m.pageSize + 1;
    return {
      from,
      to: Math.min(m.total, from + m.pageSize - 1),
      total: m.total,
    };
  });
  protected readonly pages = computed(() =>
    pageWindow(this.pagina(), this.lastPage()),
  );

  protected readonly fmtBalboas = fmtBalboas;
  protected readonly fmtDate = fmtDate;
  protected readonly fmtInt = fmtInt;

  constructor() {
    // Debounced search → URL.
    let timer: ReturnType<typeof setTimeout> | undefined;
    effect((onCleanup) => {
      const value = this.search().trim();
      if (value === untracked(() => this.q() ?? '')) return;
      timer = setTimeout(
        () => this.navigate({ q: value || null, pagina: null }),
        300,
      );
      onCleanup(() => clearTimeout(timer));
    });
  }

  protected setTab(id: EmployeeStatusFilter) {
    this.navigate({ estado: id === 'activos' ? null : id, pagina: null });
  }

  protected setDepartment(value: string) {
    this.navigate({ departamento: value || null, pagina: null });
  }

  protected goTo(page: number) {
    if (page < 1 || page > this.lastPage()) return;
    this.navigate({ pagina: page === 1 ? null : page });
  }

  protected clearFilters() {
    this.search.set('');
    this.navigate({ q: null, departamento: null, pagina: null });
  }

  protected onTabKey(event: KeyboardEvent, index: number) {
    const delta =
      event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!delta) return;
    event.preventDefault();
    const next = (index + delta + TABS.length) % TABS.length;
    this.setTab(TABS[next].id);
    const target = (event.currentTarget as HTMLElement).parentElement?.children[
      next
    ] as HTMLElement | undefined;
    target?.focus();
  }

  private navigate(params: Record<string, string | number | null>) {
    void this.router.navigate([], {
      queryParams: params,
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }
}

/** Page numbers with gaps: 1 … 4 5 6 … 12 */
export function pageWindow(current: number, last: number): (number | null)[] {
  const set = new Set(
    [1, last, current - 1, current, current + 1].filter(
      (p) => p >= 1 && p <= last,
    ),
  );
  const sorted = [...set].sort((a, b) => a - b);
  const out: (number | null)[] = [];
  sorted.forEach((p, i) => {
    if (i > 0 && p - sorted[i - 1] > 1) out.push(null);
    out.push(p);
  });
  return out;
}
