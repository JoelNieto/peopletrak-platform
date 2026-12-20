import { query } from '../../testing/dom';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { Company, Invitation, Member } from '../core/api.types';
import { SessionStore } from '../core/session.store';
import { UsuariosPage } from './usuarios.page';

const MEMBERS: Member[] = [
  {
    userId: 'u1',
    name: 'Ana Pérez',
    email: 'ana@x.com',
    role: 'admin_org',
    companyIds: null,
    twoFactorEnabled: true,
    since: '2021-03-12',
  },
  {
    userId: 'u2',
    name: 'Luis Díaz',
    email: 'luis@x.com',
    role: 'rrhh',
    companyIds: ['c1'],
    twoFactorEnabled: false,
    since: '2022-01-05',
  },
];
const inv = (over: Partial<Invitation> = {}): Invitation => ({
  id: 'i1',
  email: 'nuevo@x.com',
  role: 'rrhh',
  companyIds: null,
  status: 'pendiente',
  expiresAt: '2026-03-12T10:00:00Z',
  createdAt: '2026-03-01T10:00:00Z',
  invitedBy: 'Ana Pérez',
  ...over,
});
const company = (id: string, legalName: string) =>
  ({ id, legalName }) as Company;

describe('UsuariosPage', () => {
  let ctrl: HttpTestingController;
  const loadMe = vi.fn(async () => null);
  const session = {
    companies: signal<Company[] | null>([
      company('c1', 'Comercial Brisas'),
      company('c2', 'Servicios Sol'),
    ]),
    loadCompanies: vi.fn(async () => []),
    loadMe,
    me: () => ({ user: { id: 'u1' } }),
    membership: () => ({ organizationName: 'Grupo Las Brisas' }),
    can: (p: string) =>
      [
        'usuarios.gestionar',
        'empresas.gestionar',
        'organizacion.gestionar',
      ].includes(p),
  };

  async function open(invitations: Invitation[] = []) {
    loadMe.mockClear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: SessionStore, useValue: session },
      ],
    });
    ctrl = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(UsuariosPage);
    const el = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      for (let i = 0; i < 3; i++) {
        fixture.detectChanges();
        await new Promise((r) => setTimeout(r));
      }
    };
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r));
    ctrl.expectOne('/api/v1/members').flush({ data: MEMBERS });
    ctrl.expectOne('/api/v1/invitations').flush({ data: invitations });
    await settle();
    const button = (text: string) =>
      [...el.querySelectorAll('button')].find((b) =>
        b.textContent?.includes(text),
      ) as HTMLButtonElement;
    return { el, settle, button, fixture };
  }
  afterEach(() => ctrl.verify());

  it('sits in «Configuración», next to the other sections', async () => {
    const { el } = await open();
    expect(
      [...el.querySelectorAll('pt-settings-nav a')].map((a) => [
        a.textContent?.trim(),
        a.getAttribute('href'),
      ]),
    ).toEqual([
      ['Empresas', '/configuracion/empresas'],
      ['Organización', '/configuracion/organizacion'],
      ['Usuarios y permisos', '/configuracion/usuarios'],
    ]);
  });

  it('lists members with role, companies and two-step state', async () => {
    const { el } = await open();
    const rows = [...el.querySelectorAll('tbody tr')].slice(0, 2);
    expect(rows[0].textContent).toContain('Ana Pérez');
    expect(rows[0].textContent).toContain('(tú)');
    expect(rows[0].textContent).toContain('Todas');
    expect(rows[0].textContent).toContain('Activa');
    expect(rows[1].textContent).toContain('Comercial Brisas');
    expect(rows[1].textContent).toContain('No activa');
  });

  it('does not offer to remove the signed-in user', async () => {
    const { el } = await open();
    const rows = el.querySelectorAll('tbody tr');
    expect(rows[0].textContent).not.toContain('Quitar acceso');
    expect(rows[1].textContent).toContain('Quitar acceso');
  });

  it('shows pending and past invitations with their actions', async () => {
    const { el } = await open([
      inv(),
      inv({ id: 'i2', email: 'viejo@x.com', status: 'aceptada' }),
    ]);
    const text = el.textContent ?? '';
    expect(text).toContain('nuevo@x.com');
    expect(text).toContain('12 mar 2026');
    expect(text).toContain('viejo@x.com');
    expect(text).toContain('Aceptada');
  });

  it('invites with all companies as null companyIds', async () => {
    const { el, settle, button } = await open();
    button('Invitar usuario').click();
    await settle();
    const email = query<HTMLInputElement>(el, '#invite-email');
    email.value = 'nuevo@x.com';
    email.dispatchEvent(new Event('input'));
    query(el, 'form').dispatchEvent(new Event('submit'));
    const req = ctrl.expectOne('/api/v1/invitations');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({
      email: 'nuevo@x.com',
      role: 'rrhh',
      companyIds: null,
    });
    req.flush({
      data: inv({ url: 'https://app/invitacion/abc', emailSent: true }),
    });
    await settle();
    ctrl.expectOne('/api/v1/invitations').flush({ data: [inv()] });
    await settle();
    expect(el.textContent).toContain('Enviamos la invitación a nuevo@x.com');
    expect(query<HTMLInputElement>(el, '#invite-link').value).toBe(
      'https://app/invitacion/abc',
    );
  });

  it('invites to selected companies only', async () => {
    const { el, settle, button } = await open();
    button('Invitar usuario').click();
    await settle();
    const email = query<HTMLInputElement>(el, '#invite-email');
    email.value = 'nuevo@x.com';
    email.dispatchEvent(new Event('input'));
    const all = query<HTMLInputElement>(el, 'input[type="checkbox"]');
    all.click();
    await settle();
    const nested = el.querySelectorAll<HTMLInputElement>(
      '.nested input[type="checkbox"]',
    );
    nested[1].click();
    await settle();
    query(el, 'form').dispatchEvent(new Event('submit'));
    const req = ctrl.expectOne('/api/v1/invitations');
    expect(req.request.body.companyIds).toEqual(['c2']);
    req.flush({ data: inv() });
    await settle();
    ctrl.expectOne('/api/v1/invitations').flush({ data: [] });
  });

  it('never restricts an administrator invitation to companies', async () => {
    const { el, settle, button } = await open();
    button('Invitar usuario').click();
    await settle();
    query<HTMLInputElement>(el, 'input[type="radio"]').click();
    await settle();
    expect(el.textContent).not.toContain('Todas, también las que agregues');
    query(el, 'form').dispatchEvent(new Event('submit'));
    const req = ctrl.expectOne('/api/v1/invitations');
    expect(req.request.body).toMatchObject({
      role: 'admin_org',
      companyIds: null,
    });
    req.flush({ data: inv({ role: 'admin_org' }) });
    await settle();
    ctrl.expectOne('/api/v1/invitations').flush({ data: [] });
  });

  it('shows the API error and field error when inviting fails', async () => {
    const { el, settle, button } = await open();
    button('Invitar usuario').click();
    await settle();
    query(el, 'form').dispatchEvent(new Event('submit'));
    ctrl.expectOne('/api/v1/invitations').flush(
      {
        code: 'VALIDATION_ERROR',
        message: 'Revisa los datos.',
        fields: { email: 'Escribe un correo válido.' },
      },
      { status: 422, statusText: 'Unprocessable' },
    );
    await settle();
    expect(el.querySelector('form [role="alert"]')?.textContent).toContain(
      'Revisa los datos.',
    );
    expect(el.querySelector('#email-error')?.textContent).toContain(
      'Escribe un correo válido.',
    );
  });

  it('warns when the invitation email could not be sent', async () => {
    const { el, settle, button } = await open();
    button('Invitar usuario').click();
    await settle();
    query(el, 'form').dispatchEvent(new Event('submit'));
    ctrl
      .expectOne('/api/v1/invitations')
      .flush({ data: inv({ url: 'https://app/i/1', emailSent: false }) });
    await settle();
    ctrl.expectOne('/api/v1/invitations').flush({ data: [] });
    await settle();
    expect(el.textContent).toContain('No pudimos enviar el correo.');
  });

  it('cancels an invitation and confirms with a notice', async () => {
    const { el, settle, button } = await open([inv()]);
    button('Cancelar').click();
    const del = ctrl.expectOne('/api/v1/invitations/i1');
    expect(del.request.method).toBe('DELETE');
    del.flush(null);
    await settle();
    ctrl.expectOne('/api/v1/invitations').flush({ data: [] });
    await settle();
    expect(el.textContent).toContain(
      'Cancelamos la invitación de nuevo@x.com.',
    );
  });

  it('resends an invitation and shows the new link', async () => {
    const { el, settle, button } = await open([inv()]);
    button('Reenviar').click();
    const req = ctrl.expectOne('/api/v1/invitations/i1/resend');
    expect(req.request.method).toBe('POST');
    req.flush({ data: inv({ url: 'https://app/i/new', emailSent: true }) });
    await settle();
    ctrl.expectOne('/api/v1/invitations').flush({ data: [inv()] });
    await settle();
    expect(query<HTMLInputElement>(el, '#invite-link').value).toBe(
      'https://app/i/new',
    );
  });

  it('shows an error notice when the API refuses a role change and restores the select', async () => {
    const { el, settle } = await open();
    const select = query<HTMLSelectElement>(el, '#role-u2');
    select.value = 'consulta';
    select.dispatchEvent(new Event('change'));
    const req = ctrl.expectOne('/api/v1/members/u2');
    expect(req.request.method).toBe('PATCH');
    expect(req.request.body).toEqual({ role: 'consulta', companyIds: ['c1'] });
    req.flush(
      {
        code: 'LAST_ADMIN',
        message: 'No puedes dejar la organización sin administrador.',
      },
      { status: 409, statusText: 'Conflict' },
    );
    await settle();
    ctrl.expectOne('/api/v1/members').flush({ data: MEMBERS });
    await settle();
    expect(el.querySelector('[role="status"]')?.textContent).toContain(
      'No puedes dejar la organización sin administrador.',
    );
    expect(select.value).toBe('rrhh');
  });

  it('promoting to administrator drops the company restriction', async () => {
    const { el, settle } = await open();
    const select = query<HTMLSelectElement>(el, '#role-u2');
    select.value = 'admin_org';
    select.dispatchEvent(new Event('change'));
    const req = ctrl.expectOne('/api/v1/members/u2');
    expect(req.request.body).toEqual({ role: 'admin_org', companyIds: null });
    req.flush({});
    await settle();
    ctrl.expectOne('/api/v1/members').flush({ data: MEMBERS });
    await settle();
    expect(el.textContent).toContain('Luis Díaz ahora es Administrador.');
    expect(loadMe).not.toHaveBeenCalled();
  });

  it('removes access after confirming in the dialog', async () => {
    const { el, settle, fixture } = await open();
    const dialog = query<HTMLDialogElement>(el, 'dialog');
    dialog.showModal ??= () => dialog.setAttribute('open', '');
    dialog.close ??= () => dialog.removeAttribute('open');
    const row = el.querySelectorAll('tbody tr')[1];
    query<HTMLButtonElement>(row, 'button.danger').click();
    await settle();
    expect(dialog.textContent).toContain('¿Quitar el acceso de Luis Díaz?');
    ctrl.expectNone('/api/v1/members/u2');
    query<HTMLButtonElement>(dialog, '.pt-btn-danger').click();
    const del = ctrl.expectOne('/api/v1/members/u2');
    expect(del.request.method).toBe('DELETE');
    del.flush(null);
    await settle();
    ctrl.expectOne('/api/v1/members').flush({ data: [MEMBERS[0]] });
    await settle();
    expect(el.textContent).toContain(
      'Luis Díaz ya no tiene acceso a la organización.',
    );
    fixture.destroy();
  });
});
