import { query } from '../../testing/dom';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { SessionStore, UserFacingError } from '../core/session.store';
import { SignInPage } from './sign-in.page';

describe('SignInPage two-step verification', () => {
  const verifyTotp = vi.fn(async (..._args: unknown[]) => undefined);

  async function openTotpStep() {
    verifyTotp.mockClear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: SessionStore,
          useValue: { signIn: async () => 'totp', verifyTotp },
        },
      ],
    });
    const fixture = TestBed.createComponent(SignInPage);
    const el = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    await settle();
    const set = (id: string, value: string) => {
      const input = query<HTMLInputElement>(el, `#${id}`);
      input.value = value;
      input.dispatchEvent(new Event('input'));
    };
    set('email', 'a@b.com');
    set('password', 'secret');
    query(el, 'form').dispatchEvent(new Event('submit'));
    await settle();
    return { el, settle, set };
  }

  it('offers «Confiar en este dispositivo por 30 días»', async () => {
    const { el } = await openTotpStep();
    expect(el.querySelector('input[type="checkbox"]')).not.toBeNull();
    expect(el.textContent).toContain('Confiar en este dispositivo por 30 días');
  });

  it('sends trustDevice true when checked', async () => {
    const { el, settle, set } = await openTotpStep();
    set('code', '123456');
    const box = query<HTMLInputElement>(el, 'input[type="checkbox"]');
    box.click();
    await settle();
    query(el, 'form').dispatchEvent(new Event('submit'));
    await settle();
    expect(verifyTotp).toHaveBeenCalledWith('123456', true);
  });

  it('sends trustDevice false when left unchecked', async () => {
    const { el, settle, set } = await openTotpStep();
    set('code', '654321');
    query(el, 'form').dispatchEvent(new Event('submit'));
    await settle();
    expect(verifyTotp).toHaveBeenCalledWith('654321', false);
  });
});

describe('SignInPage messages and validation', () => {
  const signIn = vi.fn();

  async function open(inputs: Record<string, string> = {}) {
    signIn.mockReset();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: SessionStore, useValue: { signIn, verifyTotp: vi.fn() } },
      ],
    });
    const fixture = TestBed.createComponent(SignInPage);
    for (const [k, v] of Object.entries(inputs))
      fixture.componentRef.setInput(k, v);
    const el = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    await settle();
    const submit = async (email: string, password: string) => {
      for (const [id, value] of [
        ['email', email],
        ['password', password],
      ]) {
        const input = query<HTMLInputElement>(el, `#${id}`);
        input.value = value;
        input.dispatchEvent(new Event('input'));
      }
      query(el, 'form').dispatchEvent(new Event('submit'));
      await settle();
      await settle();
    };
    return { el, submit, settle };
  }

  it('asks for both fields before calling the API', async () => {
    const { el, submit } = await open();
    await submit('', '');
    expect(signIn).not.toHaveBeenCalled();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'Escribe tu correo y tu contraseña.',
    );
  });

  it('shows the Spanish error returned by the session store', async () => {
    const { el, submit } = await open();
    signIn.mockRejectedValue(
      new UserFacingError('El correo o la contraseña no coinciden.'),
    );
    await submit('a@b.com', 'pw');
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'El correo o la contraseña no coinciden.',
    );
  });

  it('shows «Tu sesión venció» after an expired session', async () => {
    const { el } = await open({ vencida: '1' });
    expect(el.textContent).toContain(
      'Tu sesión venció. Inicia sesión de nuevo.',
    );
  });
});

/** RN-AUTH-05: after signing in the web only follows internal paths. */
describe('SignInPage redirect after sign-in (RN-AUTH-05)', () => {
  async function signInWith(volver: string | undefined) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: SessionStore, useValue: { signIn: async () => 'ok' } },
      ],
    });
    const navigate = vi
      .spyOn(TestBed.inject(Router), 'navigateByUrl')
      .mockResolvedValue(true);
    const fixture = TestBed.createComponent(SignInPage);
    if (volver !== undefined) fixture.componentRef.setInput('volver', volver);
    const el = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    await fixture.whenStable();
    for (const [id, value] of [
      ['email', 'a@b.com'],
      ['password', 'secret'],
    ]) {
      const input = query<HTMLInputElement>(el, `#${id}`);
      input.value = value;
      input.dispatchEvent(new Event('input'));
    }
    query(el, 'form').dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    return navigate;
  }

  it('goes to /inicio by default', async () => {
    expect(await signInWith(undefined)).toHaveBeenCalledWith('/inicio');
  });

  it.each(['/invitacion/abc-123', '/colaboradores', '/colaboradores/nuevo'])(
    'follows the internal path %s',
    async (path) => {
      expect(await signInWith(path)).toHaveBeenCalledWith(path);
    },
  );

  it.each([
    ['absolute https URL', 'https://evil.com'],
    ['absolute http URL', 'http://evil.com/inicio'],
    ['protocol-relative URL', '//evil.com'],
    ['protocol-relative with path', '//evil.com/inicio'],
    ['javascript: URL', 'javascript:alert(1)'],
    ['data: URL', 'data:text/html,<script>alert(1)</script>'],
    ['bare host', 'evil.com'],
    ['backslash host', '/\\evil.com'],
    ['slash backslash', '/\\/evil.com'],
    ['encoded slashes', '/%2F%2Fevil.com'],
    ['tab inside the slashes', '/\t/evil.com'],
    ['newline inside the slashes', '/\n/evil.com'],
    ['leading space', ' //evil.com'],
    ['scheme with single slash', 'http:/evil.com'],
    ['userinfo trick', '/@evil.com'],
    ['query string', '/inicio?next=https://evil.com'],
    ['fragment', '/inicio#//evil.com'],
    ['relative path', 'inicio'],
    ['empty string', ''],
  ])('falls back to /inicio for %s', async (_name, value) => {
    expect(await signInWith(value)).toHaveBeenCalledWith('/inicio');
  });
});
