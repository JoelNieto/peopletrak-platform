import { HttpClient } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  inject,
  signal,
} from '@angular/core';
import {
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { BANKS } from '@peopletrak/catalogs';
import { firstValueFrom } from 'rxjs';
import { addDays, addYears, todayInPanama } from '../core/dates';
import { SessionStore, toUserFacing } from '../core/session.store';
import { DateField } from '../ui/date-field';
import { FieldError } from '../ui/field-error';
import { Icon } from '../ui/icon';

@Component({
  selector: 'pt-nuevo-colaborador',
  imports: [ReactiveFormsModule, RouterLink, FieldError, Icon, DateField],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './nuevo-colaborador.page.html',
})
export class NuevoColaboradorPage {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  protected readonly session = inject(SessionStore);
  protected readonly banks = BANKS;

  /** Provisional ranges, open question #20 (FRD-09 §5). */
  private readonly today = todayInPanama();
  protected readonly birthRange = {
    min: '1930-01-01',
    max: addYears(this.today, -14),
  };
  protected readonly hireRange = {
    min: '1950-01-01',
    max: addDays(this.today, 90),
  };

  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly fieldErrors = signal<Record<string, string>>({});

  protected readonly form = inject(NonNullableFormBuilder).group({
    firstName: ['', Validators.required],
    lastName: ['', Validators.required],
    idDocumentType: ['cedula' as 'cedula' | 'pasaporte'],
    idDocument: ['', Validators.required],
    socialSecurityNumber: [''],
    birthDate: [''],
    hireDate: ['', Validators.required],
    position: ['', Validators.required],
    department: [''],
    weeklyHours: [
      48,
      [Validators.required, Validators.min(1), Validators.max(48)],
    ],
    monthlySalary: [
      '',
      [Validators.required, Validators.pattern(/^\d{1,7}(\.\d{1,2})?$/)],
    ],
    bankCode: [''],
    bankAccountType: [''],
    bankAccount: [''],
  });

  protected err(field: string): string | null {
    return this.fieldErrors()[field] ?? null;
  }

  protected async submit() {
    const errors = clientErrors(this.form.getRawValue());
    // The date fields' own problems (incomplete, impossible, out of range)
    // win over «required»: their value is empty but the text is not.
    for (const key of ['birthDate', 'hireDate'] as const) {
      const message = this.form.controls[key].errors?.['date'];
      if (message) errors[key] = message;
    }
    this.fieldErrors.set(errors);
    if (Object.keys(errors).length) {
      this.error.set('Revisa los datos marcados.');
      focusFirstError(errors);
      return;
    }
    const company = this.session.activeCompany();
    if (!company) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      const body = Object.fromEntries(
        Object.entries(this.form.getRawValue()).filter(
          ([, v]) => v !== '' && v !== null,
        ),
      );
      await firstValueFrom(
        this.http.post(`/api/v1/companies/${company.id}/employees`, body),
      );
      await this.router.navigate(['/colaboradores'], {
        queryParams: { agregado: 1 },
      });
    } catch (err) {
      const e = toUserFacing(err);
      this.error.set(e.message);
      this.fieldErrors.set(e.fields);
      focusFirstError(e.fields);
    } finally {
      this.busy.set(false);
    }
  }
}

type FormValue = ReturnType<NuevoColaboradorPage['form']['getRawValue']>;

function clientErrors(v: FormValue): Record<string, string> {
  const e: Record<string, string> = {};
  if (!v.firstName.trim()) e['firstName'] = 'Escribe el nombre.';
  if (!v.lastName.trim()) e['lastName'] = 'Escribe el apellido.';
  if (!v.idDocument.trim())
    e['idDocument'] = 'Escribe la cédula o el pasaporte.';
  if (!v.hireDate) e['hireDate'] = 'Indica la fecha de ingreso.';
  if (!v.position.trim()) e['position'] = 'Escribe el cargo.';
  if (
    !/^\d{1,7}(\.\d{1,2})?$/.test(v.monthlySalary) ||
    Number(v.monthlySalary) <= 0
  ) {
    e['monthlySalary'] = 'Escribe el salario mensual, por ejemplo 950.00.';
  }
  if (v.bankAccount && (!v.bankCode || !v.bankAccountType))
    e['bankCode'] = 'Indica el banco y el tipo de cuenta.';
  return e;
}

function focusFirstError(errors: Record<string, string>) {
  const first = Object.keys(errors)[0];
  if (first) setTimeout(() => document.getElementById(first)?.focus());
}
