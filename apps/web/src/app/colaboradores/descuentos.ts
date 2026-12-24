import { HttpClient, httpResource } from '@angular/common/http';
import {
  Component,
  computed,
  ElementRef,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { firstValueFrom, type Observable } from 'rxjs';
import type {
  Envelope,
  RecurringDeduction,
  RecurringDeductionInput,
  RecurringDeductionKind,
  RecurringDeductionStatus,
} from '../core/api.types';
import { fmtBalboas, fmtDate } from '../core/format';
import { toUserFacing } from '../core/session.store';
import { DateField } from '../ui/date-field';
import { FieldError } from '../ui/field-error';
import { Icon } from '../ui/icon';

const KIND_LABEL: Record<RecurringDeductionKind, string> = {
  prestamo: 'Préstamo',
  acreedor: 'Acreedor',
  descuento_recurrente: 'Descuento recurrente',
};
const STATUS_LABEL: Record<RecurringDeductionStatus, string> = {
  activo: 'Activo',
  pagado: 'Pagado',
  cerrado: 'Cerrado',
};
const DECIMAL = /^\d{1,9}(\.\d{1,2})?$/;
const FIELDS = [
  'kind',
  'creditor',
  'description',
  'installment',
  'originalAmount',
  'startDate',
  'reason',
] as const;
type Field = (typeof FIELDS)[number];

/**
 * Loans, creditor payments and recurring deductions of an employee
 * (FR-NOV-02): the cuota is discounted in every regular run until the saldo
 * is used up. The saldo only goes down when a run is approved.
 */
@Component({
  selector: 'pt-descuentos',
  imports: [ReactiveFormsModule, DateField, FieldError, Icon],
  template: `
    <section class="pt-card" aria-labelledby="ded-title">
      <div class="ded-head">
        <h2 id="ded-title" class="ded-title">Préstamos y descuentos</h2>
        @if (canManage() && active()) {
          <button
            type="button"
            class="pt-btn pt-btn-secondary pt-btn-sm"
            (click)="openForm(null)"
          >
            Agregar
          </button>
        }
      </div>
      @if (notice(); as n) {
        <p class="pt-hint" role="status">{{ n }}</p>
      }
      @if (deductions.isLoading()) {
        <p class="pt-hint">Cargando…</p>
      } @else if (deductions.error()) {
        <p class="pt-error" role="alert">
          No pudimos cargar los préstamos y descuentos.
        </p>
      } @else if (!rows().length) {
        <p class="pt-hint">
          Sin préstamos ni descuentos. La cuota se descuenta en cada planilla
          aprobada hasta agotar el saldo.
        </p>
      } @else {
        <ul class="ded-list">
          @for (d of rows(); track d.id) {
            <li class="ded-item">
              <div class="ded-line">
                <span class="ded-name">{{ name(d) }}</span>
                <span class="pt-badge" [class]="badge(d.status)">{{
                  statusNames[d.status]
                }}</span>
              </div>
              <span class="fact-sub">{{ d.description }}</span>
              <dl class="ded-facts">
                <div>
                  <dt>Cuota</dt>
                  <dd class="pt-num">{{ money(d.installment) }}</dd>
                </div>
                <div>
                  <dt>Saldo pendiente</dt>
                  <dd class="pt-num">{{ money(d.balance) }}</dd>
                </div>
                <div>
                  <dt>Monto total</dt>
                  <dd class="pt-num">{{ money(d.originalAmount) }}</dd>
                </div>
                <div>
                  <dt>Desde</dt>
                  <dd class="pt-num">{{ date(d.startDate) }}</dd>
                </div>
              </dl>
              @if (d.closedReason) {
                <span class="fact-sub">Cerrado: {{ d.closedReason }}</span>
              }
              @if (d.movements.length) {
                <details class="ded-moves">
                  <summary>
                    Descontado en {{ d.movements.length }}
                    {{ d.movements.length === 1 ? 'planilla' : 'planillas' }}
                  </summary>
                  <ul>
                    @for (m of d.movements; track m.id) {
                      <li>
                        <span class="pt-num"
                          >{{ date(m.periodStart) }} al
                          {{ date(m.periodEnd) }}</span
                        >
                        <span class="pt-num"
                          >−{{ money(m.amount) }} · saldo
                          {{ money(m.balanceAfter) }}</span
                        >
                      </li>
                    }
                  </ul>
                </details>
              }
              @if (canManage() && d.status === 'activo') {
                <div class="ded-actions">
                  <button
                    type="button"
                    class="pt-btn pt-btn-ghost pt-btn-sm"
                    [attr.aria-label]="'Editar ' + name(d)"
                    (click)="openForm(d)"
                  >
                    Editar
                  </button>
                  <button
                    type="button"
                    class="pt-btn pt-btn-ghost pt-btn-sm"
                    [attr.aria-label]="'Cerrar ' + name(d)"
                    (click)="openClose(d)"
                  >
                    Cerrar
                  </button>
                </div>
              }
            </li>
          }
        </ul>
      }
    </section>

    <dialog
      #dialog
      class="pt-dialog"
      aria-labelledby="ded-dialog-title"
      (close)="mode.set(null)"
    >
      @if (mode() === 'close') {
        <h2 class="pt-dialog-title" id="ded-dialog-title">
          ¿Cerrar este descuento?
        </h2>
        <p class="pt-dialog-body">
          Ya no se descontará en las próximas planillas. El saldo de
          {{ money(target()?.balance ?? '0') }} queda como registro y no se
          puede reabrir.
        </p>
        <form
          class="ded-form"
          [formGroup]="form"
          (ngSubmit)="closeIt()"
          novalidate
        >
          <div class="pt-field">
            <label class="pt-label pt-required" for="ded-reason">Motivo</label>
            <input
              id="ded-reason"
              class="pt-input"
              formControlName="reason"
              maxlength="200"
              autocomplete="off"
              [attr.aria-invalid]="!!err('reason')"
              [attr.aria-describedby]="
                err('reason') ? 'ded-reason-error' : null
              "
            />
            @if (err('reason'); as m) {
              <pt-field-error id="ded-reason-error" [message]="m" />
            }
          </div>
          @if (formError(); as m) {
            <p class="form-error" role="alert">{{ m }}</p>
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
              class="pt-btn pt-btn-danger"
              [disabled]="busy()"
            >
              {{ busy() ? 'Cerrando…' : 'Cerrar descuento' }}
            </button>
          </div>
        </form>
      } @else if (mode() === 'form') {
        <h2 class="pt-dialog-title" id="ded-dialog-title">
          {{ target() ? 'Editar descuento' : 'Agregar préstamo o descuento' }}
        </h2>
        <p class="pt-dialog-body warn">
          <pt-icon name="warning" />
          <span
            >Las planillas calculadas o en revisión que incluyan este descuento
            vuelven a borrador para recalcularlas.</span
          >
        </p>
        <form
          class="ded-form"
          [formGroup]="form"
          (ngSubmit)="save()"
          novalidate
        >
          @if (!target()) {
            <div class="pt-field">
              <label class="pt-label pt-required" for="ded-kind">Tipo</label>
              <span class="pt-select-wrap">
                <select id="ded-kind" class="pt-select" formControlName="kind">
                  @for (k of kinds; track k) {
                    <option [value]="k">{{ kindNames[k] }}</option>
                  }
                </select>
                <pt-icon name="chevronDown" />
              </span>
            </div>
          }
          <div class="pt-field">
            <label
              class="pt-label"
              [class.pt-required]="form.controls.kind.value === 'acreedor'"
              for="ded-creditor"
              >Acreedor</label
            >
            <input
              id="ded-creditor"
              class="pt-input"
              formControlName="creditor"
              maxlength="80"
              autocomplete="off"
              [attr.aria-invalid]="!!err('creditor')"
              [attr.aria-describedby]="
                err('creditor') ? 'ded-creditor-error' : 'ded-creditor-hint'
              "
            />
            @if (err('creditor'); as m) {
              <pt-field-error id="ded-creditor-error" [message]="m" />
            } @else {
              <span class="pt-hint" id="ded-creditor-hint"
                >Banco, cooperativa, sindicato… Aparece en el comprobante.</span
              >
            }
          </div>
          <div class="pt-field">
            <label class="pt-label pt-required" for="ded-description"
              >Descripción</label
            >
            <input
              id="ded-description"
              class="pt-input"
              formControlName="description"
              maxlength="120"
              autocomplete="off"
              [attr.aria-invalid]="!!err('description')"
              [attr.aria-describedby]="
                err('description') ? 'ded-description-error' : null
              "
            />
            @if (err('description'); as m) {
              <pt-field-error id="ded-description-error" [message]="m" />
            }
          </div>
          <div class="pair">
            <div class="pt-field">
              <label class="pt-label pt-required" for="ded-installment"
                >Cuota por planilla</label
              >
              <span class="pt-input-affix">
                <span class="pt-affix" aria-hidden="true">B/.</span>
                <input
                  id="ded-installment"
                  class="pt-input pt-input-num"
                  formControlName="installment"
                  inputmode="decimal"
                  autocomplete="off"
                  aria-label="Cuota en balboas"
                  [attr.aria-invalid]="!!err('installment')"
                  [attr.aria-describedby]="
                    err('installment') ? 'ded-installment-error' : null
                  "
                />
              </span>
              @if (err('installment'); as m) {
                <pt-field-error id="ded-installment-error" [message]="m" />
              }
            </div>
            @if (!target()) {
              <div class="pt-field">
                <label class="pt-label pt-required" for="ded-original"
                  >Monto total</label
                >
                <span class="pt-input-affix">
                  <span class="pt-affix" aria-hidden="true">B/.</span>
                  <input
                    id="ded-original"
                    class="pt-input pt-input-num"
                    formControlName="originalAmount"
                    inputmode="decimal"
                    autocomplete="off"
                    aria-label="Monto total en balboas"
                    [attr.aria-invalid]="!!err('originalAmount')"
                    [attr.aria-describedby]="
                      err('originalAmount') ? 'ded-original-error' : null
                    "
                  />
                </span>
                @if (err('originalAmount'); as m) {
                  <pt-field-error id="ded-original-error" [message]="m" />
                }
              </div>
            }
          </div>
          <div class="pt-field">
            <label class="pt-label pt-required" for="ded-start"
              >Se descuenta desde</label
            >
            <pt-date-field
              inputId="ded-start"
              label="Primer período en que se descuenta"
              formControlName="startDate"
              [min]="hireDate()"
              [error]="err('startDate')"
              [hint]="
                started()
                  ? 'Ya se descontó en una planilla aprobada: la fecha no cambia.'
                  : 'Entra en las planillas cuyo período termina desde esta fecha.'
              "
            />
          </div>
          @if (formError(); as m) {
            <p class="form-error" role="alert">{{ m }}</p>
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
              class="pt-btn pt-btn-primary"
              [disabled]="busy()"
            >
              {{
                busy()
                  ? 'Guardando…'
                  : target()
                    ? 'Guardar cambios'
                    : 'Agregar descuento'
              }}
            </button>
          </div>
        </form>
      }
    </dialog>
  `,
  styles: `
    .ded-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-3);
      margin-bottom: var(--space-4);
    }
    .ded-title {
      margin: 0;
      font: var(--text-subheading);
      color: var(--ink);
    }
    .ded-list {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    .ded-item {
      display: flex;
      flex-direction: column;
      gap: var(--space-2);
      padding: var(--space-4) 0;
      border-top: 1px solid var(--line);
    }
    .ded-item:first-child {
      border-top: 0;
      padding-top: 0;
    }
    .ded-line {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-2);
    }
    .ded-name {
      font: var(--text-body-strong);
      color: var(--ink);
    }
    .fact-sub {
      font: var(--text-small);
      color: var(--ink-muted);
    }
    .ded-facts {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
      gap: var(--space-2) var(--space-4);
      margin: 0;
    }
    .ded-facts dt {
      font: var(--text-caption-strong);
      color: var(--ink-muted);
    }
    .ded-facts dd {
      margin: 0;
      font-variant-numeric: tabular-nums;
    }
    .ded-moves summary {
      cursor: pointer;
      font: var(--text-small);
      color: var(--ink-muted);
    }
    .ded-moves ul {
      list-style: none;
      margin: var(--space-2) 0 0;
      padding: 0;
      font: var(--text-small);
    }
    .ded-moves li {
      display: flex;
      justify-content: space-between;
      gap: var(--space-3);
      padding: var(--space-1) 0;
    }
    .ded-actions {
      display: flex;
      gap: var(--space-2);
    }
    dialog.pt-dialog::backdrop {
      background: var(--scrim);
    }
    .ded-form {
      display: flex;
      flex-direction: column;
      gap: var(--space-4);
      margin-top: var(--space-4);
    }
    .ded-form .pt-input,
    .ded-form .pt-select {
      width: 100%;
      box-sizing: border-box;
      min-width: 0;
    }
    .pair {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      gap: var(--space-4);
    }
    .pair .pt-field {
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
      .pair {
        grid-template-columns: minmax(0, 1fr);
      }
    }
  `,
})
export class Descuentos {
  private readonly http = inject(HttpClient);

  readonly companyId = input.required<string>();
  readonly employeeId = input.required<string>();
  /** The employee's hire date: no deduction starts before it. */
  readonly hireDate = input.required<string>();
  /** Only active employees get new deductions. */
  readonly active = input(true);
  readonly canManage = input(false);

  protected readonly kinds: RecurringDeductionKind[] = [
    'prestamo',
    'acreedor',
    'descuento_recurrente',
  ];
  protected readonly kindNames = KIND_LABEL;
  protected readonly statusNames = STATUS_LABEL;
  protected readonly money = fmtBalboas;
  protected readonly date = fmtDate;

  private readonly url = computed(
    () =>
      `/api/v1/companies/${this.companyId()}/employees/${this.employeeId()}/recurring-deductions`,
  );
  protected readonly deductions = httpResource<Envelope<RecurringDeduction[]>>(
    () => this.url(),
  );
  protected readonly rows = computed(() =>
    this.deductions.hasValue() ? this.deductions.value().data : [],
  );

  protected readonly form = new FormGroup({
    kind: new FormControl<RecurringDeductionKind>('prestamo', {
      nonNullable: true,
    }),
    creditor: new FormControl('', { nonNullable: true }),
    description: new FormControl('', { nonNullable: true }),
    installment: new FormControl('', { nonNullable: true }),
    originalAmount: new FormControl('', { nonNullable: true }),
    startDate: new FormControl('', { nonNullable: true }),
    reason: new FormControl('', { nonNullable: true }),
  });

  protected readonly mode = signal<'form' | 'close' | null>(null);
  protected readonly target = signal<RecurringDeduction | null>(null);
  protected readonly busy = signal(false);
  protected readonly errors = signal<Partial<Record<Field, string>>>({});
  protected readonly formError = signal<string | null>(null);
  protected readonly notice = signal<string | null>(null);
  private readonly dialog = viewChild<ElementRef<HTMLDialogElement>>('dialog');

  /** Already discounted by an approved run: its start date is fixed. */
  protected readonly started = computed(
    () => (this.target()?.movements.length ?? 0) > 0,
  );

  protected err(field: Field): string | null {
    return this.errors()[field] ?? null;
  }

  protected badge(status: RecurringDeductionStatus): string {
    return status === 'activo'
      ? 'pt-badge pt-badge-success'
      : status === 'pagado'
        ? 'pt-badge pt-badge-info'
        : 'pt-badge';
  }

  /** «Préstamo · Caja de Ahorros», as the payslip calls it. */
  protected name(d: RecurringDeduction): string {
    return `${KIND_LABEL[d.kind]} · ${d.creditor ?? d.description}`;
  }

  protected openForm(d: RecurringDeduction | null) {
    this.target.set(d);
    this.errors.set({});
    this.formError.set(null);
    this.form.reset({
      kind: d?.kind ?? 'prestamo',
      creditor: d?.creditor ?? '',
      description: d?.description ?? '',
      installment: d?.installment ?? '',
      originalAmount: d?.originalAmount ?? '',
      startDate: d?.startDate ?? '',
      reason: '',
    });
    if (d && d.movements.length) this.form.controls.startDate.disable();
    else this.form.controls.startDate.enable();
    this.mode.set('form');
    this.dialog()?.nativeElement.showModal();
    setTimeout(() =>
      document.getElementById(d ? 'ded-creditor' : 'ded-kind')?.focus(),
    );
  }

  protected openClose(d: RecurringDeduction) {
    this.target.set(d);
    this.errors.set({});
    this.formError.set(null);
    this.form.controls.reason.reset('');
    this.mode.set('close');
    this.dialog()?.nativeElement.showModal();
    setTimeout(() => document.getElementById('ded-reason')?.focus());
  }

  protected dismiss() {
    this.dialog()?.nativeElement.close();
  }

  protected async save() {
    const v = this.form.getRawValue();
    const target = this.target();
    const body: RecurringDeductionInput = {
      description: v.description.trim(),
      creditor: v.creditor.trim(),
      installment: v.installment.trim().replace(/,/g, ''),
      startDate: v.startDate,
      ...(target
        ? {}
        : {
            kind: v.kind,
            originalAmount: v.originalAmount.trim().replace(/,/g, ''),
          }),
    };
    const problems: Partial<Record<Field, string>> = {};
    if (!target && v.kind === 'acreedor' && !body.creditor)
      problems.creditor = 'Escribe el acreedor.';
    if (!body.description) problems.description = 'Describe el descuento.';
    if (!DECIMAL.test(body.installment) || Number(body.installment) <= 0)
      problems.installment = 'Escribe la cuota, por ejemplo 50.00.';
    if (
      !target &&
      (!DECIMAL.test(body.originalAmount ?? '') ||
        Number(body.originalAmount) <= 0)
    )
      problems.originalAmount = 'Escribe el monto total, por ejemplo 600.00.';
    if (
      !problems.installment &&
      !problems.originalAmount &&
      Number(body.installment) >
        Number(body.originalAmount ?? target?.originalAmount)
    )
      problems.installment = 'La cuota no puede ser mayor que el monto total.';
    const dateProblem = this.form.controls.startDate.errors?.['date'];
    if (!v.startDate) problems.startDate = 'Indica desde cuándo se descuenta.';
    else if (dateProblem) problems.startDate = dateProblem;
    if (Object.keys(problems).length) {
      this.errors.set(problems);
      return;
    }
    await this.send(
      target
        ? this.http.patch<Envelope<Changed>>(`${this.url()}/${target.id}`, body)
        : this.http.post<Envelope<Changed>>(this.url(), body),
      target
        ? 'Guardamos los cambios del descuento.'
        : 'Agregamos el descuento.',
    );
  }

  protected async closeIt() {
    const target = this.target();
    const reason = this.form.controls.reason.value.trim();
    if (!target) return;
    if (!reason) {
      this.errors.set({ reason: 'Explica el motivo.' });
      return;
    }
    await this.send(
      this.http.post<Envelope<Changed>>(`${this.url()}/${target.id}/close`, {
        reason,
      }),
      'Cerramos el descuento.',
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
      this.deductions.reload();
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

interface Changed {
  reopenedRunIds: string[];
}
