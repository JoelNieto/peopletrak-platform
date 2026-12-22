import { query } from '../../testing/dom';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import type { Company, Me, Membership } from '../core/api.types';
import { SessionStore } from '../core/session.store';
import { Shell } from './shell';

const co = (id: string, legalName: string, logoVersion: string | null = null) =>
  ({ id, legalName, ruc: `RUC-${id}`, logoVersion }) as Company;

describe('Shell', () => {
  const companies = signal<Company[] | null>([]);
  const activeCompany = signal<Company | null>(null);
  const me = signal<Me | null>(null);
  const membership = signal<Membership | null>(null);
  let permissions: string[] = [];
  const session = {
    me,
    membership,
    companies,
    activeCompanies: computed(() =>
      (companies() ?? []).filter((c) => !c.archivedAt),
    ),
    activeCompany,
    can: (p: string) => permissions.includes(p),
    loadCompanies: vi.fn(),
    selectCompany: vi.fn(),
    signOut: vi.fn(),
  };

  async function open(opts: { perms?: string[]; list?: Company[] } = {}) {
    permissions = opts.perms ?? [];
    companies.set(opts.list ?? []);
    activeCompany.set(opts.list?.[0] ?? null);
    me.set({
      user: {
        id: 'u',
        name: 'joel  nieto perez',
        email: 'j@x.com',
        twoFactorEnabled: true,
      },
      memberships: [],
    });
    membership.set({
      organizationId: 'o',
      organizationName: 'Grupo Las Brisas',
      role: 'admin_org',
      companyIds: null,
      permissions,
    });
    session.loadCompanies.mockReset().mockResolvedValue([]);
    session.selectCompany.mockReset();
    session.signOut.mockReset().mockResolvedValue(undefined);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: SessionStore, useValue: session },
      ],
    });
    const fixture = TestBed.createComponent(Shell);
    fixture.detectChanges();
    await fixture.whenStable();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('loads the companies on start', async () => {
    await open();
    expect(session.loadCompanies).toHaveBeenCalled();
  });

  const text = (e: Element | null) =>
    e?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  /** jsdom has no popover: the browser fires «toggle» when it opens. */
  const toggle = (el: HTMLElement, newState: 'open' | 'closed') =>
    query(el, '#empresas').dispatchEvent(
      Object.assign(new Event('toggle'), { newState }),
    );

  it('shows the active company, with its logo, as the popover trigger', async () => {
    globalThis.URL.createObjectURL = vi.fn(() => 'blob:brisas');
    const { fixture, el } = await open({
      list: [co('a', 'Comercial Brisas, S.A.', 'v1'), co('b', 'Servicios Sol')],
    });
    TestBed.inject(HttpTestingController)
      .expectOne('/api/v1/companies/a/logo?v=v1')
      .flush(new Blob([new Uint8Array([1])]));
    fixture.detectChanges();
    const trigger = query<HTMLButtonElement>(el, '#empresa-activa');
    expect(text(query(trigger, '.company-name'))).toBe(
      'Comercial Brisas, S.A.',
    );
    expect(trigger.getAttribute('popovertarget')).toBe('empresas');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(query(trigger, 'img').getAttribute('src')).toBe('blob:brisas');
    // Without a logo, the initials.
    const options = [...el.querySelectorAll('.company-option')];
    expect(options.map((o) => text(o))).toEqual([
      // jsdom joins adjacent elements' text without spaces.
      'Comercial Brisas, S.A.RUC RUC-a',
      'SSServicios SolRUC RUC-b',
    ]);
    expect(options[0].getAttribute('aria-current')).toBe('true');
    expect(options[1].getAttribute('aria-current')).toBeNull();
  });

  it('focuses the active company on open and moves with the arrows', async () => {
    const { fixture, el } = await open({
      list: [co('a', 'Brisas'), co('b', 'Sol'), co('c', 'Mar')],
    });
    activeCompany.set(co('b', 'Sol'));
    fixture.detectChanges();
    toggle(el, 'open');
    fixture.detectChanges();
    expect(query(el, '#empresa-activa').getAttribute('aria-expanded')).toBe(
      'true',
    );
    const name = () =>
      text(
        document.activeElement?.querySelector('.company-option-name') ?? null,
      );
    expect(name()).toBe('Sol');
    const key = (k: string) =>
      document.activeElement?.dispatchEvent(
        new KeyboardEvent('keydown', { key: k, bubbles: true }),
      );
    key('ArrowDown');
    expect(name()).toBe('Mar');
    key('ArrowDown');
    expect(name()).toBe('Brisas');
    key('ArrowUp');
    expect(name()).toBe('Mar');
    key('Home');
    expect(name()).toBe('Brisas');
    key('End');
    expect(name()).toBe('Mar');
    key('Tab');
    expect(name()).toBe('Mar');

    toggle(el, 'closed');
    fixture.detectChanges();
    expect(query(el, '#empresa-activa').getAttribute('aria-expanded')).toBe(
      'false',
    );
  });

  it('switches company from the popover, closes it and returns focus', async () => {
    const { el } = await open({
      perms: ['empresas.gestionar'],
      list: [co('a', 'Comercial Brisas'), co('b', 'Servicios Sol')],
    });
    const picker = query<HTMLElement>(el, '#empresas');
    picker.hidePopover = vi.fn();
    query<HTMLButtonElement>(el, '.company-option:not([aria-current])').click();
    expect(session.selectCompany).toHaveBeenCalledWith('b');
    expect(picker.hidePopover).toHaveBeenCalled();
    expect(document.activeElement?.id).toBe('empresa-activa');

    const manage = query<HTMLAnchorElement>(el, '.company-picker-manage');
    expect(text(manage)).toBe('Administrar empresas');
    expect(manage.getAttribute('href')).toBe('/configuracion/empresas');
  });

  it('leaves archived companies out, unless it is the one being looked at (#28)', async () => {
    const old = { ...co('a', 'Brisas'), archivedAt: '2026-12-20T10:00:00Z' };
    const { fixture, el } = await open({ list: [old, co('b', 'Sol')] });
    activeCompany.set(co('b', 'Sol'));
    fixture.detectChanges();
    const names = () =>
      [...el.querySelectorAll('.company-option-name')].map((n) => text(n));
    expect(names()).toEqual(['Sol']);
    expect(el.querySelector('.archived-note')).toBeNull();

    activeCompany.set(old);
    fixture.detectChanges();
    expect(names()).toEqual(['Brisas', 'Sol']);
    expect(text(query(el, '#empresa-activa .company-switcher-label'))).toBe(
      'Empresa archivada',
    );
    expect(text(query(el, '.company-option-meta'))).toBe(
      'Archivada · solo consulta',
    );
    expect(text(query(el, '.archived-note'))).toBe(
      'Brisas está archivada: puedes consultar sus planillas y colaboradores, pero no cambiarlos.',
    );
  });

  it('offers to manage companies only to who can', async () => {
    const { el } = await open({ list: [co('a', 'Brisas')] });
    expect(el.querySelector('.company-picker-manage')).toBeNull();
  });

  it('invites to configure a company when there are none', async () => {
    const { el } = await open();
    expect(el.querySelector('#empresa-activa')).toBeNull();
    const link = query<HTMLAnchorElement>(el, '.company-empty');
    expect(link.textContent).toContain('Configura tu empresa');
    expect(link.getAttribute('href')).toBe('/empresa/nueva');
  });

  it('shows «Configuración» only with a settings permission', async () => {
    const without = await open({
      perms: ['colaboradores.ver', 'empresas.ver'],
    });
    expect(without.el.textContent).toContain('Reportes');
    expect(without.el.textContent).not.toContain('Configuración');
    for (const perm of [
      'usuarios.gestionar',
      'empresas.gestionar',
      'organizacion.gestionar',
    ]) {
      TestBed.resetTestingModule();
      const withPerm = await open({ perms: [perm] });
      const link = [...withPerm.el.querySelectorAll('a')].find((a) =>
        a.textContent?.includes('Configuración'),
      );
      expect(link?.getAttribute('href')).toBe('/configuracion');
    }
  });

  it('shows initials and role of the user', async () => {
    const { el } = await open();
    expect(el.querySelector('.avatar')?.textContent).toBe('JN');
    expect(el.querySelector('.user-role')?.textContent?.trim()).toBe(
      'Administrador',
    );
  });

  it('signs out and goes to /ingresar', async () => {
    const { el, fixture } = await open();
    const navigate = vi
      .spyOn(TestBed.inject(Router), 'navigateByUrl')
      .mockResolvedValue(true);
    query<HTMLButtonElement>(el, '[aria-label="Cerrar sesión"]').click();
    await fixture.whenStable();
    expect(session.signOut).toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith('/ingresar');
  });

  it('opens the menu on small screens and closes it with Escape', async () => {
    const { el, fixture } = await open();
    const nav = query(el, 'nav');
    query<HTMLButtonElement>(el, '[aria-label="Menú"]').click();
    fixture.detectChanges();
    expect(nav.classList.contains('open')).toBe(true);
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(nav.classList.contains('open')).toBe(false);
  });
});
