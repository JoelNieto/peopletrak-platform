import { HttpClient } from '@angular/common/http';
import {
  Component,
  ElementRef,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { firstValueFrom, type Observable } from 'rxjs';
import type {
  AdjustmentKind,
  Envelope,
  NoveltyChangeResult,
  NoveltyInput,
  NoveltyKind,
  OvertimeKind,
  PayrollNovelty,
  PayrollRunDetail,
} from '../core/api.types';
import { toUserFacing } from '../core/session.store';
import { shortDate } from '../core/dates';
import { ADJUSTMENTS, isAdjustment, periodName } from '../core/payroll';
import { DateField } from '../ui/date-field';
import { FieldError } from '../ui/field-error';
import { Icon } from '../ui/icon';

/** The form asks first for «Ajuste», then for what it corrects. */
type FormKind = Exclude<NoveltyKind, AdjustmentKind> | 'ajuste';
const KIND_LABEL: Record<FormKind, string> = {
  horas_extra: 'Horas extra',
  bonificacion: 'Bonificación',
  bonificacion_exenta: 'Bonificación exenta',
  descuento: 'Descuento',
  ajuste: 'Ajuste de otra planilla',
};
const ADJUSTMENT_KINDS: AdjustmentKind[] = [
  'ajuste_salario_faltante',
  'ajuste_salario_de_mas',
  'ajuste_descuento_de_mas',
  'ajuste_descuento_faltante',
];
const OVERTIME_LABEL: Record<OvertimeKind, string> = {
  diurna: 'diurnas',
  nocturna: 'nocturnas',
  mixta_nocturna: 'mixtas nocturnas',
};
const DECIMAL = /^\d{1,9}(\.\d{1,2})?$/;
const FIELDS = [
  'employeeId',
  'kind',
  'workDate',
  'overtimeKind',
  'hours',
  'adjustsRunId',
  'amount',
  'description',
] as const;
type Field = (typeof FIELDS)[number];

const moneyFmt = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const hoursFmt = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });

/**
 * The novedades of one run (FR-NOV-01): overtime, bonuses and manual
 * deductions per employee. They change while the run is a draft or
 * calculated; a change to a calculated run sends it back to draft (FR-CIC-05).
 * Emits `changed` with the message to show; the page reloads the run.
 */
@Component({
  selector: 'pt-novedades',
  imports: [ReactiveFormsModule, Icon, FieldError, DateField],
  template: `
    @let r = run();
    <section class="pt-card" aria-labelledby="nov-title">
      <div class="pt-card-header nov-head">
        <div>
          <h2 id="nov-title" class="pt-card-title">Novedades</h2>
          <p class="nov-sub">
            @if (editable()) {
              Horas extra, bonificaciones y descuentos del período, y ajustes de
              planillas ya aprobadas. Entran en la planilla al calcularla. Lleva
              las horas extra del
              {{ shortDate(r.noveltyWindow.from) }} al
              {{ shortDate(r.noveltyWindow.to) }} (corte).
            } @else if (r.status === 'en_revision') {
              Para cambiarlas, quien aprueba tiene que devolver la planilla a
              borrador.
            } @else {
              La planilla está
              {{ r.status === 'pagada' ? 'pagada' : 'aprobada' }}: sus novedades
              ya no cambian. Las nuevas van en el período siguiente; una
              corrección, como «Ajuste de otra planilla».
            }
          </p>
        </div>
        @if (editable()) {
          <button
            type="button"
            class="pt-btn pt-btn-secondary"
            (click)="openForm(null)"
          >
            <pt-icon name="plus" />
            Agregar novedad
          </button>
        }
      </div>

      @if (r.novelties.length) {
        <div class="pt-table-wrap">
          <table class="pt-table">
            <caption class="pt-visually-hidden">
              Novedades de la planilla
            </caption>
            <thead>
              <tr>
                <th scope="col">Colaborador</th>
                <th scope="col">Novedad</th>
                <th scope="col" class="pt-col-num">Cantidad</th>
                @if (editable()) {
                  <th scope="col">
                    <span class="pt-visually-hidden">Acciones</span>
                  </th>
                }
              </tr>
            </thead>
            <tbody>
              @for (n of r.novelties; track n.id) {
                <tr>
                  <td>{{ n.firstName }} {{ n.lastName }}</td>
                  <td>
                    {{ kindLabel(n) }}
                    <span class="pt-cell-sub">{{
                      n.workDate
                        ? shortDate(n.workDate) + ' · ' + n.description
                        : n.description
                    }}</span>
                    @if (n.adjusts; as a) {
                      <span class="pt-cell-sub">
                        Corrige la {{ runLabel(a) }}
                      </span>
                    }
                    @if (n.warning; as w) {
                      <span class="pt-cell-sub limit"
                        ><pt-icon name="warning" />{{ w }}</span
                      >
                    }
                  </td>
                  <td class="pt-col-num" [class.minus]="minus(n)">
                    {{ quantity(n) }}
                  </td>
                  @if (editable()) {
                    <td class="row-actions">
                      <button
                        type="button"
                        class="pt-btn pt-btn-ghost pt-btn-sm"
                        [attr.aria-label]="'Editar ' + label(n)"
                        (click)="openForm(n)"
                      >
                        Editar
                      </button>
                      <button
                        type="button"
                        class="pt-btn pt-btn-ghost pt-btn-sm"
                        [attr.aria-label]="'Quitar ' + label(n)"
                        (click)="openRemove(n)"
                      >
                        Quitar
                      </button>
                    </td>
                  }
                </tr>
              }
            </tbody>
          </table>
        </div>
      } @else {
        <p class="nov-empty">No hay novedades en este período.</p>
      }
    </section>

    <dialog
      #dialog
      class="pt-dialog"
      aria-labelledby="nov-dialog-title"
      (close)="mode.set(null)"
    >
      @if (mode() === 'remove') {
        <h2 class="pt-dialog-title" id="nov-dialog-title">
          ¿Quitar la novedad?
        </h2>
        <p class="pt-dialog-body">
          Se quita {{ removing() ? label(removing()!) : '' }}.
          @if (r.status === 'calculada') {
            La planilla vuelve a borrador y hay que calcularla otra vez.
          }
        </p>
        @if (formError(); as m) {
          <p class="pt-dialog-body form-error" role="alert">{{ m }}</p>
        }
        <div class="pt-dialog-footer">
          <button
            type="button"
            class="pt-btn pt-btn-secondary"
            (click)="close()"
          >
            Cancelar
          </button>
          <button
            type="button"
            class="pt-btn pt-btn-danger"
            [disabled]="busy()"
            (click)="remove()"
          >
            {{ busy() ? 'Quitando…' : 'Quitar novedad' }}
          </button>
        </div>
      } @else if (mode()) {
        <h2 class="pt-dialog-title" id="nov-dialog-title">
          {{ editing() ? 'Editar novedad' : 'Agregar novedad' }}
        </h2>
        @if (r.status === 'calculada') {
          <p class="pt-dialog-body warn">
            <pt-icon name="warning" />
            <span
              >La planilla ya está calculada. Al guardar vuelve a borrador y hay
              que calcularla otra vez.</span
            >
          </p>
        }
        <form
          class="nov-form"
          [formGroup]="form"
          (ngSubmit)="save()"
          novalidate
        >
          <div class="pt-field">
            <label class="pt-label pt-required" for="nov-employee"
              >Colaborador</label
            >
            <span class="pt-select-wrap">
              <select
                id="nov-employee"
                class="pt-select"
                formControlName="employeeId"
                [attr.aria-invalid]="!!err('employeeId')"
                [attr.aria-describedby]="
                  err('employeeId') ? 'nov-employee-error' : null
                "
              >
                <option value="" disabled>Elige un colaborador</option>
                @for (e of r.staff; track e.id) {
                  <option [value]="e.id">
                    {{ e.firstName }} {{ e.lastName }} · {{ e.position }}
                  </option>
                }
              </select>
              <pt-icon name="chevronDown" />
            </span>
            @if (err('employeeId'); as m) {
              <pt-field-error id="nov-employee-error" [message]="m" />
            }
          </div>

          <fieldset class="pt-fieldset">
            <legend class="pt-required">Tipo</legend>
            <div class="kinds">
              @for (k of kinds(); track k) {
                <label class="pt-choice"
                  ><input type="radio" [value]="k" formControlName="kind" />
                  {{ kindNames[k] }}</label
                >
              }
            </div>
          </fieldset>

          @if (form.controls.kind.value === 'horas_extra') {
            <div class="pt-field">
              <label class="pt-label pt-required" for="nov-workDate">Día</label>
              <pt-date-field
                inputId="nov-workDate"
                label="Día de las horas extra"
                formControlName="workDate"
                [min]="run().noveltyWindow.from"
                [max]="run().noveltyWindow.to"
                [error]="err('workDate')"
                [hint]="
                  'Del ' +
                  shortDate(run().noveltyWindow.from) +
                  ' al corte, el ' +
                  shortDate(run().noveltyWindow.to) +
                  '. Las posteriores van en la planilla siguiente.'
                "
              />
            </div>
            <div class="pair">
              <div class="pt-field">
                <label class="pt-label pt-required" for="nov-overtime"
                  >Horario</label
                >
                <span class="pt-select-wrap">
                  <select
                    id="nov-overtime"
                    class="pt-select"
                    formControlName="overtimeKind"
                    [attr.aria-invalid]="!!err('overtimeKind')"
                    [attr.aria-describedby]="
                      err('overtimeKind') ? 'nov-overtime-error' : null
                    "
                  >
                    <option value="diurna">Diurnas</option>
                    <option value="nocturna">Nocturnas</option>
                    <option value="mixta_nocturna">Mixtas nocturnas</option>
                  </select>
                  <pt-icon name="chevronDown" />
                </span>
                @if (err('overtimeKind'); as m) {
                  <pt-field-error id="nov-overtime-error" [message]="m" />
                }
              </div>
              <div class="pt-field">
                <label class="pt-label pt-required" for="nov-hours"
                  >Horas</label
                >
                <input
                  id="nov-hours"
                  class="pt-input pt-input-num"
                  formControlName="hours"
                  inputmode="decimal"
                  autocomplete="off"
                  [attr.aria-invalid]="!!err('hours')"
                  [attr.aria-describedby]="
                    err('hours') ? 'nov-hours-error' : 'nov-hours-hint'
                  "
                />
                @if (err('hours'); as m) {
                  <pt-field-error id="nov-hours-error" [message]="m" />
                } @else {
                  <span class="pt-hint" id="nov-hours-hint"
                    >De ese día. El recargo sale de la tabla vigente.</span
                  >
                }
              </div>
            </div>
          } @else {
            @if (form.controls.kind.value === 'ajuste') {
              <div class="pt-field">
                <label class="pt-label pt-required" for="nov-run"
                  >Planilla que corriges</label
                >
                <span class="pt-select-wrap">
                  <select
                    id="nov-run"
                    class="pt-select"
                    formControlName="adjustsRunId"
                    [attr.aria-invalid]="!!err('adjustsRunId')"
                    [attr.aria-describedby]="
                      err('adjustsRunId') ? 'nov-run-error' : null
                    "
                  >
                    <option value="" disabled>Elige una planilla</option>
                    @for (a of r.adjustableRuns; track a.id) {
                      <option [value]="a.id">{{ runLabel(a) }}</option>
                    }
                  </select>
                  <pt-icon name="chevronDown" />
                </span>
                @if (err('adjustsRunId'); as m) {
                  <pt-field-error id="nov-run-error" [message]="m" />
                }
              </div>
              <div class="pt-field">
                <label class="pt-label pt-required" for="nov-adjust"
                  >Qué corriges</label
                >
                <span class="pt-select-wrap">
                  <select
                    id="nov-adjust"
                    class="pt-select"
                    formControlName="adjustKind"
                    aria-describedby="nov-adjust-hint"
                  >
                    @for (k of adjustmentKinds; track k) {
                      <option [value]="k">{{ adjustments[k].label }}</option>
                    }
                  </select>
                  <pt-icon name="chevronDown" />
                </span>
                <span class="pt-hint" id="nov-adjust-hint">{{
                  adjustHint()
                }}</span>
              </div>
            }
            <div class="pt-field">
              <label class="pt-label pt-required" for="nov-amount">Monto</label>
              <span class="pt-input-affix">
                <span class="pt-affix" aria-hidden="true">B/.</span>
                <input
                  id="nov-amount"
                  class="pt-input pt-input-num"
                  formControlName="amount"
                  inputmode="decimal"
                  autocomplete="off"
                  aria-label="Monto en balboas"
                  [attr.aria-invalid]="!!err('amount')"
                  [attr.aria-describedby]="
                    err('amount')
                      ? 'nov-amount-error'
                      : form.controls.kind.value === 'bonificacion_exenta'
                        ? 'nov-exempt-hint'
                        : null
                  "
                />
              </span>
              @if (err('amount'); as m) {
                <pt-field-error id="nov-amount-error" [message]="m" />
              } @else if (form.controls.kind.value === 'bonificacion_exenta') {
                <span class="pt-hint warn" id="nov-exempt-hint"
                  ><pt-icon name="warning" />No paga CSS ni Seguro Educativo, sí
                  ISR. Úsala solo para bonificaciones que tu asesor confirmó que
                  no son salario para la CSS.</span
                >
              }
            </div>
          }

          <div class="pt-field">
            <label class="pt-label pt-required" for="nov-description"
              >Descripción</label
            >
            <input
              id="nov-description"
              class="pt-input"
              formControlName="description"
              maxlength="200"
              autocomplete="off"
              [attr.aria-invalid]="!!err('description')"
              [attr.aria-describedby]="
                err('description')
                  ? 'nov-description-error'
                  : 'nov-description-hint'
              "
            />
            @if (err('description'); as m) {
              <pt-field-error id="nov-description-error" [message]="m" />
            } @else {
              <span class="pt-hint" id="nov-description-hint"
                >Aparece en el comprobante del colaborador.</span
              >
            }
          </div>

          @if (formError(); as m) {
            <p class="form-error" role="alert">{{ m }}</p>
          }
          <div class="pt-dialog-footer">
            <button
              type="button"
              class="pt-btn pt-btn-secondary"
              (click)="close()"
            >
              Cancelar
            </button>
            <button
              type="submit"
              class="pt-btn pt-btn-primary"
              [disabled]="busy()"
            >
              {{
                busy()
                  ? 'Guardando…'
                  : editing()
                    ? 'Guardar cambios'
                    : 'Agregar novedad'
              }}
            </button>
          </div>
        </form>
      }
    </dialog>
  `,
  styles: `
    :host {
      display: block;
    }
    .nov-head {
      align-items: flex-start;
    }
    .nov-sub {
      margin: var(--space-1) 0 0;
      font: var(--text-small);
      color: var(--ink-muted);
      max-width: 60ch;
    }
    .nov-empty {
      margin: 0;
      font: var(--text-body);
      color: var(--ink-muted);
    }
    .minus {
      color: var(--danger);
    }
    .row-actions {
      text-align: right;
      white-space: nowrap;
    }
    dialog.pt-dialog::backdrop {
      background: var(--scrim);
    }
    .nov-form {
      display: flex;
      flex-direction: column;
      gap: var(--space-4);
      margin-top: var(--space-4);
    }
    .nov-form .pt-fieldset legend {
      margin-bottom: var(--space-2);
    }
    .kinds {
      display: flex;
      gap: var(--space-5);
      flex-wrap: wrap;
    }
    .pair {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      gap: var(--space-4);
    }
    /* .pt-field has a 240px minimum: two side by side don't fit in the dialog. */
    .pair .pt-field {
      min-width: 0;
    }
    .nov-form .pt-input,
    .nov-form .pt-select {
      width: 100%;
      box-sizing: border-box;
      min-width: 0;
    }
    .limit {
      display: flex;
      align-items: flex-start;
      gap: var(--space-1);
      color: var(--ink);
    }
    .limit pt-icon {
      color: var(--warning);
      flex: none;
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
      .nov-head {
        flex-direction: column;
        align-items: stretch;
      }
      .pair {
        grid-template-columns: minmax(0, 1fr);
      }
    }
  `,
})
export class Novedades {
  private readonly http = inject(HttpClient);

  readonly run = input.required<PayrollRunDetail>();
  /** RR. HH. can prepare this run, and it is still a draft or calculated. */
  readonly canEdit = input(false);
  /** The message to show after a change; the page reloads the run. */
  readonly changed = output<string>();

  /** There is something to correct only once a payroll is approved. */
  protected readonly kinds = computed<FormKind[]>(() => [
    'horas_extra',
    'bonificacion',
    'bonificacion_exenta',
    'descuento',
    ...(this.run().adjustableRuns.length ? (['ajuste'] as const) : []),
  ]);
  protected readonly adjustmentKinds = ADJUSTMENT_KINDS;
  protected readonly adjustments = ADJUSTMENTS;
  protected readonly kindNames = KIND_LABEL;

  protected readonly shortDate = shortDate;

  protected readonly editable = computed(() => {
    const s = this.run().status;
    return this.canEdit() && (s === 'borrador' || s === 'calculada');
  });

  protected readonly form = new FormGroup({
    employeeId: new FormControl('', { nonNullable: true }),
    kind: new FormControl<FormKind>('horas_extra', { nonNullable: true }),
    adjustsRunId: new FormControl('', { nonNullable: true }),
    adjustKind: new FormControl<AdjustmentKind>('ajuste_salario_faltante', {
      nonNullable: true,
    }),
    workDate: new FormControl('', { nonNullable: true }),
    overtimeKind: new FormControl<OvertimeKind>('diurna', {
      nonNullable: true,
    }),
    hours: new FormControl('', { nonNullable: true }),
    amount: new FormControl('', { nonNullable: true }),
    description: new FormControl('', { nonNullable: true }),
  });

  protected readonly mode = signal<'form' | 'remove' | null>(null);
  protected readonly editing = signal<PayrollNovelty | null>(null);
  protected readonly removing = signal<PayrollNovelty | null>(null);
  protected readonly busy = signal(false);
  protected readonly errors = signal<Partial<Record<Field, string>>>({});
  protected readonly formError = signal<string | null>(null);
  private readonly dialog = viewChild<ElementRef<HTMLDialogElement>>('dialog');

  protected err(field: Field): string | null {
    return this.errors()[field] ?? null;
  }

  protected runLabel(r: { periodStart: string }): string {
    return periodName(this.run().frequency, r.periodStart);
  }

  protected adjustHint(): string {
    const kind = this.form.controls.adjustKind.value;
    const minus = ADJUSTMENTS[kind].minus;
    return kind.startsWith('ajuste_salario')
      ? `Escribe el monto bruto. ${minus ? 'Baja' : 'Suma a'} los ingresos de esta planilla, con su CSS, Seguro Educativo e ISR.`
      : `${minus ? 'Se descuenta del' : 'Se devuelve en el'} neto, sin cambiar la CSS, el Seguro Educativo ni el ISR.`;
  }

  /** It lowers what the employee is paid. */
  protected minus(n: PayrollNovelty): boolean {
    return isAdjustment(n.kind)
      ? ADJUSTMENTS[n.kind].minus
      : n.kind === 'descuento';
  }

  protected kindLabel(n: PayrollNovelty): string {
    if (isAdjustment(n.kind)) return `Ajuste: ${ADJUSTMENTS[n.kind].label}`;
    return n.kind === 'horas_extra' && n.overtimeKind
      ? `Horas extra ${OVERTIME_LABEL[n.overtimeKind]}`
      : KIND_LABEL[n.kind];
  }

  /** «la bonificación de Ana Batista»: for button labels and the remove dialog. */
  protected label(n: PayrollNovelty): string {
    const what =
      n.kind === 'horas_extra'
        ? 'las horas extra'
        : n.kind === 'descuento'
          ? 'el descuento'
          : isAdjustment(n.kind)
            ? 'el ajuste'
            : n.kind === 'bonificacion_exenta'
              ? 'la bonificación exenta'
              : 'la bonificación';
    return `${what} de ${n.firstName} ${n.lastName}`;
  }

  protected quantity(n: PayrollNovelty): string {
    if (n.kind === 'horas_extra')
      return `${hoursFmt.format(Number(n.hours))} h`;
    const amount = `B/. ${moneyFmt.format(Number(n.amount))}`;
    return this.minus(n) ? `−${amount}` : amount;
  }

  protected openForm(n: PayrollNovelty | null) {
    this.editing.set(n);
    this.errors.set({});
    this.formError.set(null);
    this.form.reset({
      employeeId:
        n?.employeeId ??
        (this.run().staff.length === 1 ? this.run().staff[0].id : ''),
      kind: n ? (isAdjustment(n.kind) ? 'ajuste' : n.kind) : 'horas_extra',
      adjustsRunId:
        n?.adjusts?.id ??
        (this.run().adjustableRuns.length === 1
          ? this.run().adjustableRuns[0].id
          : ''),
      adjustKind:
        n && isAdjustment(n.kind) ? n.kind : 'ajuste_salario_faltante',
      workDate: n?.workDate ?? '',
      overtimeKind: n?.overtimeKind ?? 'diurna',
      hours: n?.hours ? String(Number(n.hours)) : '',
      amount: n?.amount ?? '',
      description: n?.description ?? '',
    });
    this.mode.set('form');
    this.dialog()?.nativeElement.showModal();
    // The form renders after showModal, so autofocus would find nothing.
    setTimeout(() => document.getElementById('nov-employee')?.focus());
  }

  protected openRemove(n: PayrollNovelty) {
    this.removing.set(n);
    this.formError.set(null);
    this.mode.set('remove');
    this.dialog()?.nativeElement.showModal();
  }

  protected close() {
    this.dialog()?.nativeElement.close();
  }

  protected async save() {
    const v = this.form.getRawValue();
    const body: NoveltyInput = {
      employeeId: v.employeeId,
      kind: v.kind === 'ajuste' ? v.adjustKind : v.kind,
      description: v.description.trim(),
      ...(v.kind === 'horas_extra'
        ? {
            workDate: v.workDate,
            overtimeKind: v.overtimeKind,
            hours: v.hours.trim(),
          }
        : {
            amount: v.amount.trim().replace(/,/g, ''),
            ...(v.kind === 'ajuste' && { adjustsRunId: v.adjustsRunId }),
          }),
    };
    const problems = validate(body);
    const dateProblem = this.form.controls.workDate.errors?.['date'];
    if (v.kind === 'horas_extra' && dateProblem)
      problems.workDate = dateProblem;
    if (Object.keys(problems).length) {
      this.showErrors(problems);
      return;
    }

    const editing = this.editing();
    const base = `/api/v1/payroll-runs/${this.run().id}/novelties`;
    await this.send(
      editing
        ? this.http.put<Envelope<NoveltyChangeResult>>(
            `${base}/${editing.id}`,
            body,
          )
        : this.http.post<Envelope<NoveltyChangeResult>>(base, body),
      editing
        ? 'Guardamos los cambios de la novedad.'
        : 'Agregamos la novedad.',
    );
  }

  protected async remove() {
    const n = this.removing();
    if (!n) return;
    await this.send(
      this.http.delete<Envelope<NoveltyChangeResult>>(
        `/api/v1/payroll-runs/${this.run().id}/novelties/${n.id}`,
      ),
      'Quitamos la novedad.',
    );
  }

  private async send(
    request: Observable<Envelope<NoveltyChangeResult>>,
    message: string,
  ) {
    this.busy.set(true);
    this.formError.set(null);
    try {
      const res = await firstValueFrom(request);
      this.close();
      this.changed.emit(
        res.data.reopened
          ? `${message} La planilla volvió a borrador: calcúlala otra vez.`
          : message,
      );
    } catch (err) {
      const e = toUserFacing(err);
      const fields = Object.fromEntries(
        Object.entries(e.fields).filter(([k]) =>
          (FIELDS as readonly string[]).includes(k),
        ),
      ) as Partial<Record<Field, string>>;
      if (this.mode() === 'form' && Object.keys(fields).length) {
        this.showErrors(fields);
      } else {
        this.formError.set(e.message);
      }
    } finally {
      this.busy.set(false);
    }
  }

  private showErrors(problems: Partial<Record<Field, string>>) {
    this.errors.set(problems);
    const first = FIELDS.find((f) => problems[f]);
    const id: Record<Field, string> = {
      employeeId: 'nov-employee',
      kind: 'nov-employee',
      workDate: 'nov-workDate',
      overtimeKind: 'nov-overtime',
      hours: 'nov-hours',
      adjustsRunId: 'nov-run',
      amount: 'nov-amount',
      description: 'nov-description',
    };
    // After the error renders, so its aria-describedby is in place.
    if (first) setTimeout(() => document.getElementById(id[first])?.focus());
  }
}

/** The checks the API makes, so the common mistakes don't need a round trip. */
function validate(b: NoveltyInput): Partial<Record<Field, string>> {
  const out: Partial<Record<Field, string>> = {};
  if (!b.employeeId) out.employeeId = 'Elige el colaborador.';
  if (b.kind === 'horas_extra') {
    if (!b.workDate) out.workDate = 'Indica el día de las horas extra.';
    if (!b.hours || !DECIMAL.test(b.hours) || Number(b.hours) <= 0)
      out.hours = 'Escribe las horas, por ejemplo 2.5.';
  } else if (!b.amount || !DECIMAL.test(b.amount) || Number(b.amount) <= 0) {
    out.amount = 'Escribe el monto, por ejemplo 125.00.';
  }
  if (isAdjustment(b.kind) && !b.adjustsRunId)
    out.adjustsRunId = 'Elige la planilla que corriges.';
  if (!b.description) out.description = 'Describe la novedad.';
  return out;
}
