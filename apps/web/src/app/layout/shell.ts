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
  template: `
    <a class="pt-skip-link" href="#contenido">Saltar al contenido</a>
    <div class="shell">
      <nav
        class="pt-sidenav"
        [class.open]="navOpen()"
        id="navegacion"
        aria-label="Principal"
      >
        <a class="pt-sidenav-brand" routerLink="/inicio">
          <img
            src="brand/peopletrak-mark-reversed.svg"
            alt=""
            width="28"
            height="28"
          />Peopletrak
        </a>
        <div class="company-switcher">
          @if (companies().length > 0) {
            <label class="company-switcher-label" for="empresa-activa"
              >Empresa</label
            >
            <select
              id="empresa-activa"
              class="company-select"
              (change)="selectCompany($any($event.target).value)"
            >
              @for (c of companies(); track c.id) {
                <option
                  [value]="c.id"
                  [selected]="c.id === activeCompany()?.id"
                >
                  {{ c.legalName }}
                </option>
              }
            </select>
            <pt-icon name="chevronDown" />
          } @else {
            <span class="company-switcher-label">Empresa</span>
            <a class="company-empty" routerLink="/empresa/nueva"
              >Configura tu empresa</a
            >
          }
        </div>
        @for (item of main; track item.path) {
          <a
            class="pt-navlink"
            [routerLink]="item.path"
            routerLinkActive
            #rla="routerLinkActive"
            [attr.aria-current]="rla.isActive ? 'page' : null"
          >
            <pt-icon [name]="item.icon" />{{ item.label }}
          </a>
        }
        <div class="pt-sidenav-label">Empresa</div>
        @for (item of company(); track item.path) {
          <a
            class="pt-navlink"
            [routerLink]="item.path"
            routerLinkActive
            #rla="routerLinkActive"
            [attr.aria-current]="rla.isActive ? 'page' : null"
          >
            <pt-icon [name]="item.icon" />{{ item.label }}
          </a>
        }
        <div class="sidenav-user">
          @if (me(); as m) {
            <span class="avatar" aria-hidden="true">{{ initials() }}</span>
            <span class="user-text">
              <span class="user-name">{{ m.user.name }}</span>
              <span class="user-role">{{ roleLabel() }}</span>
            </span>
          }
          <button
            type="button"
            class="pt-icon-btn sign-out"
            aria-label="Cerrar sesión"
            title="Cerrar sesión"
            (click)="signOut()"
          >
            <pt-icon name="logout" />
          </button>
        </div>
      </nav>
      @if (navOpen()) {
        <button
          type="button"
          class="nav-backdrop"
          aria-label="Cerrar menú"
          (click)="navOpen.set(false)"
        ></button>
      }

      <div class="content">
        <header class="topbar">
          <button
            type="button"
            class="pt-icon-btn menu-btn"
            aria-label="Menú"
            aria-controls="navegacion"
            [attr.aria-expanded]="navOpen()"
            (click)="navOpen.set(!navOpen())"
          >
            <pt-icon name="menu" />
          </button>
          <span class="topbar-brand">
            <img
              src="brand/peopletrak-mark.svg"
              alt=""
              width="24"
              height="24"
            />Peopletrak
          </span>
        </header>
        <main id="contenido" tabindex="-1">
          <router-outlet />
        </main>
      </div>
    </div>
  `,
  host: { '(keydown.escape)': 'navOpen.set(false)' },
  styles: `
    :host {
      display: block;
      min-height: 100vh;
      background: var(--surface);
    }

    .shell {
      display: flex;
      min-height: 100vh;
    }

    .pt-sidenav {
      flex: none;
      position: sticky;
      top: 0;
      height: 100vh;
      overflow-y: auto;
    }

    .company-switcher {
      position: relative;
      display: flex;
      flex-direction: column;
      margin: 0 var(--space-1) var(--space-3);
      padding: var(--space-2) var(--space-3);
      border: 1px solid var(--nav-border);
      border-radius: var(--radius-md);
      background: var(--nav-hover);
      color: var(--on-brand-deep);
      font: var(--text-label);
      font-weight: 500;
      text-align: left;
    }
    .company-switcher-label {
      display: block;
      color: var(--on-brand-deep-muted);
      font: var(--text-caption);
    }
    .company-switcher > pt-icon {
      position: absolute;
      right: 12px;
      bottom: 10px;
      pointer-events: none;
    }
    .company-select {
      appearance: none;
      width: 100%;
      padding: 0 24px 0 0;
      border: 0;
      background: transparent;
      color: var(--on-brand-deep);
      font: var(--text-label);
      font-weight: 500;
      cursor: pointer;
      text-overflow: ellipsis;
    }
    .company-select option {
      color: var(--ink);
      background: var(--surface-raised);
    }
    .company-select:focus-visible,
    .company-empty:focus-visible {
      outline: 2px solid var(--nav-accent);
      outline-offset: 2px;
    }
    .company-empty {
      color: var(--on-brand-deep);
      font-weight: 600;
    }
    /* Signed-in user and sign-out, pinned to the bottom of the sidebar. */
    .sidenav-user {
      display: flex;
      align-items: center;
      gap: var(--space-3);
      margin-top: auto;
      padding: var(--space-4) var(--space-1) 0 var(--space-3);
      border-top: 1px solid var(--nav-border);
    }
    .avatar {
      flex: none;
      width: 32px;
      height: 32px;
      border-radius: 50%;
      background: var(--nav-active);
      color: var(--on-brand-deep);
      display: flex;
      align-items: center;
      justify-content: center;
      font: var(--text-caption-strong);
    }
    .user-text {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
    }
    .user-name,
    .user-role {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .user-name {
      font: var(--text-small);
      font-weight: 500;
      color: var(--on-brand-deep);
    }
    .user-role {
      font: var(--text-caption);
      color: var(--on-brand-deep-muted);
    }
    .sign-out {
      margin-left: auto;
      color: var(--on-brand-deep-muted);
    }
    .sign-out:hover {
      background: var(--nav-hover);
      color: var(--on-brand-deep);
    }
    .sign-out:focus-visible {
      box-shadow: 0 0 0 2px var(--nav-accent);
    }

    .content {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
    }

    /* The top bar exists only on small screens: menu button and logo. */
    .topbar {
      display: none;
      align-items: center;
      gap: var(--space-3);
    }
    .topbar-brand {
      align-items: center;
      gap: var(--space-2);
      font: var(--text-wordmark);
      letter-spacing: -0.02em;
      color: var(--secondary);
    }

    main {
      flex: 1;
      padding: var(--space-8) var(--space-10) var(--space-12);
      outline: none;
    }

    .pt-skip-link {
      position: absolute;
      left: var(--space-4);
      top: -100px;
      z-index: 100;
      padding: var(--space-2) var(--space-4);
      border-radius: var(--radius-md);
      background: var(--surface-raised);
      color: var(--primary);
      box-shadow: var(--shadow-md);
    }
    .pt-skip-link:focus {
      top: var(--space-4);
    }

    .nav-backdrop {
      display: none;
    }

    @media (max-width: 960px) {
      .nav-backdrop {
        display: block;
        position: fixed;
        inset: 0;
        z-index: 40;
        border: 0;
        background: var(--scrim);
      }
      /* Closed, the nav sits off screen with no shadow: a shadow would bleed into the page. */
      .pt-sidenav {
        position: fixed;
        inset: 0 auto 0 0;
        z-index: 50;
        transform: translateX(-100%);
        visibility: hidden;
        transition:
          transform 300ms ease-in,
          visibility 0s linear 300ms;
      }
      .pt-sidenav.open {
        transform: none;
        visibility: visible;
        box-shadow: var(--shadow-lg);
        transition:
          transform 300ms ease-out,
          visibility 0s;
      }
      .topbar {
        display: flex;
        padding: var(--space-4) var(--space-4) 0;
      }
      .topbar-brand {
        display: inline-flex;
      }
      main {
        padding: var(--space-4) var(--space-4) var(--space-10);
      }
    }

    @media (prefers-reduced-motion: reduce) {
      .pt-sidenav {
        transition: none;
      }
    }
  `,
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
