import { TestBed } from '@angular/core/testing';
import { Router, UrlTree, type CanActivateFn } from '@angular/router';
import { companyGuard } from './guards';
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
