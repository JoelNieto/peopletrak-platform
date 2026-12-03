import { query } from '../../testing/dom';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import type { InvitationPreview, Me } from '../core/api.types';
import { SessionStore, UserFacingError } from '../core/session.store';
import { InvitacionPage } from './invitacion.page';

const PREVIEW: InvitationPreview = {
  organizationName: 'Grupo Las Brisas',
  email: 'nuevo@empresa.com',
  role: 'rrhh',
  invitedBy: 'Ana Pérez',
  status: 'pendiente',
};
const meWith = (email: string): Me => ({
  user: { id: 'u', name: 'N', email, twoFactorEnabled: true },
  memberships: [],
});

describe('InvitacionPage', () => {
  let ctrl: HttpTestingController;
  let navigate: ReturnType<typeof vi.spyOn>;
  const session = {
    me: signal<Me | null>(null),
    loadMe: vi.fn(),
    signUpAccount: vi.fn(),
    acceptInvitation: vi.fn(),
    signOut: vi.fn(),
    needsMfa: vi.fn(),
  };

  async function open(
    preview: InvitationPreview | 'missing',
    signedInAs: string | null = null,
  ) {
    for (const f of [
      session.loadMe,
      session.signUpAccount,
      session.acceptInvitation,
      session.signOut,
      session.needsMfa,
    ])
      f.mockReset();
    const current = signedInAs ? meWith(signedInAs) : null;
    session.me.set(current);
    session.loadMe.mockResolvedValue(current);
    session.needsMfa.mockReturnValue(false);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: SessionStore, useValue: session },
      ],
    });
    ctrl = TestBed.inject(HttpTestingController);
    navigate = vi
      .spyOn(TestBed.inject(Router), 'navigateByUrl')
      .mockResolvedValue(true);
    const fixture = TestBed.createComponent(InvitacionPage);
    fixture.componentRef.setInput('token', 'tok/en 1');
    const el = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r));
    const req = ctrl.expectOne(
      '/api/v1/invitations/preview/' + encodeURIComponent('tok/en 1'),
    );
    if (preview === 'missing')
      req.flush({}, { status: 404, statusText: 'Not Found' });
    else req.flush({ data: preview });
    const settle = async () => {
      for (let i = 0; i < 3; i++) {
        fixture.detectChanges();
        await new Promise((r) => setTimeout(r));
      }
    };
    await settle();
    return { el, settle };
  }
  afterEach(() => ctrl.verify());

  it('explains when the invitation does not exist', async () => {
    const { el } = await open('missing');
    expect(el.textContent).toContain('No encontramos esta invitación');
  });

  it.each([
    ['aceptada', 'Esta invitación ya se usó'],
    ['vencida', 'Esta invitación venció'],
    ['revocada', 'Esta invitación fue cancelada'],
  ] as const)('shows the closed state for %s', async (status, title) => {
    const { el } = await open({ ...PREVIEW, status });
    expect(el.textContent).toContain(title);
    expect(el.querySelector('form')).toBeNull();
  });

  it('offers account creation with the invited email and role', async () => {
    const { el } = await open(PREVIEW);
    expect(el.textContent).toContain('Únete a Grupo Las Brisas');
    expect(el.textContent).toContain('Ana Pérez te invitó a Peopletrak como');
    expect(el.querySelector<HTMLInputElement>('#email')?.value).toBe(
      'nuevo@empresa.com',
    );
    expect(el.querySelector('#email')?.hasAttribute('readonly')).toBe(true);
    const link = query<HTMLAnchorElement>(el, 'a[href^="/ingresar"]');
    expect(decodeURIComponent(link.getAttribute('href') ?? '')).toContain(
      'volver=/invitacion/tok/en 1',
    );
  });

  async function fillAndSubmit(
    el: HTMLElement,
    settle: () => Promise<void>,
    name: string,
    password: string,
  ) {
    for (const [id, value] of [
      ['name', name],
      ['password', password],
    ]) {
      const input = query<HTMLInputElement>(el, `#${id}`);
      input.value = value;
      input.dispatchEvent(new Event('input'));
    }
    query(el, 'form').dispatchEvent(new Event('submit'));
    await settle();
  }

  it('validates the password length', async () => {
    const { el, settle } = await open(PREVIEW);
    await fillAndSubmit(el, settle, 'Nuevo', 'corta');
    expect(session.signUpAccount).not.toHaveBeenCalled();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'La contraseña debe tener al menos 10 caracteres.',
    );
  });

  it('asks for name and password when missing', async () => {
    const { el, settle } = await open(PREVIEW);
    await fillAndSubmit(el, settle, '', 'una-clave-larga');
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'Escribe tu nombre y una contraseña.',
    );
  });

  it('creates the account with the invited email, joins and goes to /inicio', async () => {
    const { el, settle } = await open(PREVIEW);
    session.signUpAccount.mockResolvedValue(undefined);
    session.acceptInvitation.mockResolvedValue(undefined);
    await fillAndSubmit(el, settle, 'Nuevo Usuario', 'una-clave-larga');
    expect(session.signUpAccount).toHaveBeenCalledWith({
      name: 'Nuevo Usuario',
      password: 'una-clave-larga',
      email: 'nuevo@empresa.com',
    });
    expect(session.acceptInvitation).toHaveBeenCalledWith('tok/en 1');
    expect(navigate).toHaveBeenCalledWith('/inicio');
  });

  it('sends administrators without two-step to /seguridad/doble-factor', async () => {
    const { el, settle } = await open(PREVIEW, 'nuevo@empresa.com');
    session.acceptInvitation.mockResolvedValue(undefined);
    session.needsMfa.mockReturnValue(true);
    query<HTMLButtonElement>(el, 'button.pt-btn-primary').click();
    await settle();
    expect(navigate).toHaveBeenCalledWith('/seguridad/doble-factor');
  });

  it('lets a signed-in user with the same email join (case-insensitive)', async () => {
    const { el, settle } = await open(PREVIEW, 'NUEVO@Empresa.com');
    expect(el.textContent).toContain('Unirme a Grupo Las Brisas');
    session.acceptInvitation.mockResolvedValue(undefined);
    query<HTMLButtonElement>(el, 'button.pt-btn-primary').click();
    await settle();
    expect(session.acceptInvitation).toHaveBeenCalledWith('tok/en 1');
    expect(session.signUpAccount).not.toHaveBeenCalled();
  });

  it('shows the API error when joining fails', async () => {
    const { el, settle } = await open(PREVIEW, 'nuevo@empresa.com');
    session.acceptInvitation.mockRejectedValue(
      new UserFacingError('La invitación venció.'),
    );
    query<HTMLButtonElement>(el, 'button.pt-btn-primary').click();
    await settle();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'La invitación venció.',
    );
    expect(navigate).not.toHaveBeenCalled();
  });

  it('asks a user signed in with another email to sign out', async () => {
    const { el, settle } = await open(PREVIEW, 'otro@correo.com');
    expect(el.textContent).toContain('pero la invitación es');
    expect(el.textContent).not.toContain('Unirme a');
    session.signOut.mockResolvedValue(undefined);
    query<HTMLButtonElement>(el, 'button').click();
    await settle();
    expect(session.signOut).toHaveBeenCalled();
    expect(el.querySelector('form')).not.toBeNull();
  });
});
