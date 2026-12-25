import { HttpClient, httpResource } from '@angular/common/http';
import {
  Component,
  ElementRef,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import type {
  Envelope,
  PayrollRunDetail,
  PayrollRunLine,
} from '../core/api.types';
import { todayInPanama } from '../core/dates';
import { downloadFile } from '../core/download';
import { fmtBalboas, fmtDate, fmtInt } from '../core/format';
import {
  ADJUSTMENTS,
  PAYROLL_STEPS,
  STATUS_BADGE,
  STATUS_LABEL,
  lineBreakdown,
  periodName,
  runName,
  periodRange,
} from '../core/payroll';
import { SessionStore, toUserFacing } from '../core/session.store';
import { DateField } from '../ui/date-field';
import { EmptyState } from '../ui/empty-state';
import { FieldError } from '../ui/field-error';
import { Icon } from '../ui/icon';
import { Novedades } from './novedades';

type Action = 'calculate' | 'submit' | 'return' | 'approve' | 'pay' | 'delete';

const DONE: Record<Exclude<Action, 'delete'>, string> = {
  calculate: 'Calculamos la planilla.',
  submit: 'Enviamos la planilla a revisión.',
  return: 'Devolvimos la planilla a borrador.',
  approve: 'Aprobamos la planilla. Ya no se puede cambiar.',
  pay: 'Marcamos la planilla como pagada.',
};

const timeFmt = new Intl.DateTimeFormat('es-PA', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'America/Panama',
});

/**
 * One payroll run: totals, alerts, the line per employee with how it was
 * calculated, and the cycle's actions (FRD-05 FR-CIC-03/04/06/09/10).
 */
@Component({
  selector: 'pt-planilla',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    Icon,
    EmptyState,
    DateField,
    FieldError,
    Novedades,
  ],
  template: `
    <nav aria-label="Ruta" class="breadcrumb">
      <a routerLink="/planillas">Planillas</a> / {{ title() || 'Planilla' }}
    </nav>

    @if (loadError(); as message) {
      <div class="pt-alert pt-alert-danger" role="alert">
        <pt-icon name="warning" />
        <p class="pt-alert-text">
          {{ message }} <a routerLink="/planillas">Volver a planillas</a>
        </p>
      </div>
    } @else if (run(); as r) {
      <header class="run-head">
        <div class="run-id">
          <div class="run-title">
            <h1 class="pt-page-title">{{ title() }}</h1>
            <span class="pt-badge" [class]="badge[r.status]">{{
              statusLabel[r.status]
            }}</span>
          </div>
          <p class="pt-page-subtitle">
            Período <span class="pt-num">{{ range() }}</span> · pago
            <span class="pt-num">{{ fmtDate(r.payDate) }}</span>
            @if (r.cutoffDate !== r.periodEnd) {
              · corte <span class="pt-num">{{ fmtDate(r.cutoffDate) }}</span>
            }
            @if (lastStep(); as s) {
              · {{ s }}
            }
          </p>
        </div>
        <div class="run-actions">
          @switch (r.status) {
            @case ('borrador') {
              @if (canPrepare()) {
                <button
                  type="button"
                  class="pt-btn pt-btn-ghost"
                  [disabled]="busy()"
                  (click)="openDialog('delete')"
                >
                  Borrar borrador
                </button>
                <button
                  type="button"
                  class="pt-btn pt-btn-primary"
                  [disabled]="busy()"
                  (click)="act('calculate')"
                >
                  {{ busy() === 'calculate' ? 'Calculando…' : 'Calcular' }}
                </button>
              }
            }
            @case ('calculada') {
              @if (canPrepare()) {
                <button
                  type="button"
                  class="pt-btn pt-btn-secondary"
                  [disabled]="busy()"
                  (click)="act('calculate')"
                >
                  {{ busy() === 'calculate' ? 'Calculando…' : 'Recalcular' }}
                </button>
                <button
                  type="button"
                  class="pt-btn pt-btn-primary"
                  [disabled]="busy()"
                  (click)="act('submit')"
                >
                  {{ busy() === 'submit' ? 'Enviando…' : 'Enviar a revisión' }}
                </button>
              }
            }
            @case ('en_revision') {
              @if (canApprove()) {
                <button
                  type="button"
                  class="pt-btn pt-btn-secondary"
                  [disabled]="busy()"
                  (click)="openDialog('return')"
                >
                  Devolver a borrador
                </button>
                <button
                  type="button"
                  class="pt-btn pt-btn-primary"
                  [disabled]="busy()"
                  (click)="openDialog('approve')"
                >
                  Aprobar planilla
                </button>
              }
            }
            @case ('aprobada') {
              @if (canApprove()) {
                <button
                  type="button"
                  class="pt-btn pt-btn-primary"
                  [disabled]="busy()"
                  (click)="openDialog('pay')"
                >
                  Marcar como pagada
                </button>
              }
            }
          }
        </div>
      </header>

      <ol class="steps" aria-label="Ciclo de la planilla">
        @for (s of steps; track s.status; let i = $index) {
          <li
            [class.done]="i < stepIndex()"
            [class.current]="i === stepIndex()"
            [attr.aria-current]="i === stepIndex() ? 'step' : null"
          >
            <span class="step-dot" aria-hidden="true">
              @if (i < stepIndex()) {
                <pt-icon name="check" [size]="14" />
              } @else {
                {{ i + 1 }}
              }
            </span>
            {{ s.label }}
          </li>
        }
      </ol>

      @if (notice(); as n) {
        <div class="pt-alert pt-alert-success" role="status">
          <pt-icon name="check" />
          <p class="pt-alert-text">{{ n }}</p>
        </div>
      }
      @if (actionError(); as m) {
        <div class="pt-alert pt-alert-danger" role="alert">
          <pt-icon name="warning" />
          <p class="pt-alert-text">{{ m }}</p>
        </div>
      }
      @if (r.status === 'borrador' && r.returnComment) {
        <div class="pt-alert pt-alert-warning" role="note">
          <pt-icon name="warning" />
          <div>
            <p class="pt-alert-title">
              Devuelta a borrador{{
                returnedBy() ? ' por ' + returnedBy() : ''
              }}
            </p>
            <p class="pt-alert-text">{{ r.returnComment }}</p>
          </div>
        </div>
      }

      @if (r.novelties.length || noveltiesEditable()) {
        <pt-novedades
          [run]="r"
          [canEdit]="canPrepare()"
          (changed)="noveltyChanged($event)"
        />
      }

      @if (r.adjustments.length) {
        <section class="pt-card" aria-labelledby="adj-title">
          <div class="pt-card-header">
            <h2 id="adj-title" class="pt-card-title">
              Ajustes en planillas posteriores
            </h2>
          </div>
          <div class="pt-table-wrap">
            <table class="pt-table">
              <caption class="pt-visually-hidden">
                Correcciones de esta planilla
              </caption>
              <thead>
                <tr>
                  <th scope="col">Colaborador</th>
                  <th scope="col">Ajuste</th>
                  <th scope="col">Planilla que lo lleva</th>
                  <th scope="col" class="pt-col-num">Monto (B/.)</th>
                </tr>
              </thead>
              <tbody>
                @for (a of r.adjustments; track $index) {
                  <tr>
                    <td>{{ a.firstName }} {{ a.lastName }}</td>
                    <td>
                      {{ adjustmentOf[a.kind].label }}
                      @if (a.description) {
                        <span class="pt-cell-sub">{{ a.description }}</span>
                      }
                    </td>
                    <td>
                      <a [routerLink]="['/planillas', a.payrollRunId]">{{
                        carrier(a.periodStart)
                      }}</a>
                      <span class="pt-cell-sub">{{
                        statusLabel[a.status]
                      }}</span>
                    </td>
                    <td class="pt-col-num">
                      {{ adjustmentOf[a.kind].minus ? '−' : ''
                      }}{{ money(a.amount) }}
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </section>
      }

      @if (r.lines.length === 0) {
        <section class="pt-card">
          <pt-empty-state
            icon="payroll"
            title="Todavía no está calculada"
            [text]="
              r.kind === 'decimo'
                ? 'Al calcularla, Peopletrak suma los ingresos computables de cada colaborador en las planillas aprobadas de la partida, los divide entre 12 y aplica la CSS del décimo e ISR, sin Seguro Educativo.'
                : 'Al calcularla, Peopletrak toma a los colaboradores activos en el período con su salario vigente y sus novedades, y aplica CSS, Seguro Educativo e ISR.'
            "
          >
            @if (canPrepare()) {
              <button
                type="button"
                class="pt-btn pt-btn-primary"
                [disabled]="busy()"
                (click)="act('calculate')"
              >
                {{ busy() === 'calculate' ? 'Calculando…' : 'Calcular' }}
              </button>
            }
          </pt-empty-state>
        </section>
      } @else {
        <section class="totals" aria-label="Totales">
          <div class="pt-card total">
            <span class="total-label">Bruto</span>
            <span class="total-value pt-num">{{
              fmtBalboas(r.totals.gross)
            }}</span>
          </div>
          <div class="pt-card total">
            <span class="total-label">Deducciones</span>
            <span class="total-value pt-num">{{
              fmtBalboas(r.totals.deductions)
            }}</span>
            <span class="total-meta">CSS, SE, ISR y otros</span>
          </div>
          <div class="pt-card total total-hero">
            <span class="total-label">Neto a pagar</span>
            <span class="total-value pt-num">{{
              fmtBalboas(r.totals.net)
            }}</span>
            <span class="total-meta"
              ><span class="pt-num">{{ fmtInt(r.employeeCount) }}</span>
              {{
                r.employeeCount === 1 ? 'colaborador' : 'colaboradores'
              }}</span
            >
          </div>
          <div class="pt-card total">
            <span class="total-label">Costo patronal</span>
            <span class="total-value pt-num">{{
              fmtBalboas(r.totals.employerCost)
            }}</span>
            <span class="total-meta">Bruto más aportes del empleador</span>
          </div>
        </section>

        @if (approved() && (canReports() || canApprove())) {
          <section class="pt-card pay-files" aria-labelledby="pay-files-title">
            <div class="pay-files-text">
              <h2 id="pay-files-title" class="pay-files-title">
                Archivos de pago
              </h2>
              <p class="pay-files-sub">
                Salen de la planilla aprobada: descargarlos otra vez da el mismo
                archivo.
              </p>
            </div>
            <div class="pay-files-actions">
              @if (canReports()) {
                <button
                  id="descargar-comprobantes"
                  type="button"
                  class="pt-btn pt-btn-secondary"
                  [disabled]="downloading()"
                  (click)="download('payslips')"
                >
                  <pt-icon name="download" />{{
                    downloading() === 'payslips'
                      ? 'Preparando…'
                      : 'Comprobantes (ZIP)'
                  }}
                </button>
              }
              @if (canApprove()) {
                <button
                  id="descargar-ach"
                  type="button"
                  class="pt-btn pt-btn-secondary"
                  [disabled]="downloading()"
                  (click)="download('ach')"
                >
                  <pt-icon name="download" />{{
                    downloading() === 'ach' ? 'Preparando…' : 'Archivo ACH'
                  }}
                </button>
              }
            </div>
            @if (canApprove()) {
              <p class="pay-files-note">
                El archivo ACH lleva las cuentas completas; cada descarga queda
                en la bitácora. Formato genérico (CSV) mientras se agrega el de
                tu banco. Confirma los números de ruta de los bancos antes del
                primer pago real.
              </p>
            }
            @if (downloadError(); as m) {
              <div
                id="download-error"
                class="pt-alert pt-alert-danger pay-files-error"
                role="alert"
              >
                <pt-icon name="warning" />
                <p class="pt-alert-text">{{ m }}</p>
              </div>
            }
          </section>
        }

        @if (alerted().length) {
          <div class="pt-alert pt-alert-warning" role="note">
            <pt-icon name="warning" />
            <div>
              <p class="pt-alert-title">
                {{
                  r.alertCount === 1
                    ? '1 alerta'
                    : fmtInt(r.alertCount) + ' alertas'
                }}
                {{ open() ? 'antes de aprobar' : '' }}
              </p>
              <ul class="alert-list">
                @for (l of alerted(); track l.employeeId) {
                  @for (a of l.alerts; track a.code) {
                    <li>
                      <button
                        type="button"
                        class="link-btn"
                        (click)="select(l.employeeId)"
                      >
                        {{ l.firstName }} {{ l.lastName }}</button
                      >: {{ a.message }}
                    </li>
                  }
                }
              </ul>
            </div>
          </div>
        }

        <div class="run-grid">
          <div class="pt-table-wrap">
            <table class="pt-table">
              <caption class="pt-visually-hidden">
                Detalle por colaborador. Elige un colaborador para ver cómo se
                calculó.
              </caption>
              <thead>
                <tr>
                  <th scope="col">Colaborador</th>
                  <th scope="col" class="pt-col-num">Bruto</th>
                  <th scope="col" class="pt-col-num">CSS</th>
                  <th scope="col" class="pt-col-num">SE</th>
                  <th scope="col" class="pt-col-num">ISR</th>
                  <th scope="col" class="pt-col-num">Otros</th>
                  <th scope="col" class="pt-col-num">Neto (B/.)</th>
                  @if (r.previousRun) {
                    <th scope="col" class="pt-col-num">
                      <abbr
                        title="Diferencia de neto contra la planilla anterior"
                        >Dif.</abbr
                      >
                    </th>
                  }
                </tr>
              </thead>
              <tbody>
                @for (l of rows(); track l.line.employeeId) {
                  <tr [attr.aria-selected]="l.line.employeeId === selectedId()">
                    <td>
                      <button
                        type="button"
                        class="row-btn"
                        [attr.aria-pressed]="l.line.employeeId === selectedId()"
                        (click)="select(l.line.employeeId)"
                      >
                        <strong
                          >{{ l.line.firstName }} {{ l.line.lastName }}</strong
                        >
                        @if (l.line.alerts.length) {
                          <span class="alert-dot" title="Tiene alertas"
                            ><pt-icon name="warning" [size]="14" /><span
                              class="pt-visually-hidden"
                              >, con alertas</span
                            ></span
                          >
                        }
                      </button>
                      <span class="pt-cell-sub">{{ l.line.position }}</span>
                    </td>
                    <td class="pt-col-num">{{ money(l.line.gross) }}</td>
                    <td class="pt-col-num">{{ money(l.b.css) }}</td>
                    <td class="pt-col-num">{{ money(l.b.se) }}</td>
                    <td class="pt-col-num">{{ money(l.b.isr) }}</td>
                    <td class="pt-col-num">{{ money(l.b.other) }}</td>
                    <td class="pt-col-num">
                      <strong>{{ money(l.line.net) }}</strong>
                    </td>
                    @if (r.previousRun) {
                      <td
                        class="pt-col-num diff"
                        [class.up]="l.diff > 0"
                        [class.down]="l.diff < 0"
                      >
                        {{ l.diffLabel }}
                      </td>
                    }
                  </tr>
                }
              </tbody>
            </table>
          </div>

          @if (selectedLine(); as l) {
            <aside class="pt-card how" aria-labelledby="how-title">
              <div class="how-head">
                <div>
                  <h2 id="how-title" class="how-title">
                    {{ l.firstName }} {{ l.lastName }}
                  </h2>
                  <p class="how-sub">{{ l.position }} · cómo se calculó</p>
                </div>
                <button
                  type="button"
                  class="pt-icon-btn"
                  aria-label="Cerrar detalle"
                  (click)="selectedId.set(null)"
                >
                  <pt-icon name="chevronRight" />
                </button>
              </div>
              @for (a of l.alerts; track a.code) {
                <p class="how-alert">
                  <pt-icon name="warning" [size]="16" />{{ a.message }}
                </p>
              }
              <dl class="how-lines">
                @for (p of paid(l); track $index) {
                  <div>
                    <dt>
                      {{ p.label }}
                      <span class="how-formula">{{ p.formula }}</span>
                    </dt>
                    <dd class="pt-num">
                      {{ signed(p.kind, p.amount) }}
                    </dd>
                  </div>
                }
                <div class="how-net">
                  <dt>Neto a pagar</dt>
                  <dd class="pt-num">{{ fmtBalboas(l.net) }}</dd>
                </div>
              </dl>
              @if (employer(l).length) {
                <p class="how-foot">
                  Aporte patronal:
                  @for (p of employer(l); track $index; let last = $last) {
                    {{ p.label }}
                    <span class="pt-num">{{ money(p.amount) }}</span>{{
                      last ? '.' : ' · '
                    }}
                  }
                </p>
              }
              @if (versions(l); as v) {
                <p class="how-foot">Tablas aplicadas: {{ v }}.</p>
              }
              <div class="how-links">
                <a
                  class="how-link"
                  [routerLink]="['/colaboradores', l.employeeId]"
                  >Ver expediente</a
                >
                @if (approved() && canReports()) {
                  <button
                    id="descargar-comprobante"
                    type="button"
                    class="pt-btn pt-btn-ghost pt-btn-sm"
                    [disabled]="downloading()"
                    (click)="download('payslip', l.employeeId)"
                  >
                    <pt-icon name="download" [size]="16" />{{
                      downloading() === 'payslip'
                        ? 'Preparando…'
                        : 'Comprobante (PDF)'
                    }}
                  </button>
                }
              </div>
            </aside>
          }
        </div>
      }
    } @else {
      <p class="pt-hint" aria-busy="true">Cargando planilla…</p>
    }

    <dialog
      #dialog
      class="pt-dialog"
      aria-labelledby="dialog-title"
      (close)="dialogFor.set(null)"
    >
      @switch (dialogFor()) {
        @case ('delete') {
          <h2 class="pt-dialog-title" id="dialog-title">
            ¿Borrar el borrador de {{ title() }}?
          </h2>
          <p class="pt-dialog-body">
            @if (run()?.novelties?.length; as n) {
              Se borran también
              {{ n === 1 ? 'su novedad' : 'sus ' + n + ' novedades' }}.
            }
            Podrás crear de nuevo la planilla de este período cuando quieras.
          </p>
          <div class="pt-dialog-footer">
            <button
              type="button"
              class="pt-btn pt-btn-secondary"
              (click)="closeDialog()"
            >
              Cancelar
            </button>
            <button
              type="button"
              class="pt-btn pt-btn-danger"
              [disabled]="busy()"
              (click)="act('delete')"
            >
              {{ busy() ? 'Borrando…' : 'Borrar borrador' }}
            </button>
          </div>
        }
        @case ('approve') {
          <h2 class="pt-dialog-title" id="dialog-title">
            ¿Aprobar {{ title() }}?
          </h2>
          <p class="pt-dialog-body">
            Neto a pagar
            <strong class="pt-num">{{
              fmtBalboas(run()?.totals?.net ?? 0)
            }}</strong>
            a {{ fmtInt(run()?.employeeCount ?? 0) }}
            {{ run()?.employeeCount === 1 ? 'colaborador' : 'colaboradores' }}.
            Una vez aprobada no se puede cambiar: una corrección va como ajuste
            en una planilla posterior.
          </p>
          @if ((run()?.alertCount ?? 0) > 0) {
            <p class="pt-dialog-body warn">
              <pt-icon name="warning" [size]="16" />Tiene
              {{
                run()?.alertCount === 1
                  ? '1 alerta'
                  : fmtInt(run()?.alertCount ?? 0) + ' alertas'
              }}
              sin resolver.
            </p>
          }
          <div class="pt-dialog-footer">
            <button
              type="button"
              class="pt-btn pt-btn-secondary"
              (click)="closeDialog()"
            >
              Cancelar
            </button>
            <button
              type="button"
              class="pt-btn pt-btn-primary"
              [disabled]="busy()"
              (click)="act('approve')"
            >
              {{ busy() ? 'Aprobando…' : 'Aprobar planilla' }}
            </button>
          </div>
        }
        @case ('return') {
          <h2 class="pt-dialog-title" id="dialog-title">Devolver a borrador</h2>
          <p class="pt-dialog-body">
            Quien la preparó verá tu comentario. Al devolverla se borra el
            cálculo: hay que calcularla otra vez.
          </p>
          <div class="pt-field dialog-field">
            <label class="pt-label pt-required" for="comment"
              >Qué hay que corregir</label
            >
            <textarea
              id="comment"
              class="pt-input"
              rows="3"
              maxlength="1000"
              [formControl]="comment"
              [attr.aria-invalid]="!!dialogError()"
              [attr.aria-describedby]="dialogError() ? 'comment-error' : null"
            ></textarea>
            @if (dialogError(); as m) {
              <pt-field-error id="comment-error" [message]="m" />
            }
          </div>
          <div class="pt-dialog-footer">
            <button
              type="button"
              class="pt-btn pt-btn-secondary"
              (click)="closeDialog()"
            >
              Cancelar
            </button>
            <button
              type="button"
              class="pt-btn pt-btn-primary"
              [disabled]="busy()"
              (click)="act('return')"
            >
              {{ busy() ? 'Devolviendo…' : 'Devolver a borrador' }}
            </button>
          </div>
        }
        @case ('pay') {
          <h2 class="pt-dialog-title" id="dialog-title">Marcar como pagada</h2>
          <p class="pt-dialog-body">
            Indica el día en que se hizo el pago. Es el único cambio posible
            después de aprobarla.
          </p>
          <div class="pt-field dialog-field">
            <label class="pt-label pt-required" for="paidAt"
              >Fecha de pago</label
            >
            <pt-date-field
              inputId="paidAt"
              label="Fecha de pago"
              [formControl]="paidAt"
              [max]="today"
              [error]="dialogError()"
            />
          </div>
          <div class="pt-dialog-footer">
            <button
              type="button"
              class="pt-btn pt-btn-secondary"
              (click)="closeDialog()"
            >
              Cancelar
            </button>
            <button
              type="button"
              class="pt-btn pt-btn-primary"
              [disabled]="busy()"
              (click)="act('pay')"
            >
              {{ busy() ? 'Guardando…' : 'Marcar como pagada' }}
            </button>
          </div>
        }
      }
    </dialog>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-6);
    }
    .breadcrumb {
      margin-bottom: calc(-1 * var(--space-4));
    }
    .run-head {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      gap: var(--space-4);
      flex-wrap: wrap;
    }
    .run-title {
      display: flex;
      align-items: center;
      gap: var(--space-3);
      flex-wrap: wrap;
    }
    .run-title .pt-page-title {
      margin: 0;
    }
    .run-id .pt-page-subtitle {
      margin: var(--space-1) 0 0;
    }
    .run-actions {
      display: flex;
      gap: var(--space-3);
      flex-wrap: wrap;
    }
    .run-actions:empty {
      display: none;
    }

    .steps {
      display: flex;
      gap: var(--space-2);
      list-style: none;
      margin: 0;
      padding: 0;
      font: var(--text-caption-strong);
      color: var(--ink-muted);
    }
    .steps li {
      flex: 1;
      display: flex;
      align-items: center;
      gap: var(--space-2);
      padding-top: var(--space-2);
      border-top: 3px solid var(--line);
    }
    .steps li.done {
      border-top-color: var(--secondary);
      color: var(--ink);
    }
    .steps li.current {
      border-top-color: var(--primary);
      color: var(--ink);
    }
    .step-dot {
      width: 22px;
      height: 22px;
      flex: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border-radius: var(--radius-full);
      background: var(--surface-sunken);
      font-variant-numeric: tabular-nums;
    }
    .done .step-dot {
      background: var(--secondary);
      color: var(--surface-raised);
    }
    .current .step-dot {
      background: var(--primary);
      color: var(--on-primary, #fff);
    }

    .totals {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: var(--space-4);
    }
    .total {
      display: flex;
      flex-direction: column;
      gap: var(--space-1);
    }
    .total-label {
      font: var(--text-caption-strong);
      color: var(--ink-muted);
    }
    .total-value {
      font: var(--text-subheading);
      color: var(--ink);
      font-variant-numeric: tabular-nums;
    }
    .total-hero .total-value {
      font: var(--text-heading);
    }
    .total-meta {
      font: var(--text-small);
      color: var(--ink-muted);
    }

    .alert-list {
      margin: var(--space-1) 0 0;
      padding-left: var(--space-4);
      font: var(--text-small);
    }
    .link-btn,
    .row-btn {
      border: 0;
      padding: 0;
      background: none;
      font: inherit;
      color: inherit;
      cursor: pointer;
      text-align: left;
    }
    .link-btn {
      text-decoration: underline;
    }
    .row-btn {
      display: inline-flex;
      align-items: center;
      gap: var(--space-1);
      color: var(--ink);
    }
    .row-btn:hover strong {
      text-decoration: underline;
    }
    .row-btn:focus-visible,
    .link-btn:focus-visible {
      outline: 2px solid var(--focus);
      outline-offset: 2px;
      border-radius: var(--radius-sm);
    }
    .alert-dot {
      color: var(--warning);
      display: inline-flex;
    }
    .diff {
      color: var(--ink-muted);
    }
    .diff.up {
      color: var(--success);
    }
    .diff.down {
      color: var(--danger);
    }

    .run-grid {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: var(--space-6);
      align-items: start;
    }
    .run-grid:has(.how) {
      grid-template-columns: minmax(0, 1fr) minmax(300px, 360px);
    }
    .how {
      position: sticky;
      top: var(--space-6);
    }
    .how-head {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: var(--space-2);
    }
    .how-title {
      margin: 0;
      font: var(--text-subheading);
      color: var(--ink);
    }
    .how-sub {
      margin: var(--space-1) 0 0;
      font: var(--text-small);
      color: var(--ink-muted);
    }
    .how-alert {
      display: flex;
      gap: var(--space-2);
      margin: var(--space-3) 0 0;
      font: var(--text-small);
      color: var(--ink);
    }
    .how-alert pt-icon {
      color: var(--warning);
    }
    .how-lines {
      margin: var(--space-4) 0 0;
    }
    .how-lines > div {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: var(--space-3);
      padding: var(--space-2) 0;
      border-top: 1px solid var(--line);
    }
    .how-lines dt {
      font: var(--text-body);
      color: var(--ink);
    }
    .how-lines dd {
      margin: 0;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .how-formula {
      display: block;
      font: var(--text-small);
      color: var(--ink-muted);
    }
    .how-net dt,
    .how-net dd {
      font: var(--text-body-strong);
    }
    .how-foot {
      margin: var(--space-3) 0 0;
      font: var(--text-small);
      color: var(--ink-muted);
    }
    .pay-files {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-3) var(--space-5);
      margin-top: var(--space-4);
    }
    .pay-files-text {
      flex: 1 1 18rem;
    }
    .pay-files-title {
      margin: 0;
      font: var(--text-subheading);
      color: var(--ink);
    }
    .pay-files-sub,
    .pay-files-note {
      margin: var(--space-1) 0 0;
      color: var(--ink-muted);
      font: var(--text-small);
    }
    .pay-files-actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2);
    }
    .pay-files-note,
    .pay-files-error {
      flex-basis: 100%;
    }
    .pay-files-note {
      margin: 0;
      padding-top: var(--space-3);
      border-top: 1px solid var(--line);
    }
    .pay-files-error {
      margin: 0;
    }
    .how-links {
      margin-top: var(--space-3);
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-2);
    }
    .how-link {
      display: inline-block;
      font: var(--text-small);
    }

    dialog.pt-dialog::backdrop {
      background: var(--scrim);
    }
    .dialog-field {
      margin-top: var(--space-4);
    }
    .dialog-field textarea {
      width: 100%;
      box-sizing: border-box;
      resize: vertical;
    }
    .warn {
      display: flex;
      gap: var(--space-2);
      color: var(--ink);
    }
    .warn pt-icon {
      color: var(--warning);
    }

    @media (max-width: 1100px) {
      .run-grid:has(.how) {
        grid-template-columns: minmax(0, 1fr);
      }
      .how {
        position: static;
      }
    }
    @media (max-width: 900px) {
      .totals {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }
    @media (max-width: 600px) {
      .run-head {
        flex-direction: column;
        align-items: stretch;
      }
      /* Primary action first on a phone. */
      .run-actions {
        flex-direction: column-reverse;
      }
      .steps {
        flex-wrap: wrap;
      }
      .steps li {
        flex: 1 1 40%;
      }
    }
  `,
})
export class PlanillaPage {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly session = inject(SessionStore);

  /** Route parameter `:id`. */
  readonly id = input.required<string>();
  /** `?creada=1` right after creating the draft. */
  readonly creada = input<string>();

  protected readonly fmtBalboas = fmtBalboas;
  protected readonly fmtDate = fmtDate;
  protected readonly fmtInt = fmtInt;
  protected readonly steps = PAYROLL_STEPS;
  protected readonly statusLabel = STATUS_LABEL;
  protected readonly badge = STATUS_BADGE;
  protected readonly today = todayInPanama();

  protected readonly canPrepare = computed(() =>
    this.session.can('planilla.preparar'),
  );
  protected readonly canApprove = computed(() =>
    this.session.can('planilla.aprobar'),
  );
  protected readonly canReports = computed(() =>
    this.session.can('reportes.ver'),
  );
  /** Payslips and the ACH file come only from an approved run (RN-SAL-01). */
  protected readonly approved = computed(() => {
    const s = this.run()?.status;
    return s === 'aprobada' || s === 'pagada';
  });
  protected readonly downloading = signal<
    'payslips' | 'payslip' | 'ach' | null
  >(null);
  protected readonly downloadError = signal<string | null>(null);
  /** Novedades can still change: a draft or calculated run, and permission to prepare it. */
  protected readonly noveltiesEditable = computed(() => {
    const s = this.run()?.status;
    return (
      this.canPrepare() &&
      this.run()?.kind === 'regular' &&
      (s === 'borrador' || s === 'calculada')
    );
  });

  private readonly url = computed(() => `/api/v1/payroll-runs/${this.id()}`);
  protected readonly detail = httpResource<Envelope<PayrollRunDetail>>(() =>
    this.session.activeCompany() ? this.url() : undefined,
  );
  protected readonly run = computed(() =>
    this.detail.hasValue() ? this.detail.value().data : null,
  );
  protected readonly loadError = computed(() => {
    const err = this.detail.error();
    if (!err) return null;
    return (err as { status?: number }).status === 404
      ? 'No encontramos esa planilla en esta empresa.'
      : 'No pudimos cargar la planilla. Intenta de nuevo.';
  });

  protected readonly title = computed(() => {
    const r = this.run();
    return r ? runName(r) : '';
  });
  protected readonly range = computed(() => {
    const r = this.run();
    return r ? periodRange(r.periodStart, r.periodEnd) : '';
  });
  protected readonly stepIndex = computed(() =>
    PAYROLL_STEPS.findIndex((s) => s.status === this.run()?.status),
  );
  /** Not approved yet: alerts still matter for the decision. */
  protected readonly open = computed(() => {
    const s = this.run()?.status;
    return s !== 'aprobada' && s !== 'pagada';
  });

  private person(id: string | null): string | null {
    return id ? (this.run()?.people[id] ?? null) : null;
  }
  protected readonly returnedBy = computed(() =>
    this.person(this.run()?.returnedBy ?? null),
  );

  /** «calculada por Ana Rodríguez el 20 dic 2026, 8:12 a. m.»: the latest step and who took it. */
  protected readonly lastStep = computed(() => {
    const r = this.run();
    if (!r) return null;
    const step = (verb: string, by: string | null, at: string | null) => {
      if (!at) return null;
      const who = this.person(by);
      return `${verb}${who ? ` por ${who}` : ''} el ${timeFmt.format(new Date(at))}`;
    };
    switch (r.status) {
      case 'pagada':
        return r.paidAt ? `pagada el ${fmtDate(r.paidAt)}` : null;
      case 'aprobada':
        return step('aprobada', r.approvedBy, r.approvedAt);
      case 'en_revision':
        return step('enviada a revisión', r.submittedBy, r.submittedAt);
      case 'calculada':
        return step('calculada', r.calculatedBy, r.calculatedAt);
      default:
        return null;
    }
  });

  protected readonly rows = computed(() =>
    (this.run()?.lines ?? []).map((line) => {
      const diff = line.netDifference === null ? 0 : Number(line.netDifference);
      return {
        line,
        b: lineBreakdown(line),
        diff,
        diffLabel:
          line.netDifference === null
            ? 'Nuevo'
            : diff === 0
              ? '—'
              : `${diff > 0 ? '+' : '−'}${fmtMoney(Math.abs(diff))}`,
      };
    }),
  );
  protected readonly alerted = computed(() =>
    (this.run()?.lines ?? []).filter((l) => l.alerts.length),
  );

  protected readonly selectedId = signal<string | null>(null);
  protected readonly selectedLine = computed(
    () =>
      this.run()?.lines.find((l) => l.employeeId === this.selectedId()) ?? null,
  );

  protected select(employeeId: string) {
    this.selectedId.set(this.selectedId() === employeeId ? null : employeeId);
  }

  protected money(amount: string | number): string {
    return fmtMoney(Number(amount));
  }
  protected readonly adjustmentOf = ADJUSTMENTS;
  protected carrier(periodStart: string): string {
    return periodName(this.run()?.frequency ?? 'quincenal', periodStart);
  }
  /** What the line does to the net pay: «−87.75», or «25.00» for a deduction given back. */
  protected signed(kind: string, amount: string): string {
    const n = Number(amount) * (kind === 'deduction' ? -1 : 1);
    return `${n < 0 || (kind === 'deduction' && n === 0) ? '−' : ''}${fmtMoney(Math.abs(n))}`;
  }
  protected paid(l: PayrollRunLine) {
    return l.result.lines.filter((p) => p.kind !== 'employer');
  }
  protected employer(l: PayrollRunLine) {
    return l.result.lines.filter((p) => p.kind === 'employer');
  }
  protected versions(l: PayrollRunLine): string | null {
    // Values already name their table («CSS 2025-04»); the keys are internal codes.
    const versions = Object.values(l.result.tableVersions ?? {});
    return versions.length ? versions.join(' · ') : null;
  }

  // --- Actions -------------------------------------------------------------

  protected readonly busy = signal<Action | null>(null);
  protected readonly done = signal<string | null>(null);
  protected readonly actionError = signal<string | null>(null);
  protected readonly notice = computed(
    () =>
      this.done() ??
      (this.creada() && this.run()?.status === 'borrador'
        ? 'Creamos el borrador. Calcúlalo para ver el detalle por colaborador.'
        : null),
  );

  protected readonly dialogFor = signal<
    'delete' | 'approve' | 'return' | 'pay' | null
  >(null);
  protected readonly dialogError = signal<string | null>(null);
  protected readonly comment = new FormControl('', { nonNullable: true });
  protected readonly paidAt = new FormControl('', { nonNullable: true });
  private readonly dialog = viewChild<ElementRef<HTMLDialogElement>>('dialog');

  /** Payslips (ZIP or one PDF) and the ACH file (FRD-08). */
  protected async download(
    kind: 'payslips' | 'payslip' | 'ach',
    employeeId?: string,
  ) {
    const base = this.url();
    const [url, fallback] =
      kind === 'ach'
        ? [`${base}/ach`, 'archivo-ach.csv']
        : kind === 'payslips'
          ? [`${base}/payslips`, 'comprobantes.zip']
          : [`${base}/payslips/${employeeId}`, 'comprobante.pdf'];
    this.downloading.set(kind);
    this.downloadError.set(null);
    try {
      await downloadFile(this.http, url, fallback);
    } catch (err) {
      this.downloadError.set(toUserFacing(err).message);
    } finally {
      this.downloading.set(null);
    }
  }

  protected openDialog(kind: 'delete' | 'approve' | 'return' | 'pay') {
    this.dialogError.set(null);
    this.actionError.set(null);
    if (kind === 'return') this.comment.setValue('');
    if (kind === 'pay') {
      const pay = this.run()?.payDate ?? this.today;
      this.paidAt.setValue(pay <= this.today ? pay : this.today);
    }
    this.dialogFor.set(kind);
    this.dialog()?.nativeElement.showModal();
  }

  protected noveltyChanged(message: string) {
    this.actionError.set(null);
    this.done.set(message);
    this.detail.reload();
  }

  protected closeDialog() {
    this.dialog()?.nativeElement.close();
  }

  protected async act(action: Action) {
    const body: Record<string, string> = {};
    if (action === 'return') {
      const comment = this.comment.value.trim();
      if (!comment) {
        this.dialogError.set('Explica qué hay que corregir.');
        document.getElementById('comment')?.focus();
        return;
      }
      body['comment'] = comment;
    }
    if (action === 'pay') {
      const problem = this.paidAt.errors?.['date'];
      if (problem || !this.paidAt.value) {
        this.dialogError.set(problem ?? 'Elige la fecha en que se pagó.');
        return;
      }
      body['paidAt'] = this.paidAt.value;
    }

    this.busy.set(action);
    this.done.set(null);
    this.actionError.set(null);
    this.dialogError.set(null);
    try {
      if (action === 'delete') {
        await firstValueFrom(this.http.delete(this.url()));
        this.closeDialog();
        await this.router.navigate(['/planillas'], {
          queryParams: { borrada: 1 },
        });
        return;
      }
      await firstValueFrom(this.http.post(`${this.url()}/${action}`, body));
      this.closeDialog();
      this.done.set(DONE[action]);
      this.detail.reload();
    } catch (err) {
      const e = toUserFacing(err);
      const field = e.fields['comment'] ?? e.fields['paidAt'];
      if (this.dialogFor() && field) {
        this.dialogError.set(field);
      } else {
        this.closeDialog();
        this.actionError.set(e.message);
      }
    } finally {
      this.busy.set(null);
    }
  }
}

const moneyFmt = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
/** Table amounts without the currency sign: the column header says B/. once. */
function fmtMoney(n: number): string {
  return moneyFmt.format(n);
}
