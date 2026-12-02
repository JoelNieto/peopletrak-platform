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
  templateUrl: './invitacion.page.html',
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
