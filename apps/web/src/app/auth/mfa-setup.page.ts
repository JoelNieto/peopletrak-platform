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
import { DomSanitizer, type SafeHtml } from '@angular/platform-browser';
import { Router } from '@angular/router';
import QRCode from 'qrcode';
import { SessionStore, toUserFacing } from '../core/session.store';
import { AuthLayout } from './auth-layout';

type Step = 'password' | 'scan' | 'backup';

/** TOTP enrolment: password → scan QR and confirm a code → save backup codes. */
@Component({
  selector: 'pt-mfa-setup',
  imports: [AuthLayout, ReactiveFormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <pt-auth-layout
      title="Activa la verificación en dos pasos"
      [subtitle]="subtitles[step()]"
    >
      @if (error()) {
        <div
          class="pt-alert pt-alert-danger"
          role="alert"
          style="margin-top: var(--space-5)"
        >
          <p class="pt-alert-text">{{ error() }}</p>
        </div>
      }
      @switch (step()) {
        @case ('password') {
          <form
            class="pt-form"
            [formGroup]="passwordForm"
            (ngSubmit)="start()"
            novalidate
          >
            <div class="pt-field">
              <label class="pt-label" for="password">Tu contraseña</label>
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
              Continuar
            </button>
          </form>
        }
        @case ('scan') {
          <div
            class="qr"
            [innerHTML]="qr()"
            role="img"
            aria-label="Código QR para tu app de autenticación"
          ></div>
          <details class="manual">
            <summary>¿No puedes escanear? Escribe la clave</summary>
            <code class="pt-code">{{ secret() }}</code>
          </details>
          <form
            class="pt-form"
            [formGroup]="codeForm"
            (ngSubmit)="confirm()"
            novalidate
          >
            <div class="pt-field">
              <label class="pt-label" for="code">Código de 6 dígitos</label>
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
            <button
              class="pt-btn pt-btn-primary pt-btn-lg"
              type="submit"
              [disabled]="busy()"
            >
              Activar
            </button>
          </form>
        }
        @case ('backup') {
          <ul class="codes pt-code">
            @for (c of backupCodes(); track c) {
              <li>{{ c }}</li>
            }
          </ul>
          <div class="pt-form-actions stretch">
            <button
              class="pt-btn pt-btn-secondary"
              type="button"
              (click)="download()"
            >
              Descargar
            </button>
            <button
              class="pt-btn pt-btn-primary"
              type="button"
              (click)="finish()"
            >
              Ya los guardé
            </button>
          </div>
        }
      }
    </pt-auth-layout>
  `,
  styles: `
    .qr {
      display: flex;
      justify-content: center;
      margin-top: var(--space-6);
    }
    .qr :is(svg) {
      width: 200px;
      height: 200px;
      /* Always white: scanners need a light quiet zone, also in dark mode. */
      background: #ffffff;
      border-radius: var(--radius-md);
    }
    .manual {
      margin-top: var(--space-4);
      color: var(--ink-muted);
      font: var(--text-small);
    }
    .manual code {
      display: block;
      margin-top: var(--space-2);
      word-break: break-all;
      color: var(--ink);
    }
    .codes {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: var(--space-2);
      list-style: none;
      margin: var(--space-6) 0;
      padding: var(--space-4);
      background: var(--surface-sunken);
      border-radius: var(--radius-md);
      text-align: center;
    }
  `,
})
export class MfaSetupPage {
  private readonly session = inject(SessionStore);
  private readonly router = inject(Router);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly fb = inject(NonNullableFormBuilder);

  protected readonly subtitles: Record<Step, string> = {
    password:
      'Protege la planilla de tu empresa: además de tu contraseña pediremos un código de tu teléfono. Confirma tu contraseña para empezar.',
    scan: 'Escanea el código con Google Authenticator, Microsoft Authenticator u otra app compatible y escribe el código que aparece.',
    backup:
      'Guarda estos códigos de respaldo en un lugar seguro. Cada uno sirve una vez si pierdes tu teléfono.',
  };
  protected readonly step = signal<Step>('password');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly qr = signal<SafeHtml>('');
  protected readonly secret = signal('');
  protected readonly backupCodes = signal<string[]>([]);

  protected readonly passwordForm = this.fb.group({
    password: ['', Validators.required],
  });
  protected readonly codeForm = this.fb.group({
    code: ['', [Validators.required, Validators.pattern(/^\d{6}$/)]],
  });

  protected async start() {
    if (this.passwordForm.invalid) {
      this.error.set('Escribe tu contraseña.');
      return;
    }
    await this.run(async () => {
      const { totpURI, backupCodes } = await this.session.startTotp(
        this.passwordForm.getRawValue().password,
      );
      const svg = await QRCode.toString(totpURI, {
        type: 'svg',
        margin: 1,
        errorCorrectionLevel: 'M',
      });
      // Generated locally from the otpauth URI; contains no user-supplied markup.
      this.qr.set(this.sanitizer.bypassSecurityTrustHtml(svg));
      this.secret.set(new URL(totpURI).searchParams.get('secret') ?? '');
      this.backupCodes.set(backupCodes);
      this.step.set('scan');
    });
  }

  protected async confirm() {
    if (this.codeForm.invalid) {
      this.error.set('Escribe los 6 dígitos del código.');
      return;
    }
    await this.run(async () => {
      await this.session.confirmTotp(this.codeForm.getRawValue().code);
      this.step.set('backup');
    });
  }

  protected download() {
    const text = `Peopletrak — códigos de respaldo\n\n${this.backupCodes().join('\n')}\n`;
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    const a = Object.assign(document.createElement('a'), {
      href: url,
      download: 'peopletrak-codigos-de-respaldo.txt',
    });
    a.click();
    URL.revokeObjectURL(url);
  }

  protected finish() {
    void this.router.navigateByUrl('/inicio');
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
