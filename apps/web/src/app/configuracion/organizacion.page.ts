import { HttpClient, httpResource } from '@angular/common/http';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import type { Envelope, OrganizationDetail } from '../core/api.types';
import { fmtDate, fmtInt } from '../core/format';
import { SessionStore, toUserFacing } from '../core/session.store';
import { FieldError } from '../ui/field-error';
import { Icon } from '../ui/icon';
import { SettingsNav } from './settings-nav';

const URL = '/api/v1/organization';

/** «Organización»: the name every member sees, and its size (FR-ORG-01/02). */
@Component({
  selector: 'pt-organizacion',
  imports: [ReactiveFormsModule, Icon, FieldError, SettingsNav],
  template: `
    <pt-settings-nav />
    <header>
      <h1 class="pt-page-title">Organización</h1>
      <p class="pt-page-subtitle">
        Agrupa tus empresas y a quienes trabajan en ellas.
      </p>
    </header>

    @if (detail.error()) {
      <div class="pt-alert pt-alert-danger" role="alert">
        <pt-icon name="warning" />
        <p class="pt-alert-text">
          No pudimos cargar la organización. Intenta de nuevo.
        </p>
      </div>
    } @else if (org(); as o) {
      @if (saved()) {
        <div class="pt-alert pt-alert-success" role="status">
          <pt-icon name="check" />
          <p class="pt-alert-text">Guardamos el nombre de la organización.</p>
        </div>
      }
      <form
        class="pt-card pt-form form-card"
        [formGroup]="form"
        (ngSubmit)="save()"
        novalidate
      >
        <div class="pt-field name-field">
          <label class="pt-label pt-required" for="orgName">Nombre</label>
          <input
            id="orgName"
            class="pt-input"
            maxlength="120"
            autocomplete="organization"
            formControlName="name"
            [attr.aria-invalid]="!!nameError()"
            [attr.aria-describedby]="
              nameError() ? 'orgName-error' : 'orgName-hint'
            "
          />
          @if (nameError(); as m) {
            <pt-field-error id="orgName-error" [message]="m" />
          } @else {
            <span class="pt-hint" id="orgName-hint"
              >Lo ven todos los usuarios, por ejemplo en las invitaciones.</span
            >
          }
        </div>
        <dl class="facts">
          <div>
            <dt>Empresas</dt>
            <dd class="pt-num">{{ fmtInt(o.companyCount) }}</dd>
          </div>
          <div>
            <dt>Usuarios</dt>
            <dd class="pt-num">{{ fmtInt(o.memberCount) }}</dd>
          </div>
          <div>
            <dt>Creada el</dt>
            <dd class="pt-num">{{ fmtDate(o.createdAt.slice(0, 10)) }}</dd>
          </div>
        </dl>
        <div class="pt-form-actions">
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
      <p class="pt-hint" aria-busy="true">Cargando organización…</p>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-6);
    }
    header .pt-page-subtitle {
      margin-bottom: 0;
    }
    .name-field {
      max-width: 480px;
    }
    .facts {
      display: flex;
      gap: var(--space-8);
      flex-wrap: wrap;
      margin: 0;
    }
    .facts dt {
      font: var(--text-caption-strong);
      color: var(--ink-muted);
    }
    .facts dd {
      margin: var(--space-1) 0 0;
      font: var(--text-body-strong);
      color: var(--ink);
    }
  `,
})
export class OrganizacionPage {
  private readonly http = inject(HttpClient);
  private readonly session = inject(SessionStore);

  protected readonly fmtInt = fmtInt;
  protected readonly fmtDate = fmtDate;
  protected readonly detail = httpResource<Envelope<OrganizationDetail>>(
    () => URL,
  );
  protected readonly org = computed(() =>
    this.detail.hasValue() ? this.detail.value().data : null,
  );
  protected readonly form = new FormGroup({
    name: new FormControl('', { nonNullable: true }),
  });
  private readonly name = this.form.controls.name;
  protected readonly busy = signal(false);
  protected readonly saved = signal(false);
  protected readonly nameError = signal<string | null>(null);

  constructor() {
    effect(() => {
      const o = this.org();
      if (o) this.name.setValue(o.name);
    });
  }

  protected async save() {
    const name = this.name.value.trim();
    this.saved.set(false);
    if (name.length < 2) {
      this.nameError.set('Escribe el nombre de la organización.');
      document.getElementById('orgName')?.focus();
      return;
    }
    this.busy.set(true);
    this.nameError.set(null);
    try {
      await firstValueFrom(this.http.patch(URL, { name }));
      this.saved.set(true);
      this.detail.reload();
      // The name shows in the sidebar and on other pages.
      await this.session.loadMe(true).catch(() => undefined);
    } catch (err) {
      const e = toUserFacing(err);
      this.nameError.set(e.fields['name'] ?? e.message);
    } finally {
      this.busy.set(false);
    }
  }
}
