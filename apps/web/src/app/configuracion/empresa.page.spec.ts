import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { button, query } from '../../testing/dom';
import type { CompanyDetail } from '../core/api.types';
import { SessionStore } from '../core/session.store';
import { EmpresaPage } from './empresa.page';

const URL = '/api/v1/companies/c1';

function company(over: Partial<CompanyDetail> = {}): CompanyDetail {
  return {
    id: 'c1',
    legalName: 'Comercial Las Brisas, S.A.',
    ruc: '155678912-2-2019',
    dv: '45',
    cssEmployerNumber: '87-654-3210',
    payFrequency: 'quincenal',
    riskRate: '0.98',
    cutoffDays: 2,
    economicActivity: 'Servicios',
    address: 'Vía España',
    phone: null,
    contactEmail: 'rrhh@brisas.test',
    bankCode: 'BANCO_GENERAL',
    bankAccountType: 'corriente',
    bankAccount: '•••4567',
    activeEmployeeCount: 1,
    payrollRunCount: 0,
    approvedRunCount: 0,
    unpaidRunCount: 0,
    logoVersion: null,
    archivedAt: null,
    logoUploads: true,
    createdAt: '2026-12-01T10:00:00Z',
    updatedAt: '2026-12-01T10:00:00Z',
    ...over,
  };
}

describe('EmpresaPage', () => {
  let ctrl: HttpTestingController;
  const loadCompanies = vi.fn(async () => []);
  const selectCompany = vi.fn();
  const activeCompany = signal<{ id: string } | null>(null);
  const activeCompanies = signal<{ id: string }[]>([]);

  async function open(
    detail: CompanyDetail,
    inputs: Record<string, string> = {},
  ) {
    loadCompanies.mockClear();
    selectCompany.mockClear();
    activeCompany.set(null);
    activeCompanies.set([]);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: SessionStore,
          useValue: {
            loadCompanies,
            selectCompany,
            activeCompany,
            activeCompanies,
            can: () => true,
          },
        },
      ],
    });
    ctrl = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(EmpresaPage);
    fixture.componentRef.setInput('id', 'c1');
    for (const [k, v] of Object.entries(inputs))
      fixture.componentRef.setInput(k, v);
    const el = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    fixture.detectChanges();
    ctrl.expectOne(URL).flush({ data: detail });
    await settle();
    const value = (id: string) =>
      query<HTMLInputElement | HTMLSelectElement>(el, `#${id}`).value;
    const type = (id: string, v: string) => {
      const input = query<HTMLInputElement>(el, `#${id}`);
      input.value = v;
      input.dispatchEvent(new Event('input'));
    };
    const submit = () => query(el, 'form').dispatchEvent(new Event('submit'));
    return { el, settle, value, type, submit };
  }
  afterEach(() => ctrl.verify());

  const text = (el: Element) =>
    el.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  it('fills the form with the stored data, the account only masked (FR-EMP-06)', async () => {
    const { el, value } = await open(company());
    expect(text(query(el, 'h1'))).toBe('Comercial Las Brisas, S.A.');
    expect(text(query(el, '.pt-page-subtitle'))).toBe(
      '1 colaborador activo · 0 planillas',
    );
    expect(value('legalName')).toBe('Comercial Las Brisas, S.A.');
    expect(value('phone')).toBe('');
    expect(value('bankCode')).toBe('BANCO_GENERAL');
    expect(value('bankAccount')).toBe('');
    expect(text(query(el, '#bankAccount-hint'))).toBe(
      'Cuenta actual •••4567. Déjalo vacío para conservarla.',
    );
    expect(text(query(el, 'label[for="bankAccount"]'))).toBe(
      'Nuevo número de cuenta',
    );
    expect(query<HTMLInputElement>(el, 'input[value="mensual"]').disabled).toBe(
      false,
    );
  });

  it('fixes the pay frequency once there are runs, and keeps an unlisted activity (FR-EMP-08)', async () => {
    const { el, value } = await open(
      company({ payrollRunCount: 2, economicActivity: 'Pesca' }),
    );
    expect(query<HTMLInputElement>(el, 'input[value="mensual"]').disabled).toBe(
      true,
    );
    expect(text(query(el, '#frequency-hint'))).toBe(
      'No se puede cambiar: la empresa ya tiene planillas.',
    );
    expect(value('economicActivity')).toBe('Pesca');
  });

  it('fixes the RUC and DV once a run is approved (FR-EMP-10)', async () => {
    const { el } = await open(
      company({ payrollRunCount: 1, approvedRunCount: 1 }),
    );
    expect(query<HTMLInputElement>(el, '#ruc').disabled).toBe(true);
    expect(query<HTMLInputElement>(el, '#dv').disabled).toBe(true);
    expect(query(el, '#dv').getAttribute('aria-describedby')).toBe('ruc-hint');
    expect(text(query(el, '#ruc-hint'))).toBe(
      'No se puede cambiar: la empresa ya tiene planillas aprobadas.',
    );
  });

  it('saves every field and reloads the company and the selector (FR-EMP-07)', async () => {
    const { el, settle, type, submit } = await open(
      company({ payrollRunCount: 1 }),
    );
    type('legalName', 'Brisas Panamá, S.A.');
    type('riskRate', '2.10 %');
    submit();
    await Promise.resolve();
    const req = ctrl.expectOne({ method: 'PATCH', url: URL });
    // A fixed frequency still goes, so the API sees it unchanged.
    expect(req.request.body).toMatchObject({
      legalName: 'Brisas Panamá, S.A.',
      riskRate: '2.10',
      payFrequency: 'quincenal',
      cutoffDays: '2',
      phone: '',
      bankAccount: '',
    });
    req.flush({ data: company() });
    await new Promise((r) => setTimeout(r));
    await Promise.resolve();
    ctrl
      .expectOne(URL)
      .flush({ data: company({ legalName: 'Brisas Panamá, S.A.' }) });
    await settle();
    expect(text(query(el, '[role="status"]'))).toBe('Guardamos los cambios.');
    expect(text(query(el, 'h1'))).toBe('Brisas Panamá, S.A.');
    expect(loadCompanies).toHaveBeenCalledWith(true);
  });

  it('shows the API errors next to each field, and discards changes', async () => {
    const { el, settle, value, type, submit } = await open(company(), {
      creada: '1',
    });
    expect(text(query(el, '[role="status"]'))).toContain('Creamos la empresa.');
    type('ruc', '155600001-2-2018');
    submit();
    await Promise.resolve();
    ctrl.expectOne({ method: 'PATCH', url: URL }).flush(
      {
        code: 'COMPANY_EXISTS',
        message: 'Ya registraste una empresa con ese RUC.',
        fields: { ruc: 'Ya existe una empresa con este RUC.' },
      },
      { status: 409, statusText: 'Conflict' },
    );
    await new Promise((r) => setTimeout(r));
    await settle();
    expect(text(query(el, '[role="alert"]'))).toBe(
      'Ya registraste una empresa con ese RUC.',
    );
    expect(text(query(el, '#ruc-error'))).toBe(
      'Ya existe una empresa con este RUC.',
    );

    button(el, 'Descartar cambios').click();
    await settle();
    expect(value('ruc')).toBe('155678912-2-2019');
    expect(el.querySelector('#ruc-error')).toBeNull();
  });

  it('says so when the company is not reachable', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: SessionStore, useValue: { loadCompanies, can: () => true } },
      ],
    });
    ctrl = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(EmpresaPage);
    fixture.componentRef.setInput('id', 'c1');
    fixture.detectChanges();
    ctrl
      .expectOne(URL)
      .flush({ code: 'COMPANY_NOT_FOUND' }, { status: 404, statusText: 'NF' });
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(text(query(el, '[role="alert"]'))).toBe(
      'No encontramos esa empresa en tu organización.',
    );
  });

  it('saves the logo on its own, keeping what was typed in the form (FR-EMP-12)', async () => {
    const { el, settle, value, type } = await open(company());
    type('phone', '+507 300-1000');
    const file = new File([new Uint8Array([0x89, 0x50])], 'logo.png', {
      type: 'image/png',
    });
    const picker = query<HTMLInputElement>(el, 'input[type="file"]');
    Object.defineProperty(picker, 'files', { value: [file] });
    picker.dispatchEvent(new Event('change'));
    const req = ctrl.expectOne(`${URL}/logo`);
    expect(req.request.method).toBe('POST');
    req.flush({ data: company({ logoVersion: 'v1' }) });
    await settle();
    ctrl
      .expectOne(`${URL}/logo?v=v1`)
      .flush(new Blob([new Uint8Array([0x89, 0x50])], { type: 'image/png' }));
    await settle();
    expect(text(query(el, '[role="status"]'))).toBe('Guardamos el logo.');
    expect(value('phone')).toBe('+507 300-1000');
    expect(button(el, 'Cambiar logo')).toBeTruthy();
  });

  const dialogOf = (el: HTMLElement) => {
    const dialog = query<HTMLDialogElement>(el, 'dialog');
    dialog.showModal = () => dialog.setAttribute('open', '');
    dialog.close = () => dialog.removeAttribute('open');
    return dialog;
  };
  const flushTicks = async () => {
    await new Promise((r) => setTimeout(r));
    await Promise.resolve();
  };

  it('says what stops archiving a company still in use (FR-EMP-13)', async () => {
    const { el } = await open(
      company({ activeEmployeeCount: 3, unpaidRunCount: 1 }),
    );
    const archive = button(el, 'Archivar empresa');
    expect(archive.disabled).toBe(true);
    expect(archive.getAttribute('aria-describedby')).toBe('archive-blockers');
    expect(
      [...el.querySelectorAll('#archive-blockers li')].map((li) => text(li)),
    ).toEqual([
      'Tiene 3 colaboradores activos: liquídalos o trasládalos primero.',
      'Tiene 1 planilla sin pagar: págalas o elimínalas primero.',
    ]);
  });

  it('archives after confirming, and moves the app off it when it was in use', async () => {
    const { el, settle } = await open(
      company({ activeEmployeeCount: 0, unpaidRunCount: 0 }),
    );
    const dialog = dialogOf(el);
    activeCompany.set({ id: 'c1' });
    activeCompanies.set([{ id: 'c2' }]);
    const archive = button(el, 'Archivar empresa');
    expect(archive.disabled).toBe(false);
    archive.click();
    await settle();
    expect(dialog.hasAttribute('open')).toBe(true);
    expect(text(query(dialog, 'h2'))).toBe(
      '¿Archivar Comercial Las Brisas, S.A.?',
    );
    button(dialog, 'Archivar empresa').click();
    const req = ctrl.expectOne(`${URL}/archive`);
    expect(req.request.method).toBe('POST');
    req.flush({ data: company({ archivedAt: '2026-12-20T15:00:00Z' }) });
    await flushTicks();
    ctrl.expectOne(URL).flush({
      data: company({
        activeEmployeeCount: 0,
        archivedAt: '2026-12-20T15:00:00Z',
      }),
    });
    await settle();
    expect(dialog.hasAttribute('open')).toBe(false);
    expect(text(query(el, '[role="status"]'))).toBe(
      'Archivamos la empresa. Ya no aparece en el selector.',
    );
    expect(loadCompanies).toHaveBeenCalledWith(true);
    expect(selectCompany).toHaveBeenCalledWith('c2');
  });

  it('shows the API reason when archiving is refused', async () => {
    const { el, settle } = await open(
      company({ activeEmployeeCount: 0, unpaidRunCount: 0 }),
    );
    dialogOf(el);
    button(el, 'Archivar empresa').click();
    await settle();
    button(query(el, 'dialog'), 'Archivar empresa').click();
    ctrl.expectOne(`${URL}/archive`).flush(
      {
        code: 'COMPANY_HAS_OPEN_RUNS',
        message:
          'La empresa tiene 1 planilla sin pagar: págalas o elimínalas antes de archivarla.',
      },
      { status: 409, statusText: 'Conflict' },
    );
    await flushTicks();
    ctrl.expectOne(URL).flush({ data: company({ unpaidRunCount: 1 }) });
    await settle();
    expect(text(query(el, '.archive-card [role="alert"]'))).toBe(
      'La empresa tiene 1 planilla sin pagar: págalas o elimínalas antes de archivarla.',
    );
    expect(selectCompany).not.toHaveBeenCalled();
  });

  it('shows an archived company read-only, with its runs and reactivation at hand', async () => {
    const { el, settle } = await open(
      company({ archivedAt: '2026-12-20T15:00:00Z' }),
    );
    expect(text(query(el, '#archivada .pt-alert-title'))).toBe(
      'Archivada el 20 dic 2026',
    );
    expect(query<HTMLInputElement>(el, '#legalName').disabled).toBe(true);
    expect(el.textContent).not.toContain('Guardar cambios');
    expect(el.querySelector('.archive-card')).toBeNull();
    // No logo changes either.
    expect(el.textContent).not.toContain('Subir logo');

    const router = TestBed.inject(Router);
    const go = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    button(el, 'Ver sus planillas').click();
    await settle();
    expect(selectCompany).toHaveBeenCalledWith('c1');
    expect(go).toHaveBeenCalledWith('/planillas');

    button(el, 'Reactivar empresa').click();
    const req = ctrl.expectOne(`${URL}/unarchive`);
    req.flush({ data: company() });
    await flushTicks();
    ctrl.expectOne(URL).flush({ data: company() });
    await settle();
    expect(text(query(el, '[role="status"]'))).toBe(
      'Reactivamos la empresa. Ya puedes hacer cambios.',
    );
    expect(query<HTMLInputElement>(el, '#legalName').disabled).toBe(false);
    expect(el.querySelector('#archivada')).toBeNull();
  });
});
