import { Component, input } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { BANKS } from '@peopletrak/catalogs';
import { FieldError } from '../ui/field-error';
import { Icon } from '../ui/icon';

/** The company form, shared by «Configura tu empresa» and the settings page. */
export function companyForm(fb: NonNullableFormBuilder) {
  return fb.group({
    legalName: [''],
    ruc: [''],
    dv: [''],
    cssEmployerNumber: [''],
    economicActivity: [''],
    riskRate: [''],
    payFrequency: ['quincenal'],
    cutoffDays: ['0'],
    address: [''],
    phone: [''],
    contactEmail: [''],
    bankCode: [''],
    bankAccountType: [''],
    bankAccount: [''],
  });
}
export type CompanyForm = ReturnType<typeof companyForm>;

/** The body the API expects: every field, empty ones included, so it reports each missing one. */
export function companyBody(form: CompanyForm): Record<string, string> {
  const raw = form.getRawValue();
  return { ...raw, riskRate: raw.riskRate.replace('%', '').trim() };
}

export const ACTIVITIES = [
  'Comercio al por menor',
  'Comercio al por mayor',
  'Servicios',
  'Construcción',
  'Manufactura',
  'Restaurantes y hoteles',
  'Transporte y logística',
  'Otra',
];

/**
 * The company's fields: identification, contact for payslips and the ACH
 * source account (FR-EMP-01, FR-EMP-07). The page owns the form and submits it.
 */
@Component({
  selector: 'pt-empresa-fields',
  imports: [ReactiveFormsModule, FieldError, Icon],
  template: `
    <ng-container [formGroup]="form()">
      <fieldset class="pt-form-section">
        <legend>Identificación</legend>
        <div class="pt-field">
          <label class="pt-label pt-required" for="legalName"
            >Razón social</label
          >
          <input
            id="legalName"
            class="pt-input"
            formControlName="legalName"
            placeholder="Comercial Las Brisas, S.A."
            [attr.aria-invalid]="!!err('legalName')"
            [attr.aria-describedby]="
              err('legalName') ? 'legalName-error' : null
            "
          />
          @if (err('legalName'); as m) {
            <pt-field-error id="legalName-error" [message]="m" />
          }
        </div>
        <div class="pt-form-grid">
          <div class="pt-field">
            <label class="pt-label pt-required" for="ruc">RUC</label>
            <input
              id="ruc"
              class="pt-input pt-code"
              formControlName="ruc"
              placeholder="155678912-2-2019"
              [attr.aria-invalid]="!!err('ruc')"
              [attr.aria-describedby]="
                err('ruc') ? 'ruc-error' : rucLocked() ? 'ruc-hint' : null
              "
            />
            @if (err('ruc'); as m) {
              <pt-field-error id="ruc-error" [message]="m" />
            } @else if (rucLocked()) {
              <span class="pt-hint" id="ruc-hint"
                >No se puede cambiar: la empresa ya tiene planillas
                aprobadas.</span
              >
            }
          </div>
          <div class="pt-field">
            <label class="pt-label pt-required" for="dv">DV</label>
            <input
              id="dv"
              class="pt-input pt-code"
              formControlName="dv"
              inputmode="numeric"
              maxlength="2"
              placeholder="45"
              [attr.aria-invalid]="!!err('dv')"
              [attr.aria-describedby]="
                err('dv') ? 'dv-error' : rucLocked() ? 'ruc-hint' : null
              "
            />
            @if (err('dv'); as m) {
              <pt-field-error id="dv-error" [message]="m" />
            }
          </div>
          <div class="pt-field">
            <label class="pt-label pt-required" for="cssEmployerNumber"
              >Número patronal CSS</label
            >
            <input
              id="cssEmployerNumber"
              class="pt-input pt-code"
              formControlName="cssEmployerNumber"
              placeholder="87-654-3210"
              [attr.aria-invalid]="!!err('cssEmployerNumber')"
              [attr.aria-describedby]="
                err('cssEmployerNumber')
                  ? 'cssEmployerNumber-error'
                  : 'css-hint'
              "
            />
            @if (err('cssEmployerNumber'); as m) {
              <pt-field-error id="cssEmployerNumber-error" [message]="m" />
            } @else {
              <span class="pt-hint" id="css-hint"
                >Lo encuentras en tu facturación del SIPE.</span
              >
            }
          </div>
        </div>
        <div class="pt-form-grid">
          <div class="pt-field">
            <label class="pt-label" for="economicActivity"
              >Actividad económica</label
            >
            <span class="pt-select-wrap">
              <select
                id="economicActivity"
                class="pt-select"
                formControlName="economicActivity"
              >
                <option value="">Elige una actividad</option>
                @for (a of activities(); track a) {
                  <option [value]="a">{{ a }}</option>
                }
              </select>
              <pt-icon name="chevronDown" />
            </span>
          </div>
          <div class="pt-field">
            <label class="pt-label pt-required" for="riskRate"
              >Riesgos profesionales (%)</label
            >
            <input
              id="riskRate"
              class="pt-input pt-input-num"
              formControlName="riskRate"
              inputmode="decimal"
              placeholder="0.98"
              [attr.aria-invalid]="!!err('riskRate')"
              [attr.aria-describedby]="
                err('riskRate') ? 'riskRate-error' : 'risk-hint'
              "
            />
            @if (err('riskRate'); as m) {
              <pt-field-error id="riskRate-error" [message]="m" />
            } @else {
              <span class="pt-hint" id="risk-hint"
                >Tasa asignada por la CSS. Las planillas ya calculadas conservan
                la anterior.</span
              >
            }
          </div>
          <fieldset
            class="pt-fieldset"
            [attr.aria-describedby]="
              err('payFrequency')
                ? 'payFrequency-error'
                : frequencyLocked()
                  ? 'frequency-hint'
                  : null
            "
          >
            <legend>Frecuencia de pago</legend>
            <label class="pt-choice"
              ><input
                type="radio"
                value="quincenal"
                formControlName="payFrequency"
              />
              Quincenal</label
            >
            <label class="pt-choice"
              ><input
                type="radio"
                value="mensual"
                formControlName="payFrequency"
              />
              Mensual</label
            >
            @if (err('payFrequency'); as m) {
              <pt-field-error id="payFrequency-error" [message]="m" />
            } @else if (frequencyLocked()) {
              <span class="pt-hint" id="frequency-hint"
                >No se puede cambiar: la empresa ya tiene planillas.</span
              >
            }
          </fieldset>
          <div class="pt-field">
            <label class="pt-label" for="cutoffDays"
              >Corte de horas extra (días antes del pago)</label
            >
            <input
              id="cutoffDays"
              class="pt-input pt-num"
              formControlName="cutoffDays"
              inputmode="numeric"
              maxlength="2"
              [attr.aria-invalid]="!!err('cutoffDays')"
              [attr.aria-describedby]="
                err('cutoffDays') ? 'cutoffDays-error' : 'cutoff-hint'
              "
            />
            @if (err('cutoffDays'); as m) {
              <pt-field-error id="cutoffDays-error" [message]="m" />
            } @else {
              <span class="pt-hint" id="cutoff-hint"
                >Las horas extra posteriores al corte pasan a la planilla
                siguiente. Con 0, el corte es el día de pago. Cada planilla
                puede cambiarlo al crearla.</span
              >
            }
          </div>
        </div>
      </fieldset>

      <fieldset class="pt-form-section">
        <legend>Contacto para comprobantes</legend>
        <div class="pt-field">
          <label class="pt-label" for="address">Dirección</label>
          <input id="address" class="pt-input" formControlName="address" />
        </div>
        <div class="pt-form-grid">
          <div class="pt-field">
            <label class="pt-label" for="phone">Teléfono</label>
            <input
              id="phone"
              class="pt-input"
              formControlName="phone"
              inputmode="tel"
            />
          </div>
          <div class="pt-field">
            <label class="pt-label" for="contactEmail">Correo de RR. HH.</label>
            <input
              id="contactEmail"
              class="pt-input"
              type="email"
              formControlName="contactEmail"
              [attr.aria-invalid]="!!err('contactEmail')"
              [attr.aria-describedby]="
                err('contactEmail') ? 'contactEmail-error' : null
              "
            />
            @if (err('contactEmail'); as m) {
              <pt-field-error id="contactEmail-error" [message]="m" />
            }
          </div>
        </div>
      </fieldset>

      <fieldset class="pt-form-section">
        <legend>Cuenta para el archivo ACH</legend>
        <p class="section-hint">
          La cuenta de la empresa desde la que se pagan los salarios. Puedes
          agregarla después; sin ella no se genera el archivo ACH.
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
                <option value="">Sin cuenta</option>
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
            <label class="pt-label" for="bankAccountType">Tipo de cuenta</label>
            <span class="pt-select-wrap">
              <select
                id="bankAccountType"
                class="pt-select"
                formControlName="bankAccountType"
                [attr.aria-invalid]="!!err('bankAccountType')"
                [attr.aria-describedby]="
                  err('bankAccountType') ? 'bankAccountType-error' : null
                "
              >
                <option value="">Elige el tipo</option>
                <option value="corriente">Corriente</option>
                <option value="ahorros">Ahorros</option>
              </select>
              <pt-icon name="chevronDown" />
            </span>
            @if (err('bankAccountType'); as m) {
              <pt-field-error id="bankAccountType-error" [message]="m" />
            }
          </div>
          <div class="pt-field">
            <label class="pt-label" for="bankAccount">{{
              currentAccount() ? 'Nuevo número de cuenta' : 'Número de cuenta'
            }}</label>
            <input
              id="bankAccount"
              class="pt-input pt-code"
              formControlName="bankAccount"
              inputmode="numeric"
              autocomplete="off"
              [attr.aria-invalid]="!!err('bankAccount')"
              [attr.aria-describedby]="
                err('bankAccount')
                  ? 'bankAccount-error'
                  : currentAccount()
                    ? 'bankAccount-hint'
                    : null
              "
            />
            @if (err('bankAccount'); as m) {
              <pt-field-error id="bankAccount-error" [message]="m" />
            } @else if (currentAccount(); as current) {
              <span class="pt-hint" id="bankAccount-hint"
                >Cuenta actual <span class="pt-num">{{ current }}</span>. Déjalo
                vacío para conservarla.</span
              >
            }
          </div>
        </div>
      </fieldset>
    </ng-container>
  `,
  styles: `
    :host {
      display: contents;
    }
    .section-hint {
      margin: calc(-1 * var(--space-2)) 0 0;
      font: var(--text-small);
      color: var(--ink-muted);
      max-width: 70ch;
    }
  `,
})
export class EmpresaFields {
  readonly form = input.required<CompanyForm>();
  readonly errors = input<Record<string, string>>({});
  /** The company already has payroll runs: the frequency is fixed. */
  readonly frequencyLocked = input(false);
  /** RUC and DV are fixed after the first approved run (#29). */
  readonly rucLocked = input(false);
  /** The stored ACH account, masked; the number field then replaces it. */
  readonly currentAccount = input<string | null>(null);
  /** The activity list, plus the stored one if it is not in the list. */
  readonly activities = input(ACTIVITIES);

  protected readonly banks = BANKS;

  protected err(field: string): string | null {
    return this.errors()[field] ?? null;
  }
}
