import { inject, InjectionToken } from '@angular/core';
import { createAuthClient } from 'better-auth/client';
import { twoFactorClient } from 'better-auth/client/plugins';
import { TokenStore } from './token.store';

function buildClient(tokens: TokenStore) {
  return createAuthClient({
    baseURL: window.location.origin,
    basePath: '/api/auth',
    plugins: [twoFactorClient()],
    fetchOptions: {
      auth: { type: 'Bearer', token: () => tokens.token() ?? undefined },
      onSuccess: (ctx) => {
        const token = ctx.response.headers.get('set-auth-token');
        if (token) tokens.set(token);
      },
    },
  });
}

export type AuthClient = ReturnType<typeof buildClient>;

/** Better Auth client: sign-in, sign-up, TOTP and sign-out under /api/auth. */
export const AUTH_CLIENT = new InjectionToken<AuthClient>('AUTH_CLIENT', {
  providedIn: 'root',
  factory: () => buildClient(inject(TokenStore)),
});
