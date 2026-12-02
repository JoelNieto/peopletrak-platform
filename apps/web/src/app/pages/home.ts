import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { EmptyState } from '../ui/empty-state';

@Component({
  selector: 'pt-home',
  imports: [EmptyState, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header>
      <h1 class="pt-page-title">Hola</h1>
      <p class="pt-page-subtitle">{{ today }}</p>
    </header>
    <section class="pt-card" style="margin-top: var(--space-6)">
      <pt-empty-state
        icon="building"
        title="Configura tu primera empresa"
        text="Agrega el RUC, el número patronal de la CSS y la cuenta para el archivo ACH. Con eso puedes correr tu primera planilla hoy."
      >
        <a class="pt-btn pt-btn-primary" routerLink="/configuracion"
          >Configurar empresa</a
        >
      </pt-empty-state>
    </section>
  `,
})
export class Home {
  protected readonly today = capitalize(
    new Intl.DateTimeFormat('es-PA', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'America/Panama',
    }).format(new Date()),
  );
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
