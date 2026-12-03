import { query } from '../../testing/dom';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { SessionStore, UserFacingError } from '../core/session.store';
import { SignUpPage } from './sign-up.page';

describe('SignUpPage', () => {
  const signUp = vi.fn();
  let navigate: ReturnType<typeof vi.spyOn>;

  async function open() {
    signUp.mockReset();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: SessionStore, useValue: { signUp } },
      ],
    });
    navigate = vi
      .spyOn(TestBed.inject(Router), 'navigateByUrl')
      .mockResolvedValue(true);
    const fixture = TestBed.createComponent(SignUpPage);
    const el = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    await settle();
    const fill = async (v: Partial<Record<string, string>>) => {
      const all = {
        name: 'Ana Pérez',
        email: 'ana@empresa.com',
        password: 'una-clave-larga',
        org: 'Grupo Las Brisas',
        ...v,
      };
      for (const [id, value] of Object.entries(all)) {
        const input = query<HTMLInputElement>(el, `#${id}`);
        input.value = value ?? '';
        input.dispatchEvent(new Event('input'));
      }
      query(el, 'form').dispatchEvent(new Event('submit'));
      await settle();
      await settle();
    };
    const alert = () => el.querySelector('[role="alert"]')?.textContent?.trim();
    return { el, fill, alert };
  }

  it('creates the account and goes to two-step setup', async () => {
    const { fill } = await open();
    signUp.mockResolvedValue(undefined);
    await fill({});
    expect(signUp).toHaveBeenCalledWith({
      name: 'Ana Pérez',
      email: 'ana@empresa.com',
      password: 'una-clave-larga',
      organizationName: 'Grupo Las Brisas',
    });
    expect(navigate).toHaveBeenCalledWith('/seguridad/doble-factor');
  });

  it('rejects a password shorter than 10 characters', async () => {
    const { fill, alert } = await open();
    await fill({ password: 'corta123' });
    expect(signUp).not.toHaveBeenCalled();
    expect(alert()).toBe('La contraseña debe tener al menos 10 caracteres.');
  });

  it('accepts a password of exactly 10 characters', async () => {
    const { fill } = await open();
    signUp.mockResolvedValue(undefined);
    await fill({ password: '1234567890' });
    expect(signUp).toHaveBeenCalled();
  });

  it('rejects an invalid email', async () => {
    const { fill, alert } = await open();
    await fill({ email: 'no-es-correo' });
    expect(signUp).not.toHaveBeenCalled();
    expect(alert()).toBe('Escribe un correo válido.');
  });

  it('asks to complete every field', async () => {
    const { fill, alert } = await open();
    await fill({ name: '' });
    expect(alert()).toBe('Completa todos los campos.');
    await fill({ org: 'A' });
    expect(signUp).not.toHaveBeenCalled();
  });

  it('shows the error from the API and stays on the page', async () => {
    const { fill, alert } = await open();
    signUp.mockRejectedValue(
      new UserFacingError(
        'Ya existe una cuenta con ese correo. Inicia sesión.',
      ),
    );
    await fill({});
    expect(alert()).toBe('Ya existe una cuenta con ese correo. Inicia sesión.');
    expect(navigate).not.toHaveBeenCalled();
  });
});
