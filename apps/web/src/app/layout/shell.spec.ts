import { query } from '../../testing/dom';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import type { Company, Me, Membership } from '../core/api.types';
import { SessionStore } from '../core/session.store';
import { Shell } from './shell';

const co = (id: string, legalName: string) => ({ id, legalName }) as Company;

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

  it('shows the company selector with the active company selected', async () => {
    const { el } = await open({
      list: [co('a', 'Comercial Brisas'), co('b', 'Servicios Sol')],
    });
    const options = el.querySelectorAll<HTMLOptionElement>(
      '#empresa-activa option',
    );
    expect([...options].map((o) => o.textContent?.trim())).toEqual([
      'Comercial Brisas',
      'Servicios Sol',
    ]);
    expect(options[0].selected).toBe(true);
  });

  it('remembers the choice through the session store when changed', async () => {
    const { el } = await open({
      list: [co('a', 'Comercial Brisas'), co('b', 'Servicios Sol')],
    });
    const select = query<HTMLSelectElement>(el, '#empresa-activa');
    select.value = 'b';
    select.dispatchEvent(new Event('change'));
    expect(session.selectCompany).toHaveBeenCalledWith('b');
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
