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
  templateUrl: './cambiar-salario.page.html',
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
