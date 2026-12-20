import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { query } from '../../testing/dom';
import type { OrganizationDetail } from '../core/api.types';
import { SessionStore } from '../core/session.store';
import { OrganizacionPage } from './organizacion.page';

const URL = '/api/v1/organization';
const ORG: OrganizationDetail = {
  id: 'o1',
  name: 'Grupo Las Brisas',
  companyCount: 2,
  memberCount: 3,
  createdAt: '2026-12-03T15:00:00Z',
};

describe('OrganizacionPage', () => {
  let ctrl: HttpTestingController;
  const loadMe = vi.fn(async () => null);

  async function open() {
    loadMe.mockClear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: SessionStore, useValue: { loadMe, can: () => true } },
      ],
    });
    ctrl = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(OrganizacionPage);
    const el = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    fixture.detectChanges();
    ctrl.expectOne(URL).flush({ data: ORG });
    await settle();
    const input = query<HTMLInputElement>(el, '#orgName');
    const type = (v: string) => {
      input.value = v;
      input.dispatchEvent(new Event('input'));
    };
    const submit = () => query(el, 'form').dispatchEvent(new Event('submit'));
    return { el, settle, input, type, submit };
  }
  afterEach(() => ctrl.verify());

  const text = (el: Element) =>
    el.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  it('shows the name and the size of the organization (FR-ORG-01)', async () => {
    const { el, input } = await open();
    expect(input.value).toBe('Grupo Las Brisas');
    expect(text(query(el, '.facts'))).toBe(
      'Empresas2Usuarios3Creada el3 dic 2026',
    );
  });

  it('renames it, and refreshes the session so every page shows it (FR-ORG-02)', async () => {
    const { el, settle, type, submit } = await open();
    type('  Grupo Brisas Panamá ');
    submit();
    await Promise.resolve();
    const req = ctrl.expectOne({ method: 'PATCH', url: URL });
    expect(req.request.body).toEqual({ name: 'Grupo Brisas Panamá' });
    req.flush({ data: { ...ORG, name: 'Grupo Brisas Panamá' } });
    await new Promise((r) => setTimeout(r));
    await Promise.resolve();
    ctrl
      .expectOne(URL)
      .flush({ data: { ...ORG, name: 'Grupo Brisas Panamá' } });
    await settle();
    expect(text(query(el, '[role="status"]'))).toBe(
      'Guardamos el nombre de la organización.',
    );
    expect(loadMe).toHaveBeenCalledWith(true);
  });

  it('asks for a name before sending, and shows the API refusal', async () => {
    const { el, settle, type, submit } = await open();
    type(' a ');
    submit();
    await settle();
    expect(text(query(el, '#orgName-error'))).toBe(
      'Escribe el nombre de la organización.',
    );
    ctrl.expectNone({ method: 'PATCH', url: URL });

    type('Grupo X');
    submit();
    await Promise.resolve();
    ctrl
      .expectOne({ method: 'PATCH', url: URL })
      .flush(
        { code: 'FORBIDDEN', message: 'No tienes permiso para esto.' },
        { status: 403, statusText: 'Forbidden' },
      );
    await new Promise((r) => setTimeout(r));
    await settle();
    expect(text(query(el, '#orgName-error'))).toBe(
      'No tienes permiso para esto.',
    );
  });
});
