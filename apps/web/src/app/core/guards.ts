import { inject } from '@angular/core';
import { type CanActivateFn, Router } from '@angular/router';
import { SessionStore } from './session.store';

/** App routes: signed in, in an organization, MFA set up where required. */
export const appGuard: CanActivateFn = async () => {
  const session = inject(SessionStore);
  const router = inject(Router);
  const me = await session.loadMe();
  if (!me) return router.createUrlTree(['/ingresar']);
  if (session.needsOrganization())
    return router.createUrlTree(['/registro/organizacion']);
  if (session.needsMfa())
    return router.createUrlTree(['/seguridad/doble-factor']);
  return true;
};

/** Sign-in and sign-up pages: skip them when already signed in. */
export const guestGuard: CanActivateFn = async () => {
  const session = inject(SessionStore);
  const router = inject(Router);
  const me = await session.loadMe();
  return me ? router.createUrlTree(['/inicio']) : true;
};

/** Signed-in steps that come before the app (organization, MFA). */
export const signedInGuard: CanActivateFn = async () => {
  const session = inject(SessionStore);
  const router = inject(Router);
  const me = await session.loadMe();
  return me ? true : router.createUrlTree(['/ingresar']);
};

/** Pages that need at least one company. */
export const companyGuard: CanActivateFn = async () => {
  const session = inject(SessionStore);
  const router = inject(Router);
  const companies = await session.loadCompanies();
  return companies.length > 0 ? true : router.createUrlTree(['/empresa/nueva']);
};

/** Pages for roles with a given permission; others go to Inicio. */
export const permissionGuard =
  (permission: string): CanActivateFn =>
  () => {
    const session = inject(SessionStore);
    return session.can(permission)
      ? true
      : inject(Router).createUrlTree(['/inicio']);
  };
