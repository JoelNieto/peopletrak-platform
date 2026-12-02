import {
  ChangeDetectionStrategy,
  Component,
  computed,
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
import { ROLE_LABELS } from '../core/api.types';
import { SessionStore } from '../core/session.store';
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
  private readonly session = inject(SessionStore);
  private readonly router = inject(Router);
  protected readonly navOpen = signal(false);
  protected readonly me = this.session.me;
  protected readonly membership = this.session.membership;
  protected readonly companies = computed(() => this.session.companies() ?? []);
  protected readonly activeCompany = this.session.activeCompany;
  protected readonly roleLabel = computed(() => {
    const role = this.membership()?.role;
    return role ? ROLE_LABELS[role] : '';
  });
  protected readonly initials = computed(() =>
    (this.me()?.user.name ?? '')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase())
      .join(''),
  );

  protected readonly main: NavItem[] = [
    { path: '/inicio', label: 'Inicio', icon: 'home' },
    { path: '/colaboradores', label: 'Colaboradores', icon: 'users' },
    { path: '/planillas', label: 'Planillas', icon: 'payroll' },
    { path: '/vacaciones', label: 'Vacaciones y ausencias', icon: 'calendar' },
    { path: '/liquidaciones', label: 'Liquidaciones', icon: 'scale' },
  ];
  protected readonly company = computed<NavItem[]>(() => [
    { path: '/reportes', label: 'Reportes', icon: 'file' },
    ...(this.session.can('usuarios.gestionar')
      ? [
          {
            path: '/configuracion',
            label: 'Usuarios y permisos',
            icon: 'settings' as IconName,
          },
        ]
      : []),
  ]);

  constructor() {
    void this.session.loadCompanies().catch(() => undefined);
    this.router.events
      .pipe(
        filter((e) => e instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.navOpen.set(false));
  }

  protected selectCompany(id: string) {
    this.session.selectCompany(id);
  }

  protected async signOut() {
    await this.session.signOut();
    await this.router.navigateByUrl('/ingresar');
  }
}
