import { httpResource } from '@angular/common/http';
import {
  Component,
  computed,
  inject,
  input,
  numberAttribute,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import type {
  Envelope,
  PayrollRunListMeta,
  PayrollRunSummary,
} from '../core/api.types';
import { fmtBalboas, fmtDate, fmtInt } from '../core/format';
import {
  STATUS_BADGE,
  STATUS_LABEL,
  runName,
  periodRange,
} from '../core/payroll';
import { SessionStore } from '../core/session.store';
import { EmptyState } from '../ui/empty-state';
import { Icon } from '../ui/icon';

const PAGE_SIZE = 20;

/** Payroll runs of the active company, newest period first (FRD-05). */
@Component({
  selector: 'pt-planillas',
  imports: [RouterLink, Icon, EmptyState],
  template: `
    <header class="page-header">
      <div>
        <h1 class="pt-page-title">Planillas</h1>
        @if (company(); as c) {
          <p class="pt-page-subtitle">
            {{ c.legalName }} · pago
            {{ c.payFrequency === 'quincenal' ? 'quincenal' : 'mensual' }}
          </p>
        }
      </div>
      @if (canPrepare()) {
        <div class="header-actions">
          <a
            class="pt-btn pt-btn-secondary"
            routerLink="/planillas/decimo/nueva"
          >
            Planilla de décimo
          </a>
          <a class="pt-btn pt-btn-primary" routerLink="/planillas/nueva">
            <pt-icon name="plus" />Nueva planilla
          </a>
        </div>
      }
    </header>

    @if (borrada()) {
      <div class="pt-alert pt-alert-success" role="status">
        <pt-icon name="check" />
        <p class="pt-alert-text">Borramos el borrador de la planilla.</p>
      </div>
    }

    @if (runs.error()) {
      <div class="pt-alert pt-alert-danger" role="alert">
        <pt-icon name="warning" />
        <div>
          <p class="pt-alert-title">No pudimos cargar las planillas</p>
          <p class="pt-alert-text">Revisa tu conexión e inténtalo de nuevo.</p>
        </div>
        <button
          type="button"
          class="pt-btn pt-btn-secondary pt-btn-sm retry"
          (click)="runs.reload()"
        >
          Reintentar
        </button>
      </div>
    } @else if (runs.isLoading() && !runs.hasValue()) {
      <p class="pt-hint" aria-busy="true">Cargando planillas…</p>
    } @else if (rows().length === 0) {
      <section class="pt-card">
        <pt-empty-state
          icon="payroll"
          title="Aún no hay planillas"
          text="Crea el borrador del período y Peopletrak la calcula con el salario vigente de cada colaborador."
        >
          @if (canPrepare()) {
            <a class="pt-btn pt-btn-primary" routerLink="/planillas/nueva"
              >Crear la primera planilla</a
            >
          }
        </pt-empty-state>
      </section>
    } @else {
      <div class="pt-table-wrap" [attr.aria-busy]="runs.isLoading()">
        <table class="pt-table">
          <caption class="pt-visually-hidden">
            Planillas de
            {{
              company()?.legalName
            }}
          </caption>
          <thead>
            <tr>
              <th scope="col">Período</th>
              <th scope="col">Pago</th>
              <th scope="col" class="pt-col-num">Colaboradores</th>
              <th scope="col" class="pt-col-num">Neto a pagar</th>
              <th scope="col">Estado</th>
            </tr>
          </thead>
          <tbody>
            @for (r of rows(); track r.id) {
              <tr>
                <td>
                  <a class="run-link" [routerLink]="['/planillas', r.id]"
                    ><strong>{{ name(r) }}</strong></a
                  >
                  <span class="pt-cell-sub pt-num">{{
                    periodRange(r.periodStart, r.periodEnd)
                  }}</span>
                </td>
                <td class="pt-num">{{ fmtDate(r.paidAt ?? r.payDate) }}</td>
                <td class="pt-col-num">
                  {{ r.employeeCount ? fmtInt(r.employeeCount) : '—' }}
                </td>
                <td class="pt-col-num">
                  {{ r.employeeCount ? fmtBalboas(r.totals.net) : '—' }}
                </td>
                <td>
                  <span class="pt-badge" [class]="badge[r.status]">{{
                    statusLabel[r.status]
                  }}</span>
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>

      @if (lastPage() > 1) {
        <nav class="pt-pagination" aria-label="Paginación">
          <span
            >Página <span class="pt-num">{{ pagina() }}</span> de
            <span class="pt-num">{{ lastPage() }}</span></span
          >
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
        </nav>
      }
    }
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
    .header-actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2);
    }
    .retry {
      margin-left: auto;
      align-self: center;
    }
    /* The period opens the run; it reads as the row's title, not as a link. */
    .run-link {
      color: var(--ink);
      text-decoration: none;
    }
    .run-link:hover {
      text-decoration: underline;
    }
    @media (max-width: 600px) {
      .page-header {
        flex-direction: column;
        align-items: stretch;
      }
    }
  `,
})
export class PlanillasPage {
  private readonly session = inject(SessionStore);
  private readonly router = inject(Router);

  /** `?pagina=N` */
  readonly pagina = input(1, {
    transform: (v: unknown) => Math.max(1, numberAttribute(v, 1)),
  });
  /** `?borrada=1` after deleting a draft. */
  readonly borrada = input<string>();

  protected readonly fmtBalboas = fmtBalboas;
  protected readonly fmtDate = fmtDate;
  protected readonly fmtInt = fmtInt;
  protected readonly periodRange = periodRange;
  protected readonly statusLabel = STATUS_LABEL;
  protected readonly badge = STATUS_BADGE;

  protected readonly company = this.session.activeCompany;
  /** Not in an archived company: it is read-only (FR-EMP-13). */
  protected readonly canPrepare = computed(
    () =>
      this.session.can('planilla.preparar') &&
      !this.session.activeCompany()?.archivedAt,
  );

  protected readonly runs = httpResource<
    Envelope<PayrollRunSummary[], PayrollRunListMeta>
  >(() => {
    const company = this.company();
    return company
      ? {
          url: `/api/v1/companies/${company.id}/payroll-runs`,
          params: { page: this.pagina(), pageSize: PAGE_SIZE },
        }
      : undefined;
  });

  protected readonly rows = computed(() =>
    this.runs.hasValue() ? this.runs.value().data : [],
  );
  protected readonly lastPage = computed(() => {
    const total = this.runs.hasValue() ? this.runs.value().meta.total : 0;
    return Math.max(1, Math.ceil(total / PAGE_SIZE));
  });

  protected name(r: PayrollRunSummary): string {
    return runName(r);
  }

  protected goTo(page: number) {
    void this.router.navigate([], {
      queryParams: { pagina: page > 1 ? page : null, borrada: null },
      queryParamsHandling: 'merge',
    });
  }
}
