import { HttpClient, httpResource } from '@angular/common/http';
import {
  Component,
  computed,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import type {
  Envelope,
  VacationBalance,
  VacationBalancesMeta,
} from '../core/api.types';
import { todayInPanama } from '../core/dates';
import { fmtDate, fmtDays, fmtInt } from '../core/format';
import { SessionStore, toUserFacing } from '../core/session.store';
import { DateField } from '../ui/date-field';
import { EmptyState } from '../ui/empty-state';
import { FieldError } from '../ui/field-error';
import { Icon } from '../ui/icon';

type Field = 'date' | 'days';

/**
 * Vacation days of each employee today (FR-VAC-02), who is close to the most
 * that may pile up (FR-VAC-05), and the opening balance (FR-VAC-08).
 */
@Component({
  selector: 'pt-saldos',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    DateField,
    EmptyState,
    FieldError,
    Icon,
  ],
  template: `
    @if (balances.error()) {
      <div class="pt-alert pt-alert-danger" role="alert">
        <pt-icon name="warning" />
        <p class="pt-alert-text">
          No pudimos cargar los saldos. Revisa tu conexión e inténtalo de nuevo.
        </p>
        <button
          type="button"
          class="pt-btn pt-btn-secondary pt-btn-sm retry"
          (click)="reload()"
        >
          Reintentar
        </button>
      </div>
    } @else if (!balances.hasValue()) {
      <p class="pt-hint" aria-busy="true">Cargando saldos…</p>
    } @else if (rows().length === 0) {
      <section class="pt-card">
        <pt-empty-state
          icon="users"
          title="Sin colaboradores activos"
          text="Los saldos de vacaciones aparecen al agregar colaboradores."
        />
      </section>
    } @else {
      @if (notice(); as n) {
        <div class="pt-alert pt-alert-success" role="status">
          <pt-icon name="check" />
          <p class="pt-alert-text">{{ n }}</p>
        </div>
      }
      <p class="pt-hint">
        30 días por cada 11 meses de trabajo continuo (art. 54). Avisamos desde
        los {{ fmtInt(meta()?.alertDays ?? 0) }} días; el máximo acumulable es
        {{ fmtInt(meta()?.maxDays ?? 0) }}.
      </p>
      <div class="pt-table-wrap" [attr.aria-busy]="balances.isLoading()">
        <table class="pt-table">
          <caption class="pt-visually-hidden">
            Saldos de vacaciones al
            {{
              fmtDate(meta()?.date ?? '')
            }}
          </caption>
          <thead>
            <tr>
              <th scope="col">Colaborador</th>
              <th scope="col" class="num">Generados</th>
              <th scope="col" class="num">Tomados</th>
              <th scope="col" class="num">Programados</th>
              <th scope="col" class="num">Disponibles</th>
              <th scope="col">Próximo período</th>
              @if (canManage()) {
                <th scope="col">
                  <span class="pt-visually-hidden">Acciones</span>
                </th>
              }
            </tr>
          </thead>
          <tbody>
            @for (b of rows(); track b.employeeId) {
              <tr>
                <td>
                  <a
                    class="employee-link"
                    [routerLink]="['/colaboradores', b.employeeId]"
                    ><strong>{{ b.firstName }} {{ b.lastName }}</strong></a
                  >
                  <span class="pt-cell-sub">{{ b.position }}</span>
                </td>
                <td class="num">
                  <span class="pt-num">{{ fmtDays(b.earned) }}</span>
                  @if (b.opening; as o) {
                    <span class="pt-cell-sub"
                      >Saldo inicial {{ fmtDays(o.days) }} al
                      {{ fmtDate(o.date) }}</span
                    >
                  } @else if (b.needsOpening) {
                    <span class="pt-cell-sub"
                      >Sin saldo inicial: cuenta desde el
                      {{ fmtDate(b.hireDate) }}</span
                    >
                  }
                </td>
                <td class="num">
                  <span class="pt-num">{{ fmtInt(b.taken) }}</span>
                </td>
                <td class="num">
                  <span class="pt-num">{{ fmtInt(b.scheduled) }}</span>
                </td>
                <td class="num">
                  <strong class="pt-num">{{ fmtDays(b.available) }}</strong>
                  @switch (b.level) {
                    @case ('cerca') {
                      <span class="level pt-badge pt-badge-warning"
                        >Cerca del máximo</span
                      >
                    }
                    @case ('maximo') {
                      <span class="level pt-badge pt-badge-danger"
                        >En el máximo</span
                      >
                    }
                  }
                </td>
                <td>{{ fmtDate(b.nextPeriod) }}</td>
                @if (canManage()) {
                  <td class="num">
                    <button
                      type="button"
                      class="pt-btn pt-btn-ghost pt-btn-sm"
                      [attr.aria-label]="
                        'Saldo inicial de ' + b.firstName + ' ' + b.lastName
                      "
                      (click)="open(b)"
                    >
                      Saldo inicial
                    </button>
                  </td>
                }
              </tr>
            }
          </tbody>
        </table>
      </div>
    }

    <dialog
      #dialog
      class="pt-dialog"
      aria-labelledby="sal-title"
      (close)="target.set(null)"
    >
      @if (target(); as t) {
        <h2 class="pt-dialog-title" id="sal-title">Saldo inicial</h2>
        <p class="pt-dialog-body">
          Días de vacaciones que {{ t.firstName }} {{ t.lastName }} tenía
          pendientes al cierre de una fecha. Desde el día siguiente los cuenta
          Peopletrak.
        </p>
        <form [formGroup]="form" (ngSubmit)="save()" novalidate>
          <div class="pt-field">
            <label class="pt-label pt-required" for="sal-date"
              >Fecha del saldo</label
            >
            <pt-date-field
              inputId="sal-date"
              label="Fecha del saldo"
              formControlName="date"
              [min]="t.hireDate"
              [max]="today"
              [error]="errors().date ?? null"
            />
          </div>
          <div class="pt-field">
            <label class="pt-label pt-required" for="sal-days"
              >Días pendientes</label
            >
            <input
              id="sal-days"
              class="pt-input pt-input-num"
              formControlName="days"
              inputmode="decimal"
              autocomplete="off"
              [attr.aria-invalid]="!!errors().days"
              [attr.aria-describedby]="
                errors().days ? 'sal-days-error' : 'sal-days-hint'
              "
            />
            @if (errors().days; as e) {
              <pt-field-error id="sal-days-error" [message]="e" />
            } @else {
              <span class="pt-hint" id="sal-days-hint"
                >Por ejemplo 12.5. Usa un número negativo si tomó días por
                adelantado.</span
              >
            }
          </div>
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
              class="pt-btn pt-btn-primary"
              [disabled]="busy()"
            >
              {{ busy() ? 'Guardando…' : 'Guardar saldo' }}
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
      gap: var(--space-4);
    }
    .retry {
      margin-left: auto;
    }
    .num {
      text-align: right;
    }
    .employee-link {
      color: var(--ink);
      text-decoration: none;
    }
    .employee-link:hover {
      text-decoration: underline;
    }
    .level {
      display: block;
      width: fit-content;
      margin: var(--space-1) 0 0 auto;
    }
    dialog.pt-dialog::backdrop {
      background: var(--scrim);
    }
    form {
      display: flex;
      flex-direction: column;
      gap: var(--space-4);
      margin-top: var(--space-4);
    }
    form .pt-input {
      width: 100%;
      box-sizing: border-box;
    }
    .form-error {
      margin: 0;
      font: var(--text-small);
      color: var(--danger);
    }
  `,
})
export class Saldos {
  private readonly http = inject(HttpClient);
  private readonly session = inject(SessionStore);
  private readonly dialog = viewChild<ElementRef<HTMLDialogElement>>('dialog');

  protected readonly fmtDate = fmtDate;
  protected readonly fmtDays = fmtDays;
  protected readonly fmtInt = fmtInt;
  protected readonly today = todayInPanama();
  protected readonly canManage = computed(
    () =>
      this.session.can('colaboradores.gestionar') &&
      !this.session.activeCompany()?.archivedAt,
  );

  private readonly url = computed(() => {
    const company = this.session.activeCompany();
    return company
      ? `/api/v1/companies/${company.id}/vacations/balances`
      : undefined;
  });
  protected readonly balances = httpResource<
    Envelope<VacationBalance[], VacationBalancesMeta>
  >(() => this.url());
  protected readonly rows = computed(() =>
    this.balances.hasValue() ? this.balances.value().data : [],
  );
  protected readonly meta = computed(() =>
    this.balances.hasValue() ? this.balances.value().meta : undefined,
  );

  protected readonly target = signal<VacationBalance | null>(null);
  protected readonly busy = signal(false);
  protected readonly errors = signal<Partial<Record<Field, string>>>({});
  protected readonly formError = signal<string | null>(null);
  protected readonly notice = signal<string | null>(null);
  protected readonly form = new FormGroup({
    date: new FormControl('', { nonNullable: true }),
    days: new FormControl('', { nonNullable: true }),
  });

  reload() {
    this.balances.reload();
  }

  protected open(b: VacationBalance) {
    this.errors.set({});
    this.formError.set(null);
    this.target.set(b);
    this.form.reset({
      date: b.opening?.date ?? '',
      days: b.opening ? String(b.opening.days) : '',
    });
    this.dialog()?.nativeElement.showModal();
  }

  protected dismiss() {
    this.dialog()?.nativeElement.close();
  }

  protected async save() {
    const target = this.target();
    const { date, days } = this.form.controls;
    const problems: Partial<Record<Field, string>> = {};
    const badDate = date.errors?.['date'] as string | undefined;
    if (badDate || !date.value)
      problems.date = badDate ?? 'Indica la fecha del saldo.';
    if (!/^-?\d{1,3}(\.\d{1,2})?$/.test(days.value.trim()))
      problems.days = 'Escribe los días, por ejemplo 12.5.';
    this.errors.set(problems);
    if (Object.keys(problems).length || !target) return;
    this.busy.set(true);
    this.formError.set(null);
    try {
      await firstValueFrom(
        this.http.put(`${this.url()}/${target.employeeId}/opening`, {
          date: date.value,
          days: Number(days.value),
        }),
      );
      this.dismiss();
      this.notice.set(
        `Guardamos el saldo inicial de ${target.firstName} ${target.lastName}.`,
      );
      this.reload();
    } catch (err) {
      const e = toUserFacing(err);
      const { date: d, days: n } = e.fields as Partial<Record<Field, string>>;
      if (d || n) this.errors.set({ date: d, days: n });
      else this.formError.set(e.message);
    } finally {
      this.busy.set(false);
    }
  }
}
