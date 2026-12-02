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
import { SessionStore, toUserFacing } from '../core/session.store';
import { AuthLayout } from './auth-layout';

@Component({
  selector: 'pt-sign-up',
  imports: [AuthLayout, ReactiveFormsModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <pt-auth-layout
      title="Crea tu cuenta"
      subtitle="En unos minutos tendrás todo listo para calcular tu primera planilla."
    >
      <form class="pt-form" [formGroup]="form" (ngSubmit)="submit()" novalidate>
        @if (error()) {
          <div class="pt-alert pt-alert-danger" role="alert">
            <p class="pt-alert-text">{{ error() }}</p>
          </div>
        }
        <div class="pt-field">
          <label class="pt-label" for="name">Tu nombre</label>
          <input
            id="name"
            class="pt-input"
            formControlName="name"
            autocomplete="name"
            required
          />
        </div>
        <div class="pt-field">
          <label class="pt-label" for="email">Correo</label>
          <input
            id="email"
            class="pt-input"
            type="email"
            formControlName="email"
            autocomplete="email"
            required
          />
        </div>
        <div class="pt-field">
          <label class="pt-label" for="password">Contraseña</label>
          <input
            id="password"
            class="pt-input"
            type="password"
            formControlName="password"
            autocomplete="new-password"
            aria-describedby="password-hint"
            required
          />
          <span class="pt-hint" id="password-hint"
            >Al menos 10 caracteres.</span
          >
        </div>
        <div class="pt-field">
          <label class="pt-label" for="org">Nombre de tu organización</label>
          <input
            id="org"
            class="pt-input"
            formControlName="organizationName"
            aria-describedby="org-hint"
            required
          />
          <span class="pt-hint" id="org-hint"
            >Agrupa tus empresas. Por ejemplo, Grupo Las Brisas.</span
          >
        </div>
        <button
          class="pt-btn pt-btn-primary pt-btn-lg"
          type="submit"
          [disabled]="busy()"
        >
          {{ busy() ? 'Creando tu cuenta…' : 'Crear cuenta' }}
        </button>
      </form>
      <p class="pt-link-row">
        ¿Ya tienes cuenta? <a routerLink="/ingresar">Inicia sesión</a>
      </p>
    </pt-auth-layout>
  `,
})
export class SignUpPage {
  private readonly session = inject(SessionStore);
  private readonly router = inject(Router);

  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly form = inject(NonNullableFormBuilder).group({
    name: ['', Validators.required],
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required, Validators.minLength(10)]],
    organizationName: ['', [Validators.required, Validators.minLength(2)]],
  });

  protected async submit() {
    if (this.form.invalid) {
      const c = this.form.controls;
      this.error.set(
        c.password.hasError('minlength')
          ? 'La contraseña debe tener al menos 10 caracteres.'
          : c.email.invalid
            ? 'Escribe un correo válido.'
            : 'Completa todos los campos.',
      );
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.session.signUp(this.form.getRawValue());
      await this.router.navigateByUrl('/seguridad/doble-factor');
    } catch (err) {
      this.error.set(toUserFacing(err).message);
    } finally {
      this.busy.set(false);
    }
  }
}
