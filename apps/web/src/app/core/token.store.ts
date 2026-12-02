import { Injectable, signal } from '@angular/core';

const KEY = 'pt.session';

/**
 * Holds the bearer session token. Kept in sessionStorage (per tab, cleared
 * when the tab closes) rather than localStorage to narrow what a script
 * injection could read; the session itself expires server-side after 12 h.
 */
@Injectable({ providedIn: 'root' })
export class TokenStore {
  private readonly _token = signal<string | null>(read());
  readonly token = this._token.asReadonly();

  set(token: string | null): void {
    this._token.set(token);
    try {
      if (token) sessionStorage.setItem(KEY, token);
      else sessionStorage.removeItem(KEY);
    } catch {
      // Storage unavailable (private mode): keep the token in memory only.
    }
  }
}

function read(): string | null {
  try {
    return sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
}
