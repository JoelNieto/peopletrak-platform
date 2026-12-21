import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { CompanyLogos } from './company-logos';

describe('CompanyLogos', () => {
  let logos: CompanyLogos;
  let ctrl: HttpTestingController;
  const revoked: string[] = [];
  let n = 0;

  beforeEach(() => {
    revoked.length = 0;
    n = 0;
    globalThis.URL.createObjectURL = vi.fn(() => `blob:${++n}`);
    globalThis.URL.revokeObjectURL = vi.fn((u: string) => {
      revoked.push(u);
    });
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    logos = TestBed.inject(CompanyLogos);
    ctrl = TestBed.inject(HttpTestingController);
  });
  afterEach(() => ctrl.verify());

  const blob = () => new Blob([new Uint8Array([1])]);

  it('fetches each version once and shares it', () => {
    const a = logos.image('c1', 'v1');
    expect(a()).toEqual({ url: null, status: 'loading' });
    const b = logos.image('c1', 'v1');
    ctrl.expectOne('/api/v1/companies/c1/logo?v=v1').flush(blob());
    expect(a()).toEqual({ url: 'blob:1', status: 'ready' });
    expect(b()).toEqual(a());
  });

  it('frees the previous version, and everything on clear', () => {
    logos.image('c1', 'v1');
    ctrl.expectOne('/api/v1/companies/c1/logo?v=v1').flush(blob());
    const next = logos.image('c1', 'v2');
    expect(revoked).toEqual(['blob:1']);
    ctrl.expectOne('/api/v1/companies/c1/logo?v=v2').flush(blob());
    expect(next().url).toBe('blob:2');
    logos.clear();
    expect(revoked).toEqual(['blob:1', 'blob:2']);
    // After clear it loads again.
    logos.image('c1', 'v2');
    ctrl.expectOne('/api/v1/companies/c1/logo?v=v2').flush(blob());
  });

  it('has nothing to load without a version, and reports a failed load', () => {
    expect(logos.image('c1', null)()).toEqual({ url: null, status: 'ready' });
    const img = logos.image('c2', 'v1');
    ctrl
      .expectOne('/api/v1/companies/c2/logo?v=v1')
      .flush(blob(), { status: 404, statusText: 'Not Found' });
    expect(img()).toEqual({ url: null, status: 'error' });
  });
});
