import {
  HttpErrorResponse,
  type HttpInterceptorFn,
} from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { SessionStore } from './session.store';
import { TokenStore } from './token.store';

/**
 * Adds the bearer token and active organization to /api/v1 calls, and sends
 * the user where they need to go on 401 (sign in again) or MFA_REQUIRED.
 */
export const apiInterceptor: HttpInterceptorFn = (req, next) => {
  if (!req.url.startsWith('/api/v1/')) return next(req);
  const tokens = inject(TokenStore);
  const session = inject(SessionStore);
  const router = inject(Router);

  const headers: Record<string, string> = {};
  const token = tokens.token();
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const org = session.membership()?.organizationId;
  if (org) headers['X-Organization-Id'] = org;

  return next(req.clone({ setHeaders: headers })).pipe(
    catchError((err: unknown) => {
      if (err instanceof HttpErrorResponse) {
        if (err.status === 401 && !req.url.endsWith('/me')) {
          session.clear();
          void router.navigate(['/ingresar'], { queryParams: { vencida: 1 } });
        } else if (err.status === 403 && err.error?.code === 'MFA_REQUIRED') {
          void router.navigate(['/seguridad/doble-factor']);
        }
      }
      return throwError(() => err);
    }),
  );
};
