import {
  ChangeDetectionStrategy,
  Component,
  inject,
  signal,
} from '@angular/core';
import {
  NavigationEnd,
  Router,
  RouterLink,
  RouterLinkActive,
  RouterOutlet,
} from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { filter } from 'rxjs';
import { Icon, type IconName } from '../ui/icon';

interface NavItem {
  path: string;
  label: string;
  icon: IconName;
}

/** App shell: SideNav (brand-deep) + top bar + routed content, per the key-page mockups. */
@Component({
  selector: 'pt-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './shell.html',
  host: { '(keydown.escape)': 'navOpen.set(false)' },
  styleUrl: './shell.css',
})
export class Shell {
  protected readonly navOpen = signal(false);

  protected readonly main: NavItem[] = [
    { path: '/inicio', label: 'Inicio', icon: 'home' },
    { path: '/colaboradores', label: 'Colaboradores', icon: 'users' },
    { path: '/planillas', label: 'Planillas', icon: 'payroll' },
    { path: '/vacaciones', label: 'Vacaciones y ausencias', icon: 'calendar' },
    { path: '/liquidaciones', label: 'Liquidaciones', icon: 'scale' },
  ];
  protected readonly company: NavItem[] = [
    { path: '/reportes', label: 'Reportes', icon: 'file' },
    { path: '/configuracion', label: 'Configuración', icon: 'settings' },
  ];

  constructor() {
    inject(Router)
      .events.pipe(
        filter((e) => e instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.navOpen.set(false));
  }
}
