import {
  ChangeDetectionStrategy,
  Component,
  inject,
  input,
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
  selector: 'pt-sign-in',
  imports: [AuthLayout, ReactiveFormsModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (step() === 'password') {
      <pt-auth-layout
        title="Inicia sesión"
        subtitle="Calcula, revisa y paga tu planilla."
      >
        @if (vencida() && !error()) {
          <div
            class="pt-alert"
            role="status"
            style="margin-top: var(--space-5)"
          >
            <p class="pt-alert-text">
              Tu sesión venció. Inicia sesión de nuevo.
            </p>
          </div>
        }
        <form
          class="pt-form"
          [formGroup]="credentials"
          (ngSubmit)="submitPassword()"
          novalidate
        >
          @if (error()) {
            <div class="pt-alert pt-alert-danger" role="alert">
              <p class="pt-alert-text">{{ error() }}</p>
            </div>
          }
          <div class="pt-field">
            <label class="pt-label" for="email">Correo</label>
            <input
              id="email"
              class="pt-input"
              type="email"
              formControlName="email"
              autocomplete="username"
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
              autocomplete="current-password"
              required
            />
          </div>
          <button
            class="pt-btn pt-btn-primary pt-btn-lg"
            type="submit"
            [disabled]="busy()"
          >
            {{ busy() ? 'Verificando…' : 'Iniciar sesión' }}
          </button>
        </form>
        <p class="pt-link-row">
          ¿Aún no tienes cuenta? <a routerLink="/registro">Crea una</a>
        </p>
      </pt-auth-layout>
    } @else {
      <pt-auth-layout
        title="Verificación en dos pasos"
        subtitle="Escribe el código de 6 dígitos que muestra tu app de autenticación."
      >
        <form
          class="pt-form"
          [formGroup]="totp"
          (ngSubmit)="submitCode()"
          novalidate
        >
          @if (error()) {
            <div class="pt-alert pt-alert-danger" role="alert">
              <p class="pt-alert-text">{{ error() }}</p>
            </div>
          }
          <div class="pt-field">
            <label class="pt-label" for="code">Código</label>
            <input
              id="code"
              class="pt-input pt-input-code"
              formControlName="code"
              inputmode="numeric"
              autocomplete="one-time-code"
              maxlength="6"
              required
            />
          </div>
          <label class="pt-choice">
            <input type="checkbox" formControlName="trustDevice" />
            <span>Confiar en este dispositivo por 30 días</span>
          </label>
          <div class="pt-form-actions stretch">
            <button
              class="pt-btn pt-btn-secondary"
              type="button"
              (click)="back()"
            >
              Volver
            </button>
            <button
              class="pt-btn pt-btn-primary"
              type="submit"
              [disabled]="busy()"
            >
              {{ busy() ? 'Verificando…' : 'Verificar' }}
            </button>
          </div>
        </form>
      </pt-auth-layout>
    }
  `,
})
export class SignInPage {
  private readonly session = inject(SessionStore);
  private readonly router = inject(Router);
  private readonly fb = inject(NonNullableFormBuilder);

  /** `?vencida=1` after an expired session. */
  readonly vencida = input<string>();
  /** `?volver=/invitacion/…`: where to go after signing in (same-site paths only). */
  readonly volver = input<string>();
  protected readonly step = signal<'password' | 'totp'>('password');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly credentials = this.fb.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', Validators.required],
  });
  protected readonly totp = this.fb.group({
    code: ['', [Validators.required, Validators.pattern(/^\d{6}$/)]],
    trustDevice: [false],
  });

  protected async submitPassword() {
    if (this.credentials.invalid) {
      this.error.set('Escribe tu correo y tu contraseña.');
      return;
    }
    await this.run(async () => {
      const { email, password } = this.credentials.getRawValue();
      const result = await this.session.signIn(email, password);
      if (result === 'totp') this.step.set('totp');
      else await this.router.navigateByUrl(this.next());
    });
  }

  protected async submitCode() {
    if (this.totp.invalid) {
      this.error.set('Escribe los 6 dígitos del código.');
      return;
    }
    await this.run(async () => {
      const { code, trustDevice } = this.totp.getRawValue();
      await this.session.verifyTotp(code, trustDevice);
      await this.router.navigateByUrl(this.next());
    });
  }

  private next(): string {
    const v = this.volver();
    return v && /^\/(?!\/)[\w/-]*$/.test(v) ? v : '/inicio';
  }

  protected back() {
    this.step.set('password');
    this.error.set(null);
    this.totp.reset();
  }

  private async run(fn: () => Promise<void>) {
    this.busy.set(true);
    this.error.set(null);
    try {
      await fn();
    } catch (err) {
      this.error.set(toUserFacing(err).message);
    } finally {
      this.busy.set(false);
    }
  }
}
