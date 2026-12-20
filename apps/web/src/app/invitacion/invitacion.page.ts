import { httpResource } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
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
import { AuthLayout } from '../auth/auth-layout';
import {
  type Envelope,
  type InvitationPreview,
  ROLE_DESCRIPTIONS,
  ROLE_LABELS,
} from '../core/api.types';
import { SessionStore, toUserFacing } from '../core/session.store';

const CLOSED: Record<string, { title: string; text: string }> = {
  aceptada: {
    title: 'Esta invitación ya se usó',
    text: 'Inicia sesión con el correo invitado para entrar.',
  },
  vencida: {
    title: 'Esta invitación venció',
    text: 'Pide a quien te invitó que te envíe una nueva.',
  },
  revocada: {
    title: 'Esta invitación fue cancelada',
    text: 'Pide a quien te invitó que te envíe una nueva.',
  },
};

/** Public landing for an invitation link: create the account or sign in, then join. */
@Component({
  selector: 'pt-invitacion',
  imports: [AuthLayout, ReactiveFormsModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (preview.isLoading()) {
      <pt-auth-layout title="Abriendo tu invitación…">
        <div
          aria-busy="true"
          style="
      margin-top: var(--space-6);
      display: flex;
      flex-direction: column;
      gap: var(--space-3);
    "
        >
          <span class="pt-skeleton pt-skeleton-title" style="width: 70%"></span>
          <span class="pt-skeleton pt-skeleton-text" style="width: 90%"></span>
        </div>
      </pt-auth-layout>
    } @else if (preview.error() || !invitation()) {
      <pt-auth-layout
        title="No encontramos esta invitación"
        subtitle="Revisa que el enlace esté completo o pide a quien te invitó que lo vuelva a enviar."
      >
        <p class="pt-link-row">
          <a routerLink="/ingresar">Ir a iniciar sesión</a>
        </p>
      </pt-auth-layout>
    } @else if (invitation(); as inv) {
      @if (inv.status !== 'pendiente') {
        <pt-auth-layout
          [title]="closed[inv.status].title"
          [subtitle]="closed[inv.status].text"
        >
          <p class="pt-link-row">
            <a routerLink="/ingresar">Ir a iniciar sesión</a>
          </p>
        </pt-auth-layout>
      } @else {
        <pt-auth-layout
          [title]="'Únete a ' + inv.organizationName"
          [subtitle]="
            inv.invitedBy +
            ' te invitó a Peopletrak como ' +
            roleLabels[inv.role] +
            '.'
          "
        >
          <div class="pt-alert" style="margin-top: var(--space-5)">
            <div>
              <p class="pt-alert-title">{{ roleLabels[inv.role] }}</p>
              <p class="pt-alert-text">{{ roleDescriptions[inv.role] }}</p>
            </div>
          </div>

          @if (error()) {
            <div
              class="pt-alert pt-alert-danger"
              role="alert"
              style="margin-top: var(--space-4)"
            >
              <p class="pt-alert-text">{{ error() }}</p>
            </div>
          }
          @if (me(); as m) {
            @if (emailMatches()) {
              <div class="pt-form">
                <p style="margin: 0">
                  Entraste como <strong>{{ m.user.email }}</strong>.
                </p>
                <button
                  type="button"
                  class="pt-btn pt-btn-primary pt-btn-lg"
                  [disabled]="busy()"
                  (click)="accept()"
                >
                  {{
                    busy() ? 'Uniéndote…' : 'Unirme a ' + inv.organizationName
                  }}
                </button>
              </div>
            } @else {
              <div class="pt-form">
                <p style="margin: 0">
                  Entraste como <strong>{{ m.user.email }}</strong>, pero la
                  invitación es para <strong>{{ inv.email }}</strong>.
                </p>
                <button
                  type="button"
                  class="pt-btn pt-btn-secondary pt-btn-lg"
                  (click)="signOut()"
                >
                  Cerrar sesión y continuar
                </button>
              </div>
            }
          } @else {
            <form
              class="pt-form"
              [formGroup]="form"
              (ngSubmit)="createAccount()"
              novalidate
            >
              <div class="pt-field">
                <label class="pt-label" for="email">Correo</label>
                <input
                  id="email"
                  class="pt-input"
                  type="email"
                  [value]="inv.email"
                  readonly
                  autocomplete="username"
                />
              </div>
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
                <label class="pt-label" for="password"
                  >Crea una contraseña</label
                >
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
              <button
                class="pt-btn pt-btn-primary pt-btn-lg"
                type="submit"
                [disabled]="busy()"
              >
                {{ busy() ? 'Creando tu cuenta…' : 'Crear cuenta y unirme' }}
              </button>
            </form>
            <p class="pt-link-row">
              ¿Ya tienes cuenta con {{ inv.email }}?
              <a routerLink="/ingresar" [queryParams]="{ volver: returnUrl() }"
                >Inicia sesión</a
              >
            </p>
          }
        </pt-auth-layout>
      }
    }
  `,
})
export class InvitacionPage {
  private readonly router = inject(Router);
  protected readonly session = inject(SessionStore);

  readonly token = input.required<string>();
  protected readonly roleLabels = ROLE_LABELS;
  protected readonly roleDescriptions = ROLE_DESCRIPTIONS;
  protected readonly closed = CLOSED;

  protected readonly preview = httpResource<Envelope<InvitationPreview>>(
    () => `/api/v1/invitations/preview/${encodeURIComponent(this.token())}`,
  );
  protected readonly invitation = computed(() =>
    this.preview.hasValue() ? this.preview.value().data : null,
  );
  protected readonly me = signal(this.session.me());
  protected readonly emailMatches = computed(
    () =>
      this.me()?.user.email.toLowerCase() ===
      this.invitation()?.email.toLowerCase(),
  );
  protected readonly returnUrl = computed(() => `/invitacion/${this.token()}`);

  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly form = inject(NonNullableFormBuilder).group({
    name: ['', Validators.required],
    password: ['', [Validators.required, Validators.minLength(10)]],
  });

  constructor() {
    void this.session.loadMe().then((me) => this.me.set(me));
  }

  /** New account with the invited email, then join. */
  protected async createAccount() {
    const inv = this.invitation();
    if (!inv) return;
    if (this.form.invalid) {
      this.error.set(
        this.form.controls.password.hasError('minlength')
          ? 'La contraseña debe tener al menos 10 caracteres.'
          : 'Escribe tu nombre y una contraseña.',
      );
      return;
    }
    await this.run(async () => {
      await this.session.signUpAccount({
        ...this.form.getRawValue(),
        email: inv.email,
      });
      await this.join();
    });
  }

  protected async accept() {
    await this.run(() => this.join());
  }

  protected async signOut() {
    await this.session.signOut();
    this.me.set(null);
  }

  private async join() {
    await this.session.acceptInvitation(this.token());
    await this.router.navigateByUrl(
      this.session.needsMfa() ? '/seguridad/doble-factor' : '/inicio',
    );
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
