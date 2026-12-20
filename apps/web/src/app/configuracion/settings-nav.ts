import { Component, computed, inject } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { SessionStore } from '../core/session.store';

const TABS = [
  {
    path: '/configuracion/empresas',
    label: 'Empresas',
    permission: 'empresas.gestionar',
  },
  {
    path: '/configuracion/organizacion',
    label: 'Organización',
    permission: 'organizacion.gestionar',
  },
  {
    path: '/configuracion/usuarios',
    label: 'Usuarios y permisos',
    permission: 'usuarios.gestionar',
  },
];

/** The «Configuración» sections the member can open, as link tabs. */
@Component({
  selector: 'pt-settings-nav',
  imports: [RouterLink, RouterLinkActive],
  template: `
    <nav class="pt-tabs" aria-label="Configuración">
      @for (t of tabs(); track t.path) {
        <a
          class="pt-tab"
          [routerLink]="t.path"
          routerLinkActive
          ariaCurrentWhenActive="page"
          >{{ t.label }}</a
        >
      }
    </nav>
  `,
  styles: `
    :host {
      display: block;
    }
  `,
})
export class SettingsNav {
  private readonly session = inject(SessionStore);
  protected readonly tabs = computed(() =>
    TABS.filter((t) => this.session.can(t.permission)),
  );
}

/** The first section the member can open: where «Configuración» leads. */
export function firstSettingsPath(can: (p: string) => boolean): string | null {
  return TABS.find((t) => can(t.permission))?.path ?? null;
}
