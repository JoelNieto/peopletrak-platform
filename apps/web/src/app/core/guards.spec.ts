import { TestBed } from '@angular/core/testing';
import { Router, UrlTree, type CanActivateFn } from '@angular/router';
import {
  appGuard,
  companyGuard,
  guestGuard,
  permissionGuard,
  signedInGuard,
} from './guards';
import { SessionStore } from './session.store';

describe('companyGuard', () => {
  function run(companies: unknown[]) {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: SessionStore,
          useValue: { loadCompanies: async () => companies },
        },
      ],
    });
    return TestBed.runInInjectionContext(() =>
      (companyGuard as CanActivateFn)(null as never, null as never),
    ) as Promise<boolean | UrlTree>;
  }

  it('redirects to /empresa/nueva when there are no companies', async () => {
    const result = await run([]);
    expect(result).toBeInstanceOf(UrlTree);
    expect(TestBed.inject(Router).serializeUrl(result as UrlTree)).toBe(
      '/empresa/nueva',
    );
  });

  it('lets the route through when there is a company', async () => {
    expect(await run([{ id: 'c1' }])).toBe(true);
  });
});

describe('appGuard / guestGuard / signedInGuard / permissionGuard', () => {
  function run(guard: CanActivateFn, session: object) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [{ provide: SessionStore, useValue: session }],
    });
    return TestBed.runInInjectionContext(() =>
      guard(null as never, null as never),
    ) as Promise<boolean | UrlTree> | boolean | UrlTree;
  }
  const url = async (r: Promise<boolean | UrlTree> | boolean | UrlTree) =>
    TestBed.inject(Router).serializeUrl((await r) as UrlTree);
  const ready = {
    loadMe: async () => ({}),
    needsOrganization: () => false,
    needsMfa: () => false,
  };

  it('appGuard sends anonymous users to /ingresar', async () => {
    expect(
      await url(run(appGuard, { ...ready, loadMe: async () => null })),
    ).toBe('/ingresar');
  });

  it('appGuard sends users without organization to /registro/organizacion', async () => {
    expect(
      await url(run(appGuard, { ...ready, needsOrganization: () => true })),
    ).toBe('/registro/organizacion');
  });

  it('appGuard sends administrators without 2FA to /seguridad/doble-factor', async () => {
    expect(await url(run(appGuard, { ...ready, needsMfa: () => true }))).toBe(
      '/seguridad/doble-factor',
    );
  });

  it('appGuard lets a complete session through', async () => {
    expect(await run(appGuard, ready)).toBe(true);
  });

  it('guestGuard skips sign-in pages when already signed in', async () => {
    expect(await url(run(guestGuard, ready))).toBe('/inicio');
  });

  it('guestGuard lets anonymous users through', async () => {
    expect(await run(guestGuard, { loadMe: async () => null })).toBe(true);
  });

  it('signedInGuard requires a session', async () => {
    expect(await run(signedInGuard, ready)).toBe(true);
    expect(await url(run(signedInGuard, { loadMe: async () => null }))).toBe(
      '/ingresar',
    );
  });

  it('permissionGuard allows holders and sends others to /inicio', async () => {
    const can = vi.fn((p: string) => p === 'usuarios.gestionar');
    expect(await run(permissionGuard('usuarios.gestionar'), { can })).toBe(
      true,
    );
    expect(await url(run(permissionGuard('salarios.ver'), { can }))).toBe(
      '/inicio',
    );
  });
});
