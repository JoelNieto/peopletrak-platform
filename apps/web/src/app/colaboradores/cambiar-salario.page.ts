import { HttpClient, httpResource } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import type {
  EmployeeDetail,
  Envelope,
  SalaryChangeResult,
} from '../core/api.types';
import { addDays, addYears, todayInPanama } from '../core/dates';
import { fmtBalboas, fmtDate } from '../core/format';
import { SessionStore, toUserFacing } from '../core/session.store';
import { DateField } from '../ui/date-field';
import { FieldError } from '../ui/field-error';

/** Salary (and position) change with an effective date and a reason: FR-COL-13. */
@Component({
  selector: 'pt-cambiar-salario',
  imports: [ReactiveFormsModule, RouterLink, FieldError, DateField],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <nav aria-label="Ruta" class="breadcrumb">
      <a routerLink="/colaboradores">Colaboradores</a> /
      <a [routerLink]="['/colaboradores', id()]">{{
        e() ? e()!.firstName + ' ' + e()!.lastName : 'Expediente'
      }}</a>
      / Cambiar salario
    </nav>
    <header>
      <h1 class="pt-page-title">Cambiar salario</h1>
      @if (e(); as e) {
        <p class="pt-page-subtitle">
          {{ e.firstName }} {{ e.lastName }} · {{ e.position }}
          @if (e.monthlySalary) {
            · hoy <span class="pt-num">{{ fmtBalboas(e.monthlySalary) }}</span>
          }
        </p>
      }
    </header>

    <form
      class="pt-card pt-form form-card"
      [formGroup]="form"
      (ngSubmit)="submit()"
      novalidate
    >
      @if (error()) {
        <div class="pt-alert pt-alert-danger" role="alert">
          <p class="pt-alert-text">{{ error() }}</p>
        </div>
      }
      <p class="pt-hint">
        El salario anterior queda en el historial. Las planillas en cálculo o en
        revisión que usen el salario anterior vuelven a borrador; las aprobadas
        no cambian.
      </p>

      <div class="pt-form-grid">
        <div class="pt-field">
          <label class="pt-label pt-required" for="monthlySalary"
            >Nuevo salario mensual</label
          >
          <span class="pt-input-affix">
            <span class="pt-affix" aria-hidden="true">B/.</span>
            <input
              id="monthlySalary"
              class="pt-input pt-input-num"
              formControlName="monthlySalary"
              inputmode="decimal"
              aria-label="Nuevo salario mensual en balboas"
              [attr.aria-invalid]="!!err('monthlySalary')"
              [attr.aria-describedby]="
                err('monthlySalary') ? 'monthlySalary-error' : null
              "
            />
          </span>
          @if (err('monthlySalary'); as m) {
            <pt-field-error id="monthlySalary-error" [message]="m" />
          }
        </div>
        <div class="pt-field">
          <label class="pt-label pt-required" for="validFrom">Rige desde</label>
          <pt-date-field
            inputId="validFrom"
            label="Rige desde"
            formControlName="validFrom"
            [min]="range().min"
            [max]="range().max"
            [error]="err('validFrom')"
          />
        </div>
      </div>
      <div class="pt-form-grid">
        <div class="pt-field">
          <label class="pt-label" for="position">Nuevo cargo</label>
          <input
            id="position"
            class="pt-input"
            formControlName="position"
            [placeholder]="e()?.position ?? ''"
            aria-describedby="position-hint"
          />
          <span class="pt-hint" id="position-hint"
            >Déjalo vacío si el cargo no cambia.</span
          >
        </div>
        <div class="pt-field">
          <label class="pt-label pt-required" for="reason">Motivo</label>
          <input
            id="reason"
            class="pt-input"
            formControlName="reason"
            maxlength="200"
            placeholder="Ajuste anual, promoción…"
            [attr.aria-invalid]="!!err('reason')"
            [attr.aria-describedby]="err('reason') ? 'reason-error' : null"
          />
          @if (err('reason'); as m) {
            <pt-field-error id="reason-error" [message]="m" />
          }
        </div>
      </div>

      <div class="pt-form-actions">
        <a
          class="pt-btn pt-btn-secondary"
          [routerLink]="['/colaboradores', id()]"
          >Cancelar</a
        >
        <button class="pt-btn pt-btn-primary" type="submit" [disabled]="busy()">
          {{ busy() ? 'Guardando…' : 'Guardar cambio de salario' }}
        </button>
      </div>
    </form>
  `,
})
export class CambiarSalarioPage {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly session = inject(SessionStore);

  readonly id = input.required<string>();

  protected readonly fmtBalboas = fmtBalboas;
  protected readonly fmtDate = fmtDate;
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly fieldErrors = signal<Record<string, string>>({});

  private readonly base = computed(() => {
    const company = this.session.activeCompany();
    return company
      ? `/api/v1/companies/${company.id}/employees/${this.id()}`
      : undefined;
  });
  protected readonly employee = httpResource<Envelope<EmployeeDetail>>(() =>
    this.base(),
  );
  protected readonly e = computed(() =>
    this.employee.hasValue() ? this.employee.value().data : null,
  );
  /** After the hire date; up to a year ahead (provisional, like the hire date range). */
  protected readonly range = computed(() => {
    const e = this.e();
    return {
      min: e ? addDays(e.hireDate, 1) : null,
      max: addYears(todayInPanama(), 1),
    };
  });

  protected readonly form = inject(NonNullableFormBuilder).group({
    monthlySalary: [''],
    validFrom: [''],
    position: [''],
    reason: [''],
  });

  protected err(field: string): string | null {
    return this.fieldErrors()[field] ?? null;
  }

  protected async submit() {
    const v = this.form.getRawValue();
    const errors: Record<string, string> = {};
    if (
      !/^\d{1,7}(\.\d{1,2})?$/.test(v.monthlySalary.trim()) ||
      Number(v.monthlySalary) <= 0
    )
      errors['monthlySalary'] =
        'Escribe el salario mensual, por ejemplo 950.00.';
    const dateProblem = this.form.controls.validFrom.errors?.['date'];
    if (dateProblem) errors['validFrom'] = dateProblem;
    else if (!v.validFrom)
      errors['validFrom'] = 'Indica desde cuándo rige el cambio.';
    if (!v.reason.trim()) errors['reason'] = 'Explica el motivo del cambio.';
    this.fieldErrors.set(errors);
    if (Object.keys(errors).length) {
      this.error.set('Revisa los datos marcados.');
      focusFirst(errors);
      return;
    }
    const base = this.base();
    if (!base) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      const body: Record<string, string> = {
        monthlySalary: v.monthlySalary.trim(),
        validFrom: v.validFrom,
        reason: v.reason.trim(),
      };
      if (v.position.trim()) body['position'] = v.position.trim();
      const res = await firstValueFrom(
        this.http.post<Envelope<SalaryChangeResult>>(
          `${base}/salary-changes`,
          body,
        ),
      );
      await this.router.navigate(['/colaboradores', this.id()], {
        queryParams: {
          salario: 1,
          reabiertas: res.data.reopenedRunIds.length || null,
        },
      });
    } catch (err) {
      const e = toUserFacing(err);
      this.error.set(e.message);
      this.fieldErrors.set(e.fields);
      focusFirst(e.fields);
    } finally {
      this.busy.set(false);
    }
  }
}

function focusFirst(errors: Record<string, string>) {
  const first = Object.keys(errors)[0];
  if (first) setTimeout(() => document.getElementById(first)?.focus());
}
