import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** Centered card for sign-in, sign-up and security steps. */
@Component({
  selector: 'pt-auth-layout',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="auth-page">
      <div class="auth-brand">
        <img src="brand/peopletrak-mark.svg" alt="" width="32" height="32" />
        <span>Peopletrak</span>
      </div>
      <main class="pt-card auth-card">
        <h1 class="auth-title">{{ title() }}</h1>
        @if (subtitle()) {
          <p class="auth-subtitle">{{ subtitle() }}</p>
        }
        <ng-content />
      </main>
      <ng-content select="[footer]" />
    </div>
  `,
  styles: `
    .auth-page {
      min-height: 100vh;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: var(--space-6);
      padding: var(--space-10) var(--space-4);
      background: var(--surface);
    }
    .auth-brand {
      display: flex;
      align-items: center;
      gap: 10px;
      font: var(--text-wordmark);
      font-size: 22px;
      letter-spacing: -0.02em;
      color: var(--secondary);
    }
    .auth-card {
      width: 100%;
      max-width: 440px;
      padding: var(--space-8);
    }
    .auth-title {
      margin: 0;
      font: var(--text-title);
      letter-spacing: -0.01em;
      color: var(--secondary);
    }
    .auth-subtitle {
      margin: var(--space-2) 0 0;
      color: var(--ink-muted);
    }
    @media (max-width: 480px) {
      .auth-card {
        padding: var(--space-6) var(--space-5);
      }
    }
  `,
})
export class AuthLayout {
  readonly title = input.required<string>();
  readonly subtitle = input<string>();
}
