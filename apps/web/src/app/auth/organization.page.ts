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
import { Router } from '@angular/router';
import { SessionStore, toUserFacing } from '../core/session.store';
import { AuthLayout } from './auth-layout';

/** For a signed-in user who has no organization yet (sign-up interrupted). */
@Component({
  selector: 'pt-organization',
  imports: [AuthLayout, ReactiveFormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <pt-auth-layout
      title="Crea tu organización"
      subtitle="Agrupa tus empresas. Si te invitaron a una, pide al administrador que te agregue."
    >
      <form class="pt-form" [formGroup]="form" (ngSubmit)="submit()" novalidate>
        @if (error()) {
          <div class="pt-alert pt-alert-danger" role="alert">
            <p class="pt-alert-text">{{ error() }}</p>
          </div>
        }
        <div class="pt-field">
          <label class="pt-label" for="org">Nombre de tu organización</label>
          <input id="org" class="pt-input" formControlName="name" required />
        </div>
        <div class="pt-form-actions stretch">
          <button
            class="pt-btn pt-btn-secondary"
            type="button"
            (click)="signOut()"
          >
            Cerrar sesión
          </button>
          <button
            class="pt-btn pt-btn-primary"
            type="submit"
            [disabled]="busy()"
          >
            Continuar
          </button>
        </div>
      </form>
    </pt-auth-layout>
  `,
})
export class OrganizationPage {
  private readonly session = inject(SessionStore);
  private readonly router = inject(Router);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly form = inject(NonNullableFormBuilder).group({
    name: ['', [Validators.required, Validators.minLength(2)]],
  });

  protected async submit() {
    if (this.form.invalid) {
      this.error.set('Escribe el nombre de tu organización.');
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.session.createOrganization(this.form.getRawValue().name);
      await this.router.navigateByUrl('/seguridad/doble-factor');
    } catch (err) {
      this.error.set(toUserFacing(err).message);
    } finally {
      this.busy.set(false);
    }
  }

  protected async signOut() {
    await this.session.signOut();
    await this.router.navigateByUrl('/ingresar');
  }
}
