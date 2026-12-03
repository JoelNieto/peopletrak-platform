import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { SessionStore } from '../core/session.store';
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
      const input = el.querySelector<HTMLInputElement>(`#${id}`)!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
    };
    set('email', 'a@b.com');
    set('password', 'secret');
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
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
    const box = el.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    box.click();
    await settle();
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await settle();
    expect(verifyTotp).toHaveBeenCalledWith('123456', true);
  });

  it('sends trustDevice false when left unchecked', async () => {
    const { el, settle, set } = await openTotpStep();
    set('code', '654321');
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await settle();
    expect(verifyTotp).toHaveBeenCalledWith('654321', false);
  });
});
