import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal, type Signal } from '@angular/core';

export interface LogoImage {
  /** Blob URL to show, null while loading or when it failed. */
  url: string | null;
  status: 'loading' | 'ready' | 'error';
}

const NONE: Signal<LogoImage> = signal<LogoImage>({
  url: null,
  status: 'ready',
}).asReadonly();

/**
 * Company logos for the whole app (FR-EMP-12). The API wants the session's
 * token, so an <img src> can't ask for them: each logo is fetched once,
 * kept as a blob URL and shared by the sidebar and the settings page. A new
 * version of a company's logo frees the previous one.
 */
@Injectable({ providedIn: 'root' })
export class CompanyLogos {
  private readonly http = inject(HttpClient);
  private readonly cache = new Map<
    string,
    { version: string; image: ReturnType<typeof signal<LogoImage>> }
  >();

  image(companyId: string, version: string | null): Signal<LogoImage> {
    if (!version) return NONE;
    const hit = this.cache.get(companyId);
    if (hit?.version === version) return hit.image.asReadonly();
    if (hit) this.free(hit.image());
    const image = signal<LogoImage>({ url: null, status: 'loading' });
    this.cache.set(companyId, { version, image });
    // ?v= changes with each logo, so the browser can cache each one.
    this.http
      .get(`/api/v1/companies/${companyId}/logo?v=${version}`, {
        responseType: 'blob',
      })
      .subscribe({
        next: (blob) =>
          image.set({ url: URL.createObjectURL(blob), status: 'ready' }),
        error: () => image.set({ url: null, status: 'error' }),
      });
    return image.asReadonly();
  }

  /** Forgets every logo, on sign-out. */
  clear(): void {
    for (const { image } of this.cache.values()) this.free(image());
    this.cache.clear();
  }

  private free(image: LogoImage) {
    if (image.url) URL.revokeObjectURL(image.url);
  }
}
