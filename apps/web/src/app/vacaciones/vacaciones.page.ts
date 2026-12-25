import { HttpClient, httpResource } from '@angular/common/http';
import {
  Component,
  computed,
  ElementRef,
  inject,
  input,
  numberAttribute,
  signal,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom, type Observable } from 'rxjs';
import type {
  Absence,
  AbsenceInput,
  AbsenceListMeta,
  AbsenceStaff,
  AbsenceStatus,
  AbsenceType,
  Envelope,
} from '../core/api.types';
import { addDays } from '../core/dates';
import { fmtDate, fmtInt } from '../core/format';
import { SessionStore, toUserFacing } from '../core/session.store';
import { DateField } from '../ui/date-field';
import { Calendario } from './calendario';
import { Saldos } from './saldos';
import { EmptyState } from '../ui/empty-state';
import { FieldError } from '../ui/field-error';
import { Icon } from '../ui/icon';

const PAGE_SIZE = 20;
type Tab = AbsenceStatus | 'todas';
const TABS: { id: Tab; label: string }[] = [
  { id: 'todas', label: 'Todas' },
  { id: 'registrada', label: 'Por aprobar' },
  { id: 'aprobada', label: 'Aprobadas' },
  { id: 'anulada', label: 'Anuladas' },
];
const STATUS: Record<AbsenceStatus, { label: string; badge: string }> = {
  registrada: { label: 'Por aprobar', badge: 'pt-badge pt-badge-warning' },
  aprobada: { label: 'Aprobada', badge: 'pt-badge pt-badge-success' },
  anulada: { label: 'Anulada', badge: 'pt-badge' },
};
const FIELDS = [
  'employeeId',
  'type',
  'startDate',
  'endDate',
  'employerDays',
  'certificate',
  'notes',
  'reason',
] as const;
type Field = (typeof FIELDS)[number];
/** Vacations are registered and approved like an absence (FR-VAC-03). */
const VACATION = 'vacaciones';
const VIEWS = [
  { id: 'solicitudes', label: 'Solicitudes' },
  { id: 'saldos', label: 'Saldos de vacaciones' },
  { id: 'calendario', label: 'Calendario' },
] as const;
type Mode = 'form' | 'approve' | 'end' | 'cancel';

const plural = (n: number) => `${fmtInt(n)} ${n === 1 ? 'día' : 'días'}`;

/**
 * Vacations and absences of the company's employees (FRD-06): register,
 * approve, shorten and annul them (only approved ones reach payroll), and see
 * the vacation balances and calendar.
 */
@Component({
  selector: 'pt-vacaciones',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    Calendario,
    DateField,
    EmptyState,
    FieldError,
    Icon,
    Saldos,
  ],
  template: `
    <header class="page-header">
      <div>
        <h1 class="pt-page-title">Vacaciones y ausencias</h1>
        <p class="pt-page-subtitle">
          @if (meta(); as m) {
            <span class="pt-num">{{ fmtInt(m.counts.registrada) }}</span>
            por aprobar
          }
        </p>
      </div>
      @if (canManage()) {
        <button
          type="button"
          class="pt-btn pt-btn-primary"
          (click)="openForm(null)"
        >
          <pt-icon name="plus" />Registrar
        </button>
      }
    </header>

    @if (notice(); as n) {
      <div class="pt-alert pt-alert-success" role="status">
        <pt-icon name="check" />
        <p class="pt-alert-text">{{ n }}</p>
      </div>
    }

    <nav class="views" aria-label="Vistas">
      @for (v of views; track v.id) {
        <a
          class="view"
          [routerLink]="[]"
          [queryParams]="{ vista: v.id === 'solicitudes' ? null : v.id }"
          [attr.aria-current]="view() === v.id ? 'page' : null"
          >{{ v.label }}</a
        >
      }
    </nav>

    @switch (view()) {
      @case ('saldos') {
        <pt-saldos />
      }
      @case ('calendario') {
        <pt-calendario />
      }
      @default {
        <div class="pt-tabs" role="tablist" aria-label="Estado">
          @for (tab of tabs; track tab.id; let i = $index) {
            <button
              type="button"
              class="pt-tab"
              role="tab"
              [id]="'tab-' + tab.id"
              [attr.aria-selected]="status() === tab.id"
              [attr.tabindex]="status() === tab.id ? 0 : -1"
              aria-controls="ausencias-panel"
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

        <div
          id="ausencias-panel"
          role="tabpanel"
          class="panel"
          [attr.aria-labelledby]="'tab-' + status()"
        >
          @if (absences.error()) {
            <div class="pt-alert pt-alert-danger" role="alert">
              <pt-icon name="warning" />
              <p class="pt-alert-text">
                No pudimos cargar las ausencias. Revisa tu conexión e inténtalo
                de nuevo.
              </p>
              <button
                type="button"
                class="pt-btn pt-btn-secondary pt-btn-sm retry"
                (click)="absences.reload()"
              >
                Reintentar
              </button>
            </div>
          } @else if (!absences.hasValue()) {
            <p class="pt-hint" aria-busy="true">Cargando ausencias…</p>
          } @else if (rows().length === 0) {
            <section class="pt-card">
              @if (status() === 'todas') {
                <pt-empty-state
                  icon="calendar"
                  title="Sin vacaciones ni ausencias"
                  text="Registra vacaciones, incapacidades, licencias, permisos y ausencias. Al aprobarlas, llegan a la planilla."
                />
              } @else {
                <pt-empty-state
                  icon="check"
                  title="Nada en esta pestaña"
                  text="No hay ausencias con este estado."
                />
              }
            </section>
          } @else {
            <div class="pt-table-wrap" [attr.aria-busy]="absences.isLoading()">
              <table class="pt-table">
                <caption class="pt-visually-hidden">
                  Vacaciones y ausencias de
                  {{
                    company()?.legalName
                  }}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Colaborador</th>
                    <th scope="col">Tipo</th>
                    <th scope="col">Fechas</th>
                    <th scope="col">Efecto en planilla</th>
                    <th scope="col">Estado</th>
                    @if (canManage()) {
                      <th scope="col">
                        <span class="pt-visually-hidden">Acciones</span>
                      </th>
                    }
                  </tr>
                </thead>
                <tbody>
                  @for (a of rows(); track a.id) {
                    <tr>
                      <td>
                        <a
                          class="employee-link"
                          [routerLink]="['/colaboradores', a.employeeId]"
                          ><strong
                            >{{ a.firstName }} {{ a.lastName }}</strong
                          ></a
                        >
                        <span class="pt-cell-sub">{{ a.position }}</span>
                      </td>
                      <td>
                        {{ a.typeLabel }}
                        @if (a.certificate) {
                          <span class="pt-cell-sub"
                            >Certificado
                            <span class="pt-code">{{
                              a.certificate
                            }}</span></span
                          >
                        }
                        @if (a.notes) {
                          <span class="pt-cell-sub">{{ a.notes }}</span>
                        }
                      </td>
                      <td>
                        <span class="pt-num">{{ dates(a) }}</span>
                        <span class="pt-cell-sub">{{ plural(a.days) }}</span>
                        @if (a.warning) {
                          <span class="pt-cell-sub warning"
                            ><pt-icon name="warning" [size]="16" />{{
                              a.warning
                            }}</span
                          >
                        }
                      </td>
                      <td>
                        {{ effect(a) }}
                        @for (d of a.returns; track d.payrollRunId) {
                          <span class="pt-cell-sub"
                            >{{ plural(d.days) }} sin tomar: se
                            {{ d.days === 1 ? 'descontó' : 'descontaron' }} en
                            la planilla del {{ fmtDate(d.periodStart) }} al
                            {{ fmtDate(d.periodEnd) }}</span
                          >
                        }
                        @if (a.daysToReturn) {
                          <span class="pt-cell-sub warning"
                            ><pt-icon name="warning" [size]="16" />{{
                              plural(a.daysToReturn)
                            }}
                            sin tomar: se
                            {{
                              a.daysToReturn === 1 ? 'descuenta' : 'descuentan'
                            }}
                            en la planilla siguiente</span
                          >
                        }
                        @for (d of a.discounts; track d.payrollRunId) {
                          <span class="pt-cell-sub"
                            >{{ plural(d.days) }} en la planilla del
                            {{ fmtDate(d.periodStart) }} al
                            {{ fmtDate(d.periodEnd) }}</span
                          >
                        }
                      </td>
                      <td>
                        <span [class]="statusOf[a.status].badge">{{
                          statusOf[a.status].label
                        }}</span>
                        @if (a.cancelledReason) {
                          <span class="pt-cell-sub">{{
                            a.cancelledReason
                          }}</span>
                        }
                      </td>
                      @if (canManage()) {
                        <td>
                          <div class="row-actions">
                            @if (a.status === 'registrada') {
                              <button
                                type="button"
                                class="pt-btn pt-btn-secondary pt-btn-sm"
                                [attr.aria-label]="'Aprobar ' + name(a)"
                                (click)="openAction('approve', a)"
                              >
                                Aprobar
                              </button>
                              <button
                                type="button"
                                class="pt-btn pt-btn-ghost pt-btn-sm"
                                [attr.aria-label]="'Editar ' + name(a)"
                                (click)="openForm(a)"
                              >
                                Editar
                              </button>
                            }
                            @if (a.status === 'aprobada' && a.days > 1) {
                              <button
                                type="button"
                                class="pt-btn pt-btn-ghost pt-btn-sm"
                                [attr.aria-label]="'Terminar antes ' + name(a)"
                                (click)="openAction('end', a)"
                              >
                                Terminar antes
                              </button>
                            }
                            @if (
                              a.status !== 'anulada' &&
                              (!a.discounts.length || a.payment)
                            ) {
                              <button
                                type="button"
                                class="pt-btn pt-btn-ghost pt-btn-sm"
                                [attr.aria-label]="'Anular ' + name(a)"
                                (click)="openAction('cancel', a)"
                              >
                                Anular
                              </button>
                            }
                          </div>
                        </td>
                      }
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
                      [disabled]="pagina() <= 1"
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
                      [disabled]="pagina() >= lastPage()"
                      (click)="goTo(pagina() + 1)"
                    >
                      <pt-icon name="chevronRight" />
                    </button>
                  </li>
                </ul>
              </nav>
            }
          }
        </div>
      }
    }

    <dialog
      #dialog
      class="pt-dialog"
      aria-labelledby="aus-dialog-title"
      (close)="mode.set(null)"
    >
      @if (mode(); as m) {
        <h2 class="pt-dialog-title" id="aus-dialog-title">{{ title() }}</h2>
        @if (target(); as t) {
          <p class="pt-dialog-body">
            {{ t.typeLabel }} de {{ t.firstName }} {{ t.lastName }},
            {{ dates(t) }}.
            @switch (m) {
              @case ('approve') {
                {{ approval(t) }}
              }
              @case ('end') {
                @if (t.payment) {
                  {{ notTaken }}
                }
              }
              @case ('cancel') {
                @if (t.payment) {
                  {{ notTaken }}
                }
                No se puede deshacer; si hace falta, regístrala otra vez.
              }
            }
          </p>
        }
        @if (m !== 'form' && (target()?.unpaidDays ?? 0) > 0 && affects()) {
          <p class="pt-dialog-body warn">
            <pt-icon name="warning" />
            <span
              >Las planillas calculadas o en revisión que cambian vuelven a
              borrador para recalcularlas.</span
            >
          </p>
        }
        <form
          class="aus-form"
          [formGroup]="form"
          (ngSubmit)="submit()"
          novalidate
        >
          @if (m === 'form') {
            @if (!target()) {
              <div class="pt-field">
                <label class="pt-label pt-required" for="aus-employee"
                  >Colaborador</label
                >
                <span class="pt-select-wrap">
                  <select
                    id="aus-employee"
                    class="pt-select"
                    formControlName="employeeId"
                    [attr.aria-invalid]="!!err('employeeId')"
                    [attr.aria-describedby]="
                      err('employeeId') ? 'aus-employee-error' : null
                    "
                  >
                    <option value="">Elige un colaborador</option>
                    @for (s of people(); track s.id) {
                      <option [value]="s.id">
                        {{ s.lastName }}, {{ s.firstName }} · {{ s.position }}
                      </option>
                    }
                  </select>
                  <pt-icon name="chevronDown" />
                </span>
                @if (err('employeeId'); as e) {
                  <pt-field-error id="aus-employee-error" [message]="e" />
                }
              </div>
            }
            <div class="pt-field">
              <label class="pt-label pt-required" for="aus-type">Tipo</label>
              <span class="pt-select-wrap">
                <select
                  id="aus-type"
                  class="pt-select"
                  formControlName="type"
                  [attr.aria-invalid]="!!err('type')"
                  [attr.aria-describedby]="
                    err('type') ? 'aus-type-error' : null
                  "
                  (change)="typeChanged()"
                >
                  <option value="">Elige el tipo</option>
                  @for (t of typeList(); track t.code) {
                    <option [value]="t.code">{{ t.label }}</option>
                  }
                </select>
                <pt-icon name="chevronDown" />
              </span>
              @if (err('type'); as e) {
                <pt-field-error id="aus-type-error" [message]="e" />
              }
            </div>
            <div class="pair">
              <div class="pt-field">
                <label class="pt-label pt-required" for="aus-start"
                  >Primer día</label
                >
                <pt-date-field
                  inputId="aus-start"
                  label="Primer día de la ausencia"
                  formControlName="startDate"
                  [min]="hireDate()"
                  [error]="err('startDate')"
                />
              </div>
              <div class="pt-field">
                <label class="pt-label pt-required" for="aus-end"
                  >Último día</label
                >
                <pt-date-field
                  inputId="aus-end"
                  label="Último día de la ausencia"
                  formControlName="endDate"
                  [error]="err('endDate')"
                />
              </div>
            </div>
            @if (selectedType()?.requiresCertificate) {
              <div class="pt-field">
                <label class="pt-label pt-required" for="aus-certificate"
                  >Número del certificado</label
                >
                <input
                  id="aus-certificate"
                  class="pt-input"
                  formControlName="certificate"
                  maxlength="40"
                  autocomplete="off"
                  [attr.aria-invalid]="!!err('certificate')"
                  [attr.aria-describedby]="
                    err('certificate') ? 'aus-certificate-error' : null
                  "
                />
                @if (err('certificate'); as e) {
                  <pt-field-error id="aus-certificate-error" [message]="e" />
                }
              </div>
            }
            @if (selectedType()?.employerDaysByCertificate) {
              <div class="pt-field">
                <label class="pt-label pt-required" for="aus-employer-days"
                  >Días a cargo de la empresa</label
                >
                <input
                  id="aus-employer-days"
                  class="pt-input pt-input-num"
                  formControlName="employerDays"
                  inputmode="numeric"
                  autocomplete="off"
                  [attr.aria-invalid]="!!err('employerDays')"
                  [attr.aria-describedby]="
                    err('employerDays')
                      ? 'aus-employer-days-error'
                      : 'aus-employer-days-hint'
                  "
                />
                @if (err('employerDays'); as e) {
                  <pt-field-error id="aus-employer-days-error" [message]="e" />
                } @else {
                  <span class="pt-hint" id="aus-employer-days-hint"
                    >Los primeros días, según el certificado. Los demás no se
                    pagan en planilla. En una prórroga suele ser 0.</span
                  >
                }
              </div>
            }
            <div class="pt-field">
              <label class="pt-label" for="aus-notes">Notas</label>
              <input
                id="aus-notes"
                class="pt-input"
                formControlName="notes"
                maxlength="200"
                autocomplete="off"
                aria-describedby="aus-notes-hint"
              />
              <span class="pt-hint" id="aus-notes-hint"
                >Por ejemplo, el motivo del permiso. No escribas
                diagnósticos.</span
              >
            </div>
            @if (summary(); as s) {
              <p class="pt-hint" role="status" id="aus-summary">{{ s }}</p>
            }
          }
          @if (m === 'end') {
            <div class="pt-field">
              <label class="pt-label pt-required" for="aus-new-end"
                >Nuevo último día</label
              >
              <pt-date-field
                inputId="aus-new-end"
                label="Nuevo último día de la ausencia"
                formControlName="endDate"
                [min]="firstEnd()"
                [max]="lastEnd()"
                [error]="err('endDate')"
              />
            </div>
          }
          @if (m === 'cancel') {
            <div class="pt-field">
              <label class="pt-label pt-required" for="aus-reason"
                >Motivo</label
              >
              <input
                id="aus-reason"
                class="pt-input"
                formControlName="reason"
                maxlength="200"
                autocomplete="off"
                [attr.aria-invalid]="!!err('reason')"
                [attr.aria-describedby]="
                  err('reason') ? 'aus-reason-error' : null
                "
              />
              @if (err('reason'); as e) {
                <pt-field-error id="aus-reason-error" [message]="e" />
              }
            </div>
          }
          @if (formError(); as e) {
            <p class="form-error" role="alert">{{ e }}</p>
          }
          <div class="pt-dialog-footer">
            <button
              type="button"
              class="pt-btn pt-btn-secondary"
              (click)="dismiss()"
            >
              Cancelar
            </button>
            <button
              type="submit"
              class="pt-btn"
              [class.pt-btn-primary]="m !== 'cancel'"
              [class.pt-btn-danger]="m === 'cancel'"
              [disabled]="busy()"
            >
              {{ busy() ? 'Guardando…' : action() }}
            </button>
          </div>
        </form>
      }
    </dialog>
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
    .views {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2);
    }
    .view {
      padding: var(--space-2) var(--space-3);
      border: 1px solid var(--line);
      border-radius: var(--radius-full);
      font: var(--text-small);
      color: var(--ink);
      text-decoration: none;
    }
    .view:hover {
      background: var(--surface-sunken);
    }
    .view[aria-current='page'] {
      background: var(--ink);
      border-color: var(--ink);
      color: var(--surface);
    }
    .panel {
      display: flex;
      flex-direction: column;
      gap: var(--space-4);
    }
    .retry {
      margin-left: auto;
    }
    .employee-link {
      color: var(--ink);
      text-decoration: none;
    }
    .employee-link:hover {
      text-decoration: underline;
    }
    .warning {
      display: flex;
      align-items: center;
      gap: var(--space-1);
      color: var(--warning);
    }
    .row-actions {
      display: flex;
      justify-content: flex-end;
      gap: var(--space-1);
      flex-wrap: wrap;
    }
    dialog.pt-dialog::backdrop {
      background: var(--scrim);
    }
    .aus-form {
      display: flex;
      flex-direction: column;
      gap: var(--space-4);
      margin-top: var(--space-4);
    }
    .aus-form .pt-input,
    .aus-form .pt-select {
      width: 100%;
      box-sizing: border-box;
      min-width: 0;
    }
    .pair {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      gap: var(--space-4);
    }
    .pair .pt-field,
    .pair pt-date-field {
      min-width: 0;
    }
    .warn {
      display: flex;
      gap: var(--space-2);
      color: var(--ink);
    }
    .warn pt-icon {
      color: var(--warning);
      flex: none;
    }
    .form-error {
      margin: 0;
      font: var(--text-small);
      color: var(--danger);
    }
    @media (max-width: 600px) {
      .page-header {
        flex-direction: column;
        align-items: stretch;
      }
      .pair {
        grid-template-columns: minmax(0, 1fr);
      }
    }
  `,
})
export class VacacionesPage {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly session = inject(SessionStore);

  /** `?estado=registrada&pagina=2`. */
  readonly estado = input<string>();
  readonly pagina = input(1, {
    transform: (v: unknown) => Math.max(1, numberAttribute(v, 1)),
  });

  /** `?vista=saldos`. */
  readonly vista = input<string>();
  protected readonly views = VIEWS;
  protected readonly view = computed(
    () => VIEWS.find((v) => v.id === this.vista())?.id ?? 'solicitudes',
  );
  private readonly balances = viewChild(Saldos);
  private readonly calendar = viewChild(Calendario);

  protected readonly tabs = TABS;
  protected readonly statusOf = STATUS;
  protected readonly fmtDate = fmtDate;
  protected readonly fmtInt = fmtInt;
  protected readonly plural = plural;
  protected readonly company = this.session.activeCompany;
  /** Not in an archived company: it is read-only (FR-EMP-13). */
  protected readonly canManage = computed(
    () =>
      this.session.can('colaboradores.gestionar') &&
      !this.company()?.archivedAt,
  );
  protected readonly status = computed<Tab>(
    () => TABS.find((t) => t.id === this.estado())?.id ?? 'todas',
  );

  private readonly url = computed(() => {
    const company = this.company();
    return company ? `/api/v1/companies/${company.id}/absences` : undefined;
  });
  protected readonly absences = httpResource<
    Envelope<Absence[], AbsenceListMeta>
  >(() => {
    const url = this.url();
    return url
      ? {
          url,
          params: {
            status: this.status(),
            page: this.pagina(),
            pageSize: PAGE_SIZE,
          },
        }
      : undefined;
  });
  protected readonly rows = computed(() =>
    this.absences.hasValue() ? this.absences.value().data : [],
  );
  protected readonly meta = computed(() =>
    this.absences.hasValue() ? this.absences.value().meta : undefined,
  );
  protected readonly lastPage = computed(() =>
    Math.max(1, Math.ceil((this.meta()?.total ?? 0) / PAGE_SIZE)),
  );

  protected readonly mode = signal<Mode | null>(null);
  protected readonly target = signal<Absence | null>(null);
  protected readonly busy = signal(false);
  protected readonly errors = signal<Partial<Record<Field, string>>>({});
  protected readonly formError = signal<string | null>(null);
  protected readonly notice = signal<string | null>(null);
  private readonly dialog = viewChild<ElementRef<HTMLDialogElement>>('dialog');

  /** Asked for only when the form opens. */
  private readonly types = httpResource<Envelope<AbsenceType[]>>(() =>
    this.mode() === 'form' ? `${this.url()}/types` : undefined,
  );
  protected readonly typeList = computed(() =>
    this.types.hasValue() ? this.types.value().data : [],
  );
  private readonly staff = httpResource<Envelope<AbsenceStaff[]>>(() =>
    this.mode() === 'form' && !this.target()
      ? `${this.url()}/staff`
      : undefined,
  );
  protected readonly people = computed(() =>
    this.staff.hasValue() ? this.staff.value().data : [],
  );

  protected readonly form = new FormGroup({
    employeeId: new FormControl('', { nonNullable: true }),
    type: new FormControl('', { nonNullable: true }),
    startDate: new FormControl('', { nonNullable: true }),
    endDate: new FormControl('', { nonNullable: true }),
    employerDays: new FormControl('', { nonNullable: true }),
    certificate: new FormControl('', { nonNullable: true }),
    notes: new FormControl('', { nonNullable: true }),
    reason: new FormControl('', { nonNullable: true }),
  });
  private readonly values = toSignal(this.form.valueChanges, {
    initialValue: this.form.value,
  });
  protected readonly selectedType = computed(() =>
    this.typeList().find((t) => t.code === this.values().type),
  );
  protected readonly hireDate = computed(
    () =>
      this.people().find((p) => p.id === this.values().employeeId)?.hireDate ??
      null,
  );

  /** «5 días. 2 se descuentan…», while the dates are filled in. */
  protected readonly summary = computed(() => {
    const v = this.values();
    const type = this.selectedType();
    if (!type || !v.startDate || !v.endDate || v.endDate < v.startDate)
      return null;
    const days =
      Math.round((Date.parse(v.endDate) - Date.parse(v.startDate)) / 864e5) + 1;
    if (type.code === VACATION)
      return `${plural(days)} calendario. ${VACATION_TEXT}`;
    const paid = type.employerDaysByCertificate
      ? Number(v.employerDays)
      : type.employerDays;
    if (paid !== null && !Number.isInteger(paid)) return null;
    const unpaid = paid === null ? 0 : Math.max(0, days - paid);
    return `${plural(days)} calendario. ${discountText(unpaid)}`;
  });

  private readonly vacation = computed(() => this.target()?.type === VACATION);
  protected readonly title = computed(() => {
    switch (this.mode()) {
      case 'approve':
        return this.vacation()
          ? '¿Aprobar estas vacaciones?'
          : '¿Aprobar esta ausencia?';
      case 'end':
        return 'Terminar antes';
      case 'cancel':
        return this.vacation()
          ? '¿Anular estas vacaciones?'
          : '¿Anular esta ausencia?';
      default:
        if (!this.target()) return 'Registrar vacaciones o ausencia';
        return this.vacation() ? 'Editar vacaciones' : 'Editar ausencia';
    }
  });
  protected readonly action = computed(() => {
    switch (this.mode()) {
      case 'approve':
        return 'Aprobar';
      case 'end':
        return 'Guardar fecha';
      case 'cancel':
        return this.vacation() ? 'Anular vacaciones' : 'Anular ausencia';
      default:
        return this.target() ? 'Guardar cambios' : 'Registrar';
    }
  });
  /** Approving, or changing an approved one, alters calculated payrolls. */
  protected readonly affects = computed(
    () => this.mode() === 'approve' || this.target()?.status === 'aprobada',
  );
  /** Not before the last day an approved run discounted, unless it was paid too. */
  protected readonly firstEnd = computed(() => {
    const t = this.target();
    if (!t) return null;
    if (t.payment) return t.startDate;
    return (
      [t.startDate, ...t.discounts.map((d) => d.lastDay)].sort().at(-1) ?? null
    );
  });
  protected readonly lastEnd = computed(() => {
    const t = this.target();
    return t ? addDays(t.endDate, -1) : null;
  });

  protected err(field: Field): string | null {
    return this.errors()[field] ?? null;
  }

  protected name(a: Absence): string {
    return `${a.typeLabel} de ${a.firstName} ${a.lastName}`;
  }

  protected dates(a: Absence): string {
    return a.startDate === a.endDate
      ? fmtDate(a.startDate)
      : `${fmtDate(a.startDate)} al ${fmtDate(a.endDate)}`;
  }

  protected effect(a: Absence): string {
    if (a.type === VACATION) {
      if (a.payment)
        return `Pagadas en la planilla del ${fmtDate(a.payment.periodStart)} al ${fmtDate(a.payment.periodEnd)}`;
      return a.status === 'anulada'
        ? 'Sin efecto'
        : 'Se pagan en la planilla anterior a su inicio';
    }
    return a.unpaidDays ? `Descuenta ${plural(a.unpaidDays)}` : 'Sin descuento';
  }

  protected readonly notTaken =
    'Ya se pagaron: lo de los días que no tome se le descuenta en la planilla siguiente, y los días vuelven a su saldo.';

  protected approval(a: Absence): string {
    return a.type === VACATION ? VACATION_TEXT : discountText(a.unpaidDays);
  }

  protected setTab(tab: Tab) {
    this.navigate({ estado: tab === 'todas' ? null : tab, pagina: null });
  }

  protected onTabKey(event: KeyboardEvent, index: number) {
    const step =
      event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = TABS[(index + step + TABS.length) % TABS.length];
    this.setTab(next.id);
    document.getElementById(`tab-${next.id}`)?.focus();
  }

  protected goTo(page: number) {
    this.navigate({ pagina: page > 1 ? page : null });
  }

  private navigate(queryParams: Record<string, string | number | null>) {
    void this.router.navigate([], {
      queryParams,
      queryParamsHandling: 'merge',
    });
  }

  protected openForm(a: Absence | null) {
    this.open('form', a);
    this.form.reset({
      type: a?.type ?? '',
      startDate: a?.startDate ?? '',
      endDate: a?.endDate ?? '',
      employerDays: String(a?.employerDays ?? ''),
      certificate: a?.certificate ?? '',
      notes: a?.notes ?? '',
    });
    this.focus(a ? 'aus-type' : 'aus-employee');
  }

  protected openAction(mode: Exclude<Mode, 'form'>, a: Absence) {
    this.open(mode, a);
    this.form.reset();
    if (mode === 'end') this.focus('aus-new-end');
    if (mode === 'cancel') this.focus('aus-reason');
  }

  private open(mode: Mode, a: Absence | null) {
    this.target.set(a);
    this.errors.set({});
    this.formError.set(null);
    this.mode.set(mode);
    this.dialog()?.nativeElement.showModal();
  }

  private focus(id: string) {
    setTimeout(() => document.getElementById(id)?.focus());
  }

  protected dismiss() {
    this.dialog()?.nativeElement.close();
  }

  /** Fills in the employer days the law sets for the type. */
  protected typeChanged() {
    this.form.controls.employerDays.setValue(
      String(this.selectedType()?.employerDays ?? ''),
    );
  }

  protected async submit() {
    const url = this.url();
    const target = this.target();
    switch (this.mode()) {
      case 'form':
        return this.save();
      case 'approve':
        return this.send(
          this.http.post<Envelope<Changed>>(`${url}/${target?.id}/approve`, {}),
          this.vacation()
            ? 'Aprobamos las vacaciones.'
            : 'Aprobamos la ausencia.',
        );
      case 'end': {
        const problem = this.dateProblem('endDate', 'Indica el último día.');
        if (problem) return this.errors.set({ endDate: problem });
        return this.send(
          this.http.post<Envelope<Changed>>(`${url}/${target?.id}/end`, {
            endDate: this.form.controls.endDate.value,
          }),
          'Cambiamos el último día.',
        );
      }
      case 'cancel': {
        const reason = this.form.controls.reason.value.trim();
        if (!reason) return this.errors.set({ reason: 'Explica el motivo.' });
        return this.send(
          this.http.post<Envelope<Changed>>(`${url}/${target?.id}/cancel`, {
            reason,
          }),
          this.vacation()
            ? 'Anulamos las vacaciones.'
            : 'Anulamos la ausencia.',
        );
      }
    }
  }

  private dateProblem(field: 'startDate' | 'endDate', empty: string) {
    const control = this.form.controls[field];
    return (
      (control.errors?.['date'] as string | undefined) ??
      (control.value ? null : empty)
    );
  }

  private async save() {
    const v = this.form.getRawValue();
    const target = this.target();
    const type = this.selectedType();
    const problems: Partial<Record<Field, string>> = {};
    if (!target && !v.employeeId) problems.employeeId = 'Elige un colaborador.';
    if (!type) problems.type = 'Elige el tipo.';
    const start = this.dateProblem('startDate', 'Indica el primer día.');
    const end = this.dateProblem('endDate', 'Indica el último día.');
    if (start) problems.startDate = start;
    if (end) problems.endDate = end;
    else if (!start && v.endDate < v.startDate)
      problems.endDate = 'El último día no puede ser anterior al primero.';
    if (type?.requiresCertificate && !v.certificate.trim())
      problems.certificate = 'Escribe el número del certificado.';
    if (
      type?.employerDaysByCertificate &&
      !/^\d{1,3}$/.test(v.employerDays.trim())
    )
      problems.employerDays = 'Escribe los días, por ejemplo 3.';
    this.errors.set(problems);
    if (Object.keys(problems).length || !type) return;
    const body: AbsenceInput = {
      ...(target ? {} : { employeeId: v.employeeId }),
      type: type.code,
      startDate: v.startDate,
      endDate: v.endDate,
      ...(type.employerDaysByCertificate && {
        employerDays: Number(v.employerDays),
      }),
      ...(type.requiresCertificate && { certificate: v.certificate.trim() }),
      notes: v.notes.trim(),
    };
    await this.send(
      target
        ? this.http.patch<Envelope<Changed>>(`${this.url()}/${target.id}`, body)
        : this.http.post<Envelope<Changed>>(`${this.url()}`, body),
      target
        ? 'Guardamos los cambios.'
        : type.code === VACATION
          ? 'Registramos las vacaciones. Apruébalas para que lleguen a la planilla.'
          : 'Registramos la ausencia. Apruébala para que llegue a la planilla.',
    );
  }

  private async send(request: Observable<Envelope<Changed>>, message: string) {
    this.busy.set(true);
    this.formError.set(null);
    try {
      const res = await firstValueFrom(request);
      this.dismiss();
      const reopened = res.data.reopenedRunIds.length;
      this.notice.set(
        reopened === 0
          ? message
          : reopened === 1
            ? `${message} Una planilla volvió a borrador para recalcularla.`
            : `${message} ${reopened} planillas volvieron a borrador para recalcularlas.`,
      );
      this.absences.reload();
      this.balances()?.reload();
      this.calendar()?.reload();
    } catch (err) {
      const e = toUserFacing(err);
      const fields = Object.fromEntries(
        Object.entries(e.fields).filter(([k]) =>
          (FIELDS as readonly string[]).includes(k),
        ),
      ) as Partial<Record<Field, string>>;
      if (Object.keys(fields).length) this.errors.set(fields);
      else this.formError.set(e.message);
    } finally {
      this.busy.set(false);
    }
  }
}

const VACATION_TEXT =
  'Se pagan completas en la planilla anterior al primer día, y sus días se descuentan del salario.';

function discountText(unpaid: number): string {
  if (unpaid === 0) return 'No descuenta salario.';
  return unpaid === 1
    ? 'Se descuenta 1 día en la planilla, a salario mensual ÷ 30.'
    : `Se descuentan ${plural(unpaid)} en la planilla, cada uno a salario mensual ÷ 30.`;
}

interface Changed {
  reopenedRunIds: string[];
}
