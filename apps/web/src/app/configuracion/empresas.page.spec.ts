import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { query } from '../../testing/dom';
import type { Company } from '../core/api.types';
import { SessionStore } from '../core/session.store';
import { EmpresasPage } from './empresas.page';
import { firstSettingsPath } from './settings-nav';

describe('EmpresasPage', () => {
  const text = (el: Element) =>
    el.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  it('lists the companies with a link to each, after reloading them (FR-EMP-06)', async () => {
    const companies = signal<Company[] | null>(null);
    const loadCompanies = vi.fn(async () => []);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: SessionStore,
          useValue: { companies, loadCompanies, can: () => true },
        },
      ],
    });
    const fixture = TestBed.createComponent(EmpresasPage);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(loadCompanies).toHaveBeenCalledWith(true);
    expect(text(query(el, '[aria-busy]'))).toBe('Cargando empresas…');

    companies.set([
      {
        id: 'c1',
        legalName: 'Comercial Las Brisas, S.A.',
        ruc: '155678912-2-2019',
        dv: '45',
        cssEmployerNumber: '87-654-3210',
        payFrequency: 'mensual',
        riskRate: '2.10',
      },
    ]);
    fixture.detectChanges();
    const cells = [...el.querySelectorAll('tbody td')].map(text);
    expect(cells).toEqual([
      'Comercial Las Brisas, S.A.',
      '155678912-2-2019 DV 45',
      '87-654-3210',
      'Mensual',
      '2.10%',
    ]);
    expect(query(el, 'tbody a').getAttribute('href')).toBe(
      '/configuracion/empresas/c1',
    );
    expect(query(el, 'a.pt-btn-primary').getAttribute('href')).toBe(
      '/empresa/nueva',
    );
  });
});

describe('firstSettingsPath', () => {
  it('leads «Configuración» to the first section the member can open', () => {
    const only =
      (...perms: string[]) =>
      (p: string) =>
        perms.includes(p);
    expect(
      firstSettingsPath(only('empresas.gestionar', 'usuarios.gestionar')),
    ).toBe('/configuracion/empresas');
    expect(firstSettingsPath(only('usuarios.gestionar'))).toBe(
      '/configuracion/usuarios',
    );
    expect(firstSettingsPath(only('reportes.ver'))).toBeNull();
  });
});
