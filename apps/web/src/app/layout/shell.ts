import {
  Component,
  computed,
  type ElementRef,
  inject,
  signal,
  viewChild,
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
import { firstSettingsPath } from '../configuracion/settings-nav';
import { SessionStore } from '../core/session.store';
import { CompanyLogo } from '../ui/company-logo';
import { Icon, type IconName } from '../ui/icon';

interface NavItem {
  path: string;
  label: string;
  icon: IconName;
}

/** App shell: SideNav (brand-deep) + top bar + routed content, per the key-page mockups. */
@Component({
  selector: 'pt-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, Icon, CompanyLogo],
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
        @if (activeCompany(); as active) {
          <button
            #trigger
            type="button"
            id="empresa-activa"
            class="company-switcher company-trigger"
            popovertarget="empresas"
            aria-haspopup="true"
            [attr.aria-expanded]="pickerOpen()"
            aria-controls="empresas"
          >
            <pt-company-logo [company]="active" [size]="32" />
            <span class="company-trigger-text">
              <span class="company-switcher-label">{{
                active.archivedAt ? 'Empresa archivada' : 'Empresa'
              }}</span>
              <span class="company-name">{{ active.legalName }}</span>
            </span>
            <pt-icon name="chevronDown" />
          </button>
          <div
            #picker
            id="empresas"
            class="company-picker"
            popover
            role="dialog"
            aria-labelledby="empresas-title"
            (toggle)="onPickerToggle($event)"
            (keydown)="onPickerKey($event)"
          >
            <p class="company-picker-title" id="empresas-title">
              Cambiar de empresa
            </p>
            <ul class="company-options">
              @for (c of companies(); track c.id) {
                <li>
                  <button
                    type="button"
                    class="company-option"
                    [attr.aria-current]="c.id === active.id ? 'true' : null"
                    (click)="pickCompany(c.id)"
                  >
                    <pt-company-logo [company]="c" [size]="36" />
                    <span class="company-option-text">
                      <span class="company-option-name">{{ c.legalName }}</span>
                      <span class="company-option-meta">{{
                        c.archivedAt
                          ? 'Archivada · solo consulta'
                          : 'RUC ' + c.ruc
                      }}</span>
                    </span>
                    @if (c.id === active.id) {
                      <pt-icon name="check" />
                    }
                  </button>
                </li>
              }
            </ul>
            @if (canManageCompanies()) {
              <a
                class="company-picker-manage"
                routerLink="/configuracion/empresas"
                (click)="closePicker()"
              >
                <pt-icon name="settings" />Administrar empresas
              </a>
            }
          </div>
        } @else {
          <div class="company-switcher">
            <span class="company-switcher-label">Empresa</span>
            <a class="company-empty" routerLink="/empresa/nueva"
              >Configura tu empresa</a
            >
          </div>
        }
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
          @if (activeCompany()?.archivedAt) {
            <div class="pt-alert pt-alert-warning archived-note" role="note">
              <pt-icon name="warning" />
              <p class="pt-alert-text">
                {{ activeCompany()?.legalName }} está archivada: puedes
                consultar sus planillas y colaboradores, pero no cambiarlos.
              </p>
            </div>
          }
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
    .archived-note {
      margin-bottom: var(--space-6);
    }
    .company-trigger {
      flex-direction: row;
      align-items: center;
      gap: var(--space-3);
      width: calc(100% - 2 * var(--space-1));
      padding: var(--space-2);
      cursor: pointer;
    }
    .company-trigger:hover,
    .company-trigger[aria-expanded='true'] {
      background: var(--nav-active);
    }
    .company-trigger > pt-icon {
      flex: none;
      margin-left: auto;
      color: var(--on-brand-deep-muted);
    }
    .company-trigger-text {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .company-name {
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
    }
    .company-trigger:focus-visible,
    .company-empty:focus-visible {
      outline: 2px solid var(--nav-accent);
      outline-offset: 2px;
    }

    /* In the top layer: placed under the trigger when it opens. */
    .company-picker {
      position: fixed;
      inset: auto;
      margin: 0;
      width: 320px;
      max-width: calc(100vw - 2 * var(--space-4));
      max-height: min(480px, calc(100vh - var(--space-8)));
      overflow-y: auto;
      padding: var(--space-2);
      border: 1px solid var(--line);
      border-radius: var(--radius-lg);
      background: var(--surface-raised);
      color: var(--ink);
      box-shadow: var(--shadow-lg);
    }
    .company-picker-title {
      margin: 0;
      padding: var(--space-2) var(--space-3) var(--space-1);
      font: var(--text-caption-strong);
      color: var(--ink-muted);
    }
    .company-options {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    .company-option {
      display: flex;
      align-items: center;
      gap: var(--space-3);
      width: 100%;
      padding: var(--space-2) var(--space-3);
      border: 0;
      border-radius: var(--radius-md);
      background: transparent;
      color: inherit;
      text-align: left;
      cursor: pointer;
    }
    .company-option:hover {
      background: var(--surface-sunken);
    }
    .company-option[aria-current='true'] {
      background: var(--primary-soft);
    }
    .company-option:focus-visible,
    .company-picker-manage:focus-visible {
      outline: 2px solid var(--focus);
      outline-offset: -2px;
    }
    .company-option > pt-icon {
      flex: none;
      margin-left: auto;
      color: var(--primary);
    }
    .company-option-text {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .company-option-name {
      font: var(--text-body-strong);
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
    }
    .company-option-meta {
      font: var(--text-caption);
      color: var(--ink-muted);
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
    }
    /* Initials stay visible on the highlighted row. */
    .company-option[aria-current='true'] pt-company-logo:not(.has-logo) {
      background: var(--surface-raised);
    }
    .company-picker-manage {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      margin-top: var(--space-2);
      padding: var(--space-3);
      border-top: 1px solid var(--line);
      border-radius: 0 0 var(--radius-md) var(--radius-md);
      color: var(--primary);
      font: var(--text-label);
      font-weight: 600;
      text-decoration: none;
    }
    .company-picker-manage:hover {
      background: var(--surface-sunken);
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
  /**
   * The selector's companies: archived ones stay out (#28), unless it is the
   * one being looked at.
   */
  protected readonly companies = computed(() => {
    const list = this.session.activeCompanies();
    const active = this.activeCompany();
    return active?.archivedAt ? [active, ...list] : list;
  });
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
    ...(firstSettingsPath((p) => this.session.can(p))
      ? [
          {
            path: '/configuracion',
            label: 'Configuración',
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

  private readonly trigger =
    viewChild<ElementRef<HTMLButtonElement>>('trigger');
  private readonly picker = viewChild<ElementRef<HTMLElement>>('picker');
  protected readonly pickerOpen = signal(false);
  protected readonly canManageCompanies = computed(() =>
    this.session.can('empresas.gestionar'),
  );

  /** Places the popover under the trigger and focuses the active company. */
  protected onPickerToggle(event: Event) {
    const open = (event as ToggleEvent).newState === 'open';
    this.pickerOpen.set(open);
    const picker = this.picker()?.nativeElement;
    const trigger = this.trigger()?.nativeElement;
    if (!open || !picker || !trigger) return;
    const r = trigger.getBoundingClientRect();
    picker.style.top = `${r.bottom + 6}px`;
    picker.style.left = `${Math.max(8, r.left)}px`;
    (
      picker.querySelector<HTMLElement>('[aria-current="true"]') ??
      picker.querySelector<HTMLElement>('.company-option')
    )?.focus();
  }

  /** Arrows, Home and End move between companies; Escape is the browser's. */
  protected onPickerKey(event: KeyboardEvent) {
    const options = [
      ...(this.picker()?.nativeElement.querySelectorAll<HTMLElement>(
        '.company-option',
      ) ?? []),
    ];
    const at = options.indexOf(document.activeElement as HTMLElement);
    const next =
      event.key === 'ArrowDown'
        ? (at + 1) % options.length
        : event.key === 'ArrowUp'
          ? (at - 1 + options.length) % options.length
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? options.length - 1
              : null;
    if (next === null || options.length === 0) return;
    event.preventDefault();
    options[next].focus();
  }

  protected pickCompany(id: string) {
    this.session.selectCompany(id);
    this.closePicker();
    this.trigger()?.nativeElement.focus();
  }

  protected closePicker() {
    this.picker()?.nativeElement.hidePopover?.();
  }

  protected async signOut() {
    await this.session.signOut();
    await this.router.navigateByUrl('/ingresar');
  }
}
