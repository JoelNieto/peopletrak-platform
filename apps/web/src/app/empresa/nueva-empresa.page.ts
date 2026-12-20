import {
  ChangeDetectionStrategy,
  Component,
  inject,
  signal,
} from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { SessionStore, toUserFacing } from '../core/session.store';
import { FieldError } from '../ui/field-error';
import { Icon } from '../ui/icon';

/** "Configura tu empresa" — company data (onboarding step 2 of the mockups). */
@Component({
  selector: 'pt-nueva-empresa',
  imports: [ReactiveFormsModule, FieldError, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header>
      <h1 class="pt-page-title">Configura tu empresa</h1>
      <p class="pt-page-subtitle">
        Estos datos aparecerán en los comprobantes, el archivo ACH y el reporte
        para el SIPE.
      </p>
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
              [attr.aria-describedby]="err('ruc') ? 'ruc-error' : null"
            />
            @if (err('ruc'); as m) {
              <pt-field-error id="ruc-error" [message]="m" />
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
              [attr.aria-describedby]="err('dv') ? 'dv-error' : null"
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
                @for (a of activities; track a) {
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
                >Tasa asignada por la CSS. Puedes cambiarla después.</span
              >
            }
          </div>
          <fieldset class="pt-fieldset">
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
          </fieldset>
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

      <div class="pt-form-actions">
        <button class="pt-btn pt-btn-primary" type="submit" [disabled]="busy()">
          {{ busy() ? 'Guardando…' : 'Guardar empresa' }}
        </button>
      </div>
    </form>
  `,
})
export class NuevaEmpresaPage {
  private readonly router = inject(Router);
  protected readonly session = inject(SessionStore);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly fieldErrors = signal<Record<string, string>>({});

  protected readonly activities = [
    'Comercio al por menor',
    'Comercio al por mayor',
    'Servicios',
    'Construcción',
    'Manufactura',
    'Restaurantes y hoteles',
    'Transporte y logística',
    'Otra',
  ];

  protected readonly form = inject(NonNullableFormBuilder).group({
    legalName: [''],
    ruc: [''],
    dv: [''],
    cssEmployerNumber: [''],
    economicActivity: [''],
    riskRate: [''],
    payFrequency: ['quincenal'],
    address: [''],
    phone: [''],
    contactEmail: [''],
  });

  protected err(field: string): string | null {
    return this.fieldErrors()[field] ?? null;
  }

  protected async submit() {
    this.busy.set(true);
    this.error.set(null);
    this.fieldErrors.set({});
    try {
      // Send every field (empty ones included) so the API reports each missing one.
      const raw = this.form.getRawValue();
      const body = { ...raw, riskRate: raw.riskRate.replace('%', '').trim() };
      await this.session.createCompany(body);
      await this.router.navigateByUrl('/colaboradores');
    } catch (err) {
      const e = toUserFacing(err);
      this.error.set(e.message);
      this.fieldErrors.set(e.fields);
      const first = Object.keys(e.fields)[0];
      if (first) setTimeout(() => document.getElementById(first)?.focus());
    } finally {
      this.busy.set(false);
    }
  }
}
