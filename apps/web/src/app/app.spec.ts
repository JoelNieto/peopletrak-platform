import { TestBed } from '@angular/core/testing';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { appRoutes } from './app.routes';

describe('App shell', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideRouter(appRoutes, withComponentInputBinding())],
    });
  });

  it('opens Inicio with the first-company empty state', async () => {
    const harness = await RouterTestingHarness.create('/');
    await harness.fixture.whenStable();
    const el = harness.routeNativeElement?.ownerDocument ?? document;
    expect(el.querySelector('h1')?.textContent).toContain('Hola');
    expect(el.querySelector('.pt-empty-title')?.textContent).toContain(
      'Configura tu primera empresa',
    );
    const current = el.querySelector('.pt-navlink[aria-current="page"]');
    expect(current?.textContent?.trim()).toBe('Inicio');
  });

  it('renders section pages from route data', async () => {
    const harness = await RouterTestingHarness.create('/planillas');
    await harness.fixture.whenStable();
    const el = harness.fixture.nativeElement as HTMLElement;
    expect(el.querySelector('h1')?.textContent).toBe('Planillas');
    expect(
      el.querySelector('.pt-navlink[aria-current="page"]')?.textContent?.trim(),
    ).toBe('Planillas');
  });
});
