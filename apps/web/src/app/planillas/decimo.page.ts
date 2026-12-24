import { httpResource } from '@angular/common/http';
import { Component, computed, inject, input } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import type { DecimoProvision, Envelope } from '../core/api.types';
import { MONTH_NAMES } from '../core/dates';
import { fmtBalboas, fmtDate } from '../core/format';
import {
  decimoName,
  periodRange,
  STATUS_BADGE,
  STATUS_LABEL,
} from '../core/payroll';
import { SessionStore } from '../core/session.store';
import { EmptyState } from '../ui/empty-state';
import { Icon } from '../ui/icon';

/**
 * The décimo of a partida: what each employee has accrued, month by month,
 * from the approved runs (FR-DTM-03), and its run, or a way to create it.
 */
@Component({
  selector: 'pt-decimo',
  imports: [RouterLink, Icon, EmptyState],
  template: `
    <nav aria-label="Ruta" class="breadcrumb">
      <a routerLink="/planillas">Planillas</a> / Décimo tercer mes
    </nav>
    <header class="page-header">
      <div>
        <h1 class="pt-page-title">Décimo tercer mes</h1>
        <p class="pt-page-subtitle">
          Lo acumulado por colaborador en cada partida: ingresos computables de
          las planillas aprobadas entre 12.
        </p>
      </div>
      @if (data(); as d) {
        @if (d.decimoRun; as run) {
          <a
            class="pt-btn pt-btn-secondary"
            [routerLink]="['/planillas', run.id]"
            >Ver la planilla de la partida</a
          >
        } @else if (canPrepare()) {
          <a class="pt-btn pt-btn-primary" routerLink="/planillas/decimo/nueva">
            <pt-icon name="plus" />Planilla de décimo
          </a>
        }
      }
    </header>

    @if (provision.error()) {
      <div class="pt-alert pt-alert-danger" role="alert">
        <pt-icon name="warning" />
        <p class="pt-alert-text">
          No pudimos cargar el décimo. Revisa tu conexión e inténtalo de nuevo.
        </p>
      </div>
    } @else if (data(); as d) {
      <section class="partida-bar" aria-label="Partida">
        <button
          type="button"
          class="pt-icon-btn"
          aria-label="Partida anterior"
          (click)="go(-1)"
        >
          <pt-icon name="chevronLeft" />
        </button>
        <div class="partida-id">
          <h2 class="partida-title">{{ name() }}</h2>
          <p class="partida-sub">
            Ingresos del <span class="pt-num">{{ range() }}</span> · se paga el
            <span class="pt-num">{{ fmtDate(d.payDate) }}</span>
            @if (d.decimoRun; as run) {
              ·
              <span class="pt-badge" [class]="badge[run.status]">{{
                statusLabel[run.status]
              }}</span>
            }
          </p>
        </div>
        <button
          type="button"
          class="pt-icon-btn"
          aria-label="Partida siguiente"
          (click)="go(1)"
        >
          <pt-icon name="chevronRight" />
        </button>
      </section>

      @if (d.openRuns.length) {
        <div class="pt-alert pt-alert-warning" role="note" id="open-runs">
          <pt-icon name="warning" />
          <p class="pt-alert-text">
            Sin contar {{ d.openRuns.join(', ') }}: se suman al aprobarse.
          </p>
        </div>
      }

      @if (d.employees.length === 0) {
        <section class="pt-card">
          <pt-empty-state
            icon="payroll"
            title="Nada acumulado todavía"
            text="El décimo se acumula con cada planilla regular aprobada de la partida."
          />
        </section>
      } @else {
        <div class="pt-table-wrap">
          <table class="pt-table">
            <caption class="pt-visually-hidden">
              Décimo acumulado por colaborador y mes, en balboas
            </caption>
            <thead>
              <tr>
                <th scope="col">Colaborador</th>
                @for (m of d.months; track m) {
                  <th scope="col" class="pt-col-num">{{ monthLabel(m) }}</th>
                }
                <th scope="col" class="pt-col-num">Ingresos computables</th>
                <th scope="col" class="pt-col-num">Décimo acumulado</th>
              </tr>
            </thead>
            <tbody>
              @for (e of d.employees; track e.employeeId) {
                <tr>
                  <th scope="row">
                    <a [routerLink]="['/colaboradores', e.employeeId]"
                      ><strong>{{ e.firstName }} {{ e.lastName }}</strong></a
                    >
                    <span class="pt-cell-sub">{{ e.position }}</span>
                  </th>
                  @for (m of d.months; track m) {
                    <td class="pt-col-num">{{ money(e.byMonth[m]) }}</td>
                  }
                  <td class="pt-col-num">{{ money(e.earnings) }}</td>
                  <td class="pt-col-num">
                    <strong>{{ money(e.provision) }}</strong>
                  </td>
                </tr>
              }
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">Total</th>
                @for (m of d.months; track m) {
                  <td class="pt-col-num">{{ money(d.totals.byMonth[m]) }}</td>
                }
                <td class="pt-col-num">{{ money(d.totals.earnings) }}</td>
                <td class="pt-col-num">
                  <strong id="total-provision">{{
                    fmtBalboas(d.totals.provision)
                  }}</strong>
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
        <p class="pt-hint">
          Cada mes suma las planillas aprobadas que terminan en él. El total de
          cada colaborador es lo que pagará la planilla de la partida.
        </p>
      }
    } @else {
      <p class="pt-hint" aria-busy="true">Cargando décimo…</p>
    }
  `,
  styles: `
    .page-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      gap: var(--space-4);
      flex-wrap: wrap;
      margin-bottom: var(--space-5);
    }
    .partida-bar {
      display: flex;
      align-items: center;
      gap: var(--space-3);
      margin-bottom: var(--space-4);
    }
    .partida-id {
      flex: 1;
    }
    .partida-title {
      margin: 0;
      font: var(--text-heading);
      color: var(--ink);
    }
    .partida-sub {
      margin: var(--space-1) 0 0;
      font: var(--text-small);
      color: var(--ink-muted);
    }
    /* Row headers read as the first cell of their row, not as column titles. */
    tbody th,
    tfoot th {
      background: none;
      color: var(--ink);
      font: var(--text-body);
      white-space: normal;
      border-top: 1px solid var(--line);
    }
    tfoot th,
    tfoot td {
      font-weight: 600;
      border-top: 1px solid var(--line);
    }
    .pt-table-wrap {
      margin-bottom: var(--space-3);
    }
  `,
})
export class DecimoPage {
  private readonly router = inject(Router);
  private readonly session = inject(SessionStore);

  /** `?anio=2027&partida=1`; without them, the partida in course. */
  readonly anio = input<string>();
  readonly partida = input<string>();

  protected readonly fmtBalboas = fmtBalboas;
  protected readonly fmtDate = fmtDate;
  protected readonly badge = STATUS_BADGE;
  protected readonly statusLabel = STATUS_LABEL;
  protected readonly canPrepare = computed(() =>
    this.session.can('planilla.preparar'),
  );

  protected readonly provision = httpResource<Envelope<DecimoProvision>>(() => {
    const company = this.session.activeCompany();
    if (!company) return undefined;
    const year = this.anio();
    const partida = this.partida();
    const params: Record<string, string> =
      year && partida ? { year, partida } : {};
    return {
      url: `/api/v1/companies/${company.id}/decimo-provision`,
      params,
    };
  });
  protected readonly data = computed(() =>
    this.provision.hasValue() ? this.provision.value().data : null,
  );
  protected readonly name = computed(() => {
    const d = this.data();
    return d ? decimoName(d) : '';
  });
  protected readonly range = computed(() => {
    const d = this.data();
    return d ? periodRange(d.start, d.end) : '';
  });

  /** «dic 2026». */
  protected monthLabel(key: string): string {
    const [y, m] = key.split('-').map(Number);
    return `${MONTH_NAMES[m - 1].slice(0, 3)} ${y}`;
  }

  /** «1,234.56», or a dash for a month with nothing approved. */
  protected money(amount: string | undefined): string {
    return amount
      ? Number(amount).toLocaleString('en-US', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })
      : '—';
  }

  /** The previous or next partida. */
  protected go(step: -1 | 1) {
    const d = this.data();
    if (!d) return;
    let year = d.year;
    let partida = d.partida + step;
    if (partida < 1) {
      partida = 3;
      year--;
    } else if (partida > 3) {
      partida = 1;
      year++;
    }
    void this.router.navigate([], {
      queryParams: { anio: year, partida },
    });
  }
}
