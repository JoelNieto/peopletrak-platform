import { httpResource } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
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
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './colaboradores.page.html',
  styleUrl: './colaboradores.page.css',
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
  protected readonly canManage = computed(() =>
    this.session.can('colaboradores.gestionar'),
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
