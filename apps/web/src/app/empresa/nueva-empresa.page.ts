import { Component, computed, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { SessionStore, toUserFacing } from '../core/session.store';
import { companyBody, companyForm, EmpresaFields } from './empresa-fields';

/**
 * "Configura tu empresa": the first company (onboarding step 2 of the
 * mockups), or one more from «Configuración».
 */
@Component({
  selector: 'pt-nueva-empresa',
  imports: [ReactiveFormsModule, RouterLink, EmpresaFields],
  template: `
    <header>
      <h1 class="pt-page-title">
        {{ firstCompany() ? 'Configura tu empresa' : 'Nueva empresa' }}
      </h1>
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
      <pt-empresa-fields [form]="form" [errors]="fieldErrors()" />

      <div class="pt-form-actions">
        @if (!firstCompany()) {
          <a
            class="pt-btn pt-btn-secondary"
            routerLink="/configuracion/empresas"
            >Cancelar</a
          >
        }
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
  /** Onboarding: the organization has no company yet. */
  protected readonly firstCompany = computed(
    () => (this.session.companies() ?? []).length === 0,
  );

  protected readonly form = companyForm(inject(NonNullableFormBuilder));

  protected async submit() {
    const first = this.firstCompany();
    this.busy.set(true);
    this.error.set(null);
    this.fieldErrors.set({});
    try {
      const company = await this.session.createCompany(companyBody(this.form));
      // The first company starts the onboarding; another one goes to its settings.
      await this.router.navigateByUrl(
        first
          ? '/colaboradores'
          : `/configuracion/empresas/${company.id}?creada=1`,
      );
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
