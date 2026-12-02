import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { SessionStore } from '../core/session.store';
import { EmptyState } from '../ui/empty-state';

@Component({
  selector: 'pt-home',
  imports: [EmptyState, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header>
      <h1 class="pt-page-title">
        Hola{{ firstName() ? ', ' + firstName() : '' }}
      </h1>
      <p class="pt-page-subtitle">
        {{ today }}{{ company() ? ' · ' + company()?.legalName : '' }}
      </p>
    </header>
    <section class="pt-card" style="margin-top: var(--space-6)">
      @if (session.companies() === null) {
        <div class="pt-empty" aria-busy="true">
          <span
            class="pt-skeleton pt-skeleton-circle"
            style="width: 56px; height: 56px"
          ></span>
          <span
            class="pt-skeleton pt-skeleton-title"
            style="width: 240px"
          ></span>
          <span
            class="pt-skeleton pt-skeleton-text"
            style="width: 320px"
          ></span>
        </div>
      } @else if (!company()) {
        <pt-empty-state
          icon="building"
          title="Configura tu primera empresa"
          text="Agrega el RUC, el número patronal de la CSS y la tasa de riesgos profesionales. Con eso puedes correr tu primera planilla hoy."
        >
          @if (session.can('empresas.gestionar')) {
            <a class="pt-btn pt-btn-primary" routerLink="/empresa/nueva"
              >Configurar empresa</a
            >
          }
        </pt-empty-state>
      } @else {
        <pt-empty-state
          icon="users"
          title="Siguiente paso: tu equipo"
          text="Agrega a tus colaboradores con su salario, cuenta bancaria y fecha de ingreso para calcular la primera planilla."
        >
          <a class="pt-btn pt-btn-primary" routerLink="/colaboradores"
            >Ver colaboradores</a
          >
        </pt-empty-state>
      }
    </section>
  `,
})
export class Home {
  protected readonly session = inject(SessionStore);
  protected readonly company = this.session.activeCompany;
  protected readonly firstName = computed(
    () => this.session.me()?.user.name.split(/\s+/)[0] ?? '',
  );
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
