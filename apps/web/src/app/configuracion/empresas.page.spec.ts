import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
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

  it('lists the companies with a link to each, archived ones last (FR-EMP-06, FR-EMP-13)', async () => {
    const companies = signal<Company[] | null>(null);
    const loadCompanies = vi.fn(async () => []);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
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
        cutoffDays: 0,
        logoVersion: null,
        archivedAt: '2026-12-20T10:00:00Z',
      },
      {
        id: 'c2',
        legalName: 'Servicios Sol, S.A.',
        ruc: '155600001-2-2018',
        dv: '12',
        cssEmployerNumber: '87-000-0001',
        payFrequency: 'quincenal',
        riskRate: '0.56',
        cutoffDays: 0,
        logoVersion: null,
        archivedAt: null,
      },
    ]);
    fixture.detectChanges();
    const cells = [...el.querySelectorAll('tbody td')].map(text);
    // Archived last, marked; each with its logo or initials.
    expect(cells).toEqual([
      'SSServicios Sol, S.A.',
      '155600001-2-2018 DV 12',
      '87-000-0001',
      'Quincenal',
      '0.56%',
      'CLComercial Las Brisas, S.A.Archivada',
      '155678912-2-2019 DV 45',
      '87-654-3210',
      'Mensual',
      '2.10%',
    ]);
    const rows = el.querySelectorAll('tbody tr');
    expect(rows[1].classList.contains('archived')).toBe(true);
    expect(query(rows[1], 'a').getAttribute('href')).toBe(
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
