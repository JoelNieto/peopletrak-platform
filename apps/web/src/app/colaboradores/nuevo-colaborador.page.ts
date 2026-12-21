import { HttpClient } from '@angular/common/http';
import {
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import {
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { BANKS } from '@peopletrak/catalogs';
import { firstValueFrom } from 'rxjs';
import type {
  EmployeeDetail,
  EmployeeSensitive,
  Envelope,
} from '../core/api.types';
import { addDays, addYears, todayInPanama } from '../core/dates';
import { SessionStore, toUserFacing } from '../core/session.store';
import { DateField } from '../ui/date-field';
import { FieldError } from '../ui/field-error';
import { Icon } from '../ui/icon';

@Component({
  selector: 'pt-nuevo-colaborador',
  imports: [ReactiveFormsModule, RouterLink, FieldError, Icon, DateField],
  template: `
    @if (editing()) {
      <nav aria-label="Ruta" class="breadcrumb">
        <a routerLink="/colaboradores">Colaboradores</a> /
        <a [routerLink]="['/colaboradores', id()]">{{
          current()
            ? current()!.firstName + ' ' + current()!.lastName
            : 'Expediente'
        }}</a>
        / Editar
      </nav>
      <header>
        <h1 class="pt-page-title">Editar colaborador</h1>
        <p class="pt-page-subtitle">
          El salario y el cargo se cambian desde «Cambiar salario», con fecha de
          vigencia.
        </p>
      </header>
    } @else {
      <nav aria-label="Ruta" class="breadcrumb">
        <a routerLink="/colaboradores">Colaboradores</a> / Nuevo
      </nav>
      <header>
        <h1 class="pt-page-title">Agregar colaborador</h1>
        <p class="pt-page-subtitle">Contrato por tiempo indefinido.</p>
      </header>
    }
    @if (loadError(); as m) {
      <div class="pt-alert pt-alert-danger" role="alert">
        <p class="pt-alert-text">{{ m }}</p>
      </div>
    } @else if (!editing() || current()) {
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

        <fieldset class="pt-form-section">
          <legend>Identidad</legend>
          <div class="pt-form-grid">
            <div class="pt-field">
              <label class="pt-label pt-required" for="firstName">Nombre</label>
              <input
                id="firstName"
                class="pt-input"
                formControlName="firstName"
                autocomplete="off"
                [attr.aria-invalid]="!!err('firstName')"
                [attr.aria-describedby]="
                  err('firstName') ? 'firstName-error' : null
                "
              />
              @if (err('firstName'); as m) {
                <pt-field-error id="firstName-error" [message]="m" />
              }
            </div>
            <div class="pt-field">
              <label class="pt-label pt-required" for="lastName"
                >Apellido</label
              >
              <input
                id="lastName"
                class="pt-input"
                formControlName="lastName"
                autocomplete="off"
                [attr.aria-invalid]="!!err('lastName')"
                [attr.aria-describedby]="
                  err('lastName') ? 'lastName-error' : null
                "
              />
              @if (err('lastName'); as m) {
                <pt-field-error id="lastName-error" [message]="m" />
              }
            </div>
          </div>
          <div class="pt-form-grid">
            <div class="pt-field">
              <label class="pt-label" for="idDocumentType">Documento</label>
              <span class="pt-select-wrap">
                <select
                  id="idDocumentType"
                  class="pt-select"
                  formControlName="idDocumentType"
                >
                  <option value="cedula">Cédula</option>
                  <option value="pasaporte">Pasaporte</option>
                </select>
                <pt-icon name="chevronDown" />
              </span>
            </div>
            <div class="pt-field">
              <label class="pt-label pt-required" for="idDocument"
                >Número</label
              >
              <input
                id="idDocument"
                class="pt-input pt-code"
                formControlName="idDocument"
                autocomplete="off"
                placeholder="8-123-4567"
                [attr.aria-invalid]="!!err('idDocument')"
                [attr.aria-describedby]="
                  err('idDocument') ? 'idDocument-error' : 'idDocument-hint'
                "
              />
              @if (err('idDocument'); as m) {
                <pt-field-error id="idDocument-error" [message]="m" />
              } @else {
                <span class="pt-hint" id="idDocument-hint"
                  >Se guarda cifrado; en listados solo verás los últimos
                  4.</span
                >
              }
            </div>
            <div class="pt-field">
              <label class="pt-label" for="socialSecurityNumber"
                >Número de seguro social</label
              >
              <input
                id="socialSecurityNumber"
                class="pt-input pt-code"
                formControlName="socialSecurityNumber"
                autocomplete="off"
              />
            </div>
            <div class="pt-field">
              <label class="pt-label" for="sex">Sexo</label>
              <span class="pt-select-wrap">
                <select id="sex" class="pt-select" formControlName="sex">
                  <option value="">Sin indicar</option>
                  <option value="F">Femenino</option>
                  <option value="M">Masculino</option>
                </select>
                <pt-icon name="chevronDown" />
              </span>
            </div>
            <div class="pt-field">
              <label class="pt-label" for="nationality">Nacionalidad</label>
              <input
                id="nationality"
                class="pt-input"
                formControlName="nationality"
                autocomplete="off"
              />
            </div>
            <div class="pt-field">
              <label class="pt-label" for="birthDate"
                >Fecha de nacimiento</label
              >
              <pt-date-field
                inputId="birthDate"
                label="Fecha de nacimiento"
                formControlName="birthDate"
                [min]="birthRange.min"
                [max]="birthRange.max"
                [error]="err('birthDate')"
              />
            </div>
          </div>
        </fieldset>

        <fieldset class="pt-form-section">
          <legend>Contrato</legend>
          <div class="pt-form-grid">
            <div class="pt-field">
              <label class="pt-label pt-required" for="hireDate"
                >Fecha de ingreso</label
              >
              <pt-date-field
                inputId="hireDate"
                label="Fecha de ingreso"
                formControlName="hireDate"
                [min]="hireRange.min"
                [max]="hireRange.max"
                [error]="err('hireDate')"
                [hint]="hireDateHint()"
              />
            </div>
            @if (!editing()) {
              <div class="pt-field">
                <label class="pt-label pt-required" for="position">Cargo</label>
                <input
                  id="position"
                  class="pt-input"
                  formControlName="position"
                  [attr.aria-invalid]="!!err('position')"
                  [attr.aria-describedby]="
                    err('position') ? 'position-error' : null
                  "
                />
                @if (err('position'); as m) {
                  <pt-field-error id="position-error" [message]="m" />
                }
              </div>
            }
            <div class="pt-field">
              <label class="pt-label" for="department">Departamento</label>
              <input
                id="department"
                class="pt-input"
                formControlName="department"
              />
            </div>
          </div>
          <div class="pt-form-grid">
            @if (!editing()) {
              <div class="pt-field">
                <label class="pt-label pt-required" for="monthlySalary"
                  >Salario mensual</label
                >
                <span class="pt-input-affix">
                  <span class="pt-affix" aria-hidden="true">B/.</span>
                  <input
                    id="monthlySalary"
                    class="pt-input pt-input-num"
                    formControlName="monthlySalary"
                    inputmode="decimal"
                    aria-label="Salario mensual en balboas"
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
            }
            <div class="pt-field">
              <label class="pt-label pt-required" for="weeklyHours"
                >Horas semanales</label
              >
              <input
                id="weeklyHours"
                class="pt-input pt-input-num"
                type="number"
                min="1"
                max="48"
                formControlName="weeklyHours"
              />
            </div>
          </div>
        </fieldset>

        <fieldset class="pt-form-section">
          <legend>Pago</legend>
          <p class="pt-hint" style="margin: calc(-1 * var(--space-2)) 0 0">
            Sin cuenta, el colaborador aparecerá en «Datos incompletos» y no
            entrará en el archivo ACH.
          </p>
          <div class="pt-form-grid">
            <div class="pt-field">
              <label class="pt-label" for="bankCode">Banco</label>
              <span class="pt-select-wrap">
                <select
                  id="bankCode"
                  class="pt-select"
                  formControlName="bankCode"
                  [attr.aria-invalid]="!!err('bankCode')"
                  [attr.aria-describedby]="
                    err('bankCode') ? 'bankCode-error' : null
                  "
                >
                  <option value="">Elige un banco</option>
                  @for (b of banks; track b.code) {
                    <option [value]="b.code">{{ b.name }}</option>
                  }
                </select>
                <pt-icon name="chevronDown" />
              </span>
              @if (err('bankCode'); as m) {
                <pt-field-error id="bankCode-error" [message]="m" />
              }
            </div>
            <div class="pt-field">
              <label class="pt-label" for="bankAccountType"
                >Tipo de cuenta</label
              >
              <span class="pt-select-wrap">
                <select
                  id="bankAccountType"
                  class="pt-select"
                  formControlName="bankAccountType"
                >
                  <option value="">Elige el tipo</option>
                  <option value="ahorros">Ahorros</option>
                  <option value="corriente">Corriente</option>
                </select>
                <pt-icon name="chevronDown" />
              </span>
            </div>
            <div class="pt-field">
              <label class="pt-label" for="bankAccount">Número de cuenta</label>
              <input
                id="bankAccount"
                class="pt-input pt-code"
                formControlName="bankAccount"
                inputmode="numeric"
                autocomplete="off"
                [attr.aria-invalid]="!!err('bankAccount')"
                [attr.aria-describedby]="
                  err('bankAccount') ? 'bankAccount-error' : null
                "
              />
              @if (err('bankAccount'); as m) {
                <pt-field-error id="bankAccount-error" [message]="m" />
              }
            </div>
          </div>
        </fieldset>

        <div class="pt-form-actions">
          @if (editing()) {
            <a
              class="pt-btn pt-btn-secondary"
              [routerLink]="['/colaboradores', id()]"
              >Cancelar</a
            >
          } @else {
            <a class="pt-btn pt-btn-secondary" routerLink="/colaboradores"
              >Cancelar</a
            >
          }
          <button
            class="pt-btn pt-btn-primary"
            type="submit"
            [disabled]="busy()"
          >
            @if (busy()) {
              Guardando…
            } @else if (editing()) {
              Guardar cambios
            } @else {
              Agregar colaborador
            }
          </button>
        </div>
      </form>
    } @else {
      <p class="pt-hint" aria-busy="true">Cargando colaborador…</p>
    }
  `,
})
/**
 * Adds an employee (FR-COL-07) or, under `/colaboradores/:id/editar`, edits
 * one (FR-COL-17). Editing leaves out what has its own dated flow: hire date,
 * position and salary.
 */
export class NuevoColaboradorPage {
  private readonly http = inject(HttpClient);
  /** Route parameter `:id`: set only when editing. */
  readonly id = input<string>();
  protected readonly editing = computed(() => Boolean(this.id()));
  /** Loaded employee when editing (masked data; the form holds the full values). */
  protected readonly current = signal<EmployeeDetail | null>(null);
  protected readonly loadError = signal<string | null>(null);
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

  /** When editing: the hire date is corrected only before an approved run (#23). */
  protected readonly hireDateHint = computed(() => {
    const e = this.current();
    if (!e) return null;
    return e.hireDateLocked
      ? 'No se puede cambiar: ya está en una planilla aprobada.'
      : 'Corrígela solo si se capturó mal: las planillas calculadas se recalculan.';
  });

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
    sex: ['' as '' | 'F' | 'M'],
    nationality: [''],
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

  constructor() {
    effect(() => {
      const id = this.id();
      const company = this.session.activeCompany();
      if (id && company) untracked(() => void this.load(company.id, id));
    });
  }

  /** Fills the form with the employee, including the full cédula and account. */
  private async load(companyId: string, id: string) {
    const base = `/api/v1/companies/${companyId}/employees/${id}`;
    try {
      const [detail, sensitive] = await Promise.all([
        firstValueFrom(this.http.get<Envelope<EmployeeDetail>>(base)),
        firstValueFrom(
          this.http.get<Envelope<EmployeeSensitive>>(`${base}/sensitive`),
        ),
      ]);
      const e = detail.data;
      this.current.set(e);
      if (e.hireDateLocked) this.form.controls.hireDate.disable();
      this.form.patchValue({
        firstName: e.firstName,
        lastName: e.lastName,
        idDocumentType: e.idDocumentType,
        idDocument: sensitive.data.idDocument,
        socialSecurityNumber: e.socialSecurityNumber ?? '',
        birthDate: e.birthDate ?? '',
        sex: e.sex ?? '',
        nationality: e.nationality ?? '',
        hireDate: e.hireDate,
        position: e.position,
        department: e.department ?? '',
        weeklyHours: e.weeklyHours,
        monthlySalary: e.monthlySalary ?? '1',
        bankCode: e.bankCode ?? '',
        bankAccountType: e.bankAccountType ?? '',
        bankAccount: sensitive.data.bankAccount ?? '',
      });
    } catch (err) {
      this.loadError.set(toUserFacing(err).message);
    }
  }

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
      const id = this.id();
      if (id) {
        // Editing sends every editable field: one left empty is cleared.
        const editable = Object.fromEntries(
          Object.entries(body).filter(([k]) => !NOT_EDITABLE.has(k)),
        );
        const res = await firstValueFrom(
          this.http.patch<Envelope<{ reopenedRunIds: string[] }>>(
            `/api/v1/companies/${company.id}/employees/${id}`,
            editable,
          ),
        );
        await this.router.navigate(['/colaboradores', id], {
          queryParams: {
            editado: 1,
            reabiertas: res.data.reopenedRunIds?.length || null,
          },
        });
        return;
      }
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

/** Changed through the salary history, never through the edit form. */
const NOT_EDITABLE = new Set(['position', 'monthlySalary']);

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
