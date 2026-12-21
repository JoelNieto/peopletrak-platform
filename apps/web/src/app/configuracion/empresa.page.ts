import { HttpClient, httpResource } from '@angular/common/http';
import {
  Component,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  signal,
} from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import type { CompanyDetail, Envelope } from '../core/api.types';
import { fmtInt } from '../core/format';
import { SessionStore, toUserFacing } from '../core/session.store';
import {
  ACTIVITIES,
  companyBody,
  companyForm,
  EmpresaFields,
} from '../empresa/empresa-fields';
import { Icon } from '../ui/icon';
import { EmpresaLogo } from './empresa-logo';
import { SettingsNav } from './settings-nav';

/** One company's settings: logo, data, contact and ACH account (FR-EMP-06..08, 12). */
@Component({
  selector: 'pt-empresa',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    Icon,
    SettingsNav,
    EmpresaFields,
    EmpresaLogo,
  ],
  template: `
    <pt-settings-nav />
    <nav aria-label="Ruta" class="breadcrumb">
      <a routerLink="/configuracion/empresas">Empresas</a> /
      {{ company()?.legalName ?? '…' }}
    </nav>

    @if (loadError(); as m) {
      <div class="pt-alert pt-alert-danger" role="alert">
        <pt-icon name="warning" />
        <p class="pt-alert-text">{{ m }}</p>
      </div>
    } @else if (company(); as c) {
      <header>
        <h1 class="pt-page-title">{{ c.legalName }}</h1>
        <p class="pt-page-subtitle">
          <span class="pt-num">{{ fmtInt(c.activeEmployeeCount) }}</span>
          {{
            c.activeEmployeeCount === 1
              ? 'colaborador activo'
              : 'colaboradores activos'
          }}
          ·
          <span class="pt-num">{{ fmtInt(c.payrollRunCount) }}</span>
          {{ c.payrollRunCount === 1 ? 'planilla' : 'planillas' }}
        </p>
      </header>

      @if (notice(); as n) {
        <div class="pt-alert pt-alert-success" role="status">
          <pt-icon name="check" />
          <p class="pt-alert-text">{{ n }}</p>
        </div>
      }

      <pt-empresa-logo
        [companyId]="c.id"
        [companyName]="c.legalName"
        [version]="logoVersion()"
        [uploads]="c.logoUploads"
        (changed)="logoChanged($event)"
      />

      <form
        class="pt-card pt-form form-card"
        [formGroup]="form"
        (ngSubmit)="save()"
        novalidate
      >
        @if (error(); as m) {
          <div class="pt-alert pt-alert-danger" role="alert">
            <p class="pt-alert-text">{{ m }}</p>
          </div>
        }
        <pt-empresa-fields
          [form]="form"
          [errors]="fieldErrors()"
          [frequencyLocked]="c.payrollRunCount > 0"
          [rucLocked]="c.approvedRunCount > 0"
          [currentAccount]="c.bankAccount"
          [activities]="activities()"
        />
        <div class="pt-form-actions">
          <button
            type="button"
            class="pt-btn pt-btn-secondary"
            [disabled]="busy()"
            (click)="fill(c)"
          >
            Descartar cambios
          </button>
          <button
            class="pt-btn pt-btn-primary"
            type="submit"
            [disabled]="busy()"
          >
            {{ busy() ? 'Guardando…' : 'Guardar cambios' }}
          </button>
        </div>
      </form>
    } @else {
      <p class="pt-hint" aria-busy="true">Cargando empresa…</p>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-6);
    }
    .breadcrumb {
      margin-bottom: calc(-1 * var(--space-4));
    }
    header .pt-page-subtitle {
      margin-bottom: 0;
    }
    /* The page's gap already separates it from the logo card. */
    .form-card {
      margin-top: 0;
    }
  `,
})
export class EmpresaPage {
  private readonly http = inject(HttpClient);
  private readonly session = inject(SessionStore);

  /** Route parameter `:id`. */
  readonly id = input.required<string>();
  /** `?creada=1` right after creating it. */
  readonly creada = input<string>();

  protected readonly fmtInt = fmtInt;
  protected readonly form = companyForm(inject(NonNullableFormBuilder));

  private readonly url = computed(() => `/api/v1/companies/${this.id()}`);
  protected readonly detail = httpResource<Envelope<CompanyDetail>>(() =>
    this.url(),
  );
  protected readonly company = computed(() =>
    this.detail.hasValue() ? this.detail.value().data : null,
  );
  protected readonly loadError = computed(() => {
    const err = this.detail.error();
    if (!err) return null;
    return (err as { status?: number }).status === 404
      ? 'No encontramos esa empresa en tu organización.'
      : 'No pudimos cargar la empresa. Intenta de nuevo.';
  });
  /** The list, plus the stored activity if it is not one of them. */
  protected readonly activities = computed(() => {
    const own = this.company()?.economicActivity;
    return own && !ACTIVITIES.includes(own) ? [...ACTIVITIES, own] : ACTIVITIES;
  });

  /** Follows the company, and a logo change without reloading the form. */
  protected readonly logoVersion = linkedSignal(
    () => this.company()?.logoVersion ?? null,
  );
  private readonly logoNotice = signal<string | null>(null);

  protected readonly busy = signal(false);
  protected readonly saved = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly fieldErrors = signal<Record<string, string>>({});
  protected readonly notice = computed(() =>
    this.logoNotice()
      ? this.logoNotice()
      : this.saved()
        ? 'Guardamos los cambios.'
        : this.creada()
          ? 'Creamos la empresa. Ya puedes agregar sus colaboradores.'
          : null,
  );

  constructor() {
    effect(() => {
      const c = this.company();
      if (c) this.fill(c);
    });
  }

  /** Puts the stored data in the form; the account number field starts empty. */
  protected fill(c: CompanyDetail) {
    this.fieldErrors.set({});
    this.error.set(null);
    this.form.reset({
      legalName: c.legalName,
      ruc: c.ruc,
      dv: c.dv,
      cssEmployerNumber: c.cssEmployerNumber,
      economicActivity: c.economicActivity ?? '',
      riskRate: c.riskRate,
      payFrequency: c.payFrequency,
      cutoffDays: String(c.cutoffDays),
      address: c.address ?? '',
      phone: c.phone ?? '',
      contactEmail: c.contactEmail ?? '',
      bankCode: c.bankCode ?? '',
      bankAccountType: c.bankAccountType ?? '',
      bankAccount: '',
    });
    const frequency = this.form.controls.payFrequency;
    if (c.payrollRunCount > 0) frequency.disable();
    else frequency.enable();
    for (const key of ['ruc', 'dv'] as const) {
      const control = this.form.controls[key];
      if (c.approvedRunCount > 0) control.disable();
      else control.enable();
    }
  }

  /** The logo saves on its own: the rest of the form keeps what was typed. */
  protected logoChanged(c: CompanyDetail) {
    this.saved.set(false);
    this.logoNotice.set(
      c.logoVersion ? 'Guardamos el logo.' : 'Quitamos el logo.',
    );
    this.logoVersion.set(c.logoVersion);
    // The sidebar's company selector shows it too.
    void this.session.loadCompanies(true).catch(() => undefined);
  }

  protected async save() {
    this.busy.set(true);
    this.logoNotice.set(null);
    this.saved.set(false);
    this.error.set(null);
    this.fieldErrors.set({});
    try {
      await firstValueFrom(
        this.http.patch<Envelope<CompanyDetail>>(
          this.url(),
          companyBody(this.form),
        ),
      );
      this.saved.set(true);
      this.detail.reload();
      // The name and frequency show in the company selector too.
      await this.session.loadCompanies(true).catch(() => undefined);
    } catch (err) {
      const e = toUserFacing(err);
      this.error.set(e.message);
      this.fieldErrors.set(e.fields);
      const field = Object.keys(e.fields)[0];
      if (field) setTimeout(() => document.getElementById(field)?.focus());
    } finally {
      this.busy.set(false);
    }
  }
}
