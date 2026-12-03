import { query } from '../../testing/dom';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { SessionStore, UserFacingError } from '../core/session.store';
import { MfaSetupPage } from './mfa-setup.page';

describe('MfaSetupPage', () => {
  const startTotp = vi.fn();
  const confirmTotp = vi.fn();
  let navigate: ReturnType<typeof vi.spyOn>;

  async function open() {
    startTotp.mockReset();
    confirmTotp.mockReset();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: SessionStore, useValue: { startTotp, confirmTotp } },
      ],
    });
    navigate = vi
      .spyOn(TestBed.inject(Router), 'navigateByUrl')
      .mockResolvedValue(true);
    const fixture = TestBed.createComponent(MfaSetupPage);
    const el = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      for (let i = 0; i < 3; i++) {
        fixture.detectChanges();
        await fixture.whenStable();
        await new Promise((r) => setTimeout(r));
      }
      fixture.detectChanges();
    };
    await settle();
    const submit = async (id: string, value: string) => {
      const input = query<HTMLInputElement>(el, `#${id}`);
      input.value = value;
      input.dispatchEvent(new Event('input'));
      query(el, 'form').dispatchEvent(new Event('submit'));
      await settle();
    };
    const alert = () => el.querySelector('[role="alert"]')?.textContent?.trim();
    return { el, submit, settle, alert };
  }

  const URI = 'otpauth://totp/Peopletrak:ana?secret=JBSWY3DPEHPK3PXP&issuer=P';

  it('asks for the password before starting', async () => {
    const { submit, alert } = await open();
    await submit('password', '');
    expect(startTotp).not.toHaveBeenCalled();
    expect(alert()).toBe('Escribe tu contraseña.');
  });

  it('shows a locally generated QR and the manual key after the password', async () => {
    const { el, submit } = await open();
    startTotp.mockResolvedValue({ totpURI: URI, backupCodes: ['aaa', 'bbb'] });
    await submit('password', 'mi-clave');
    expect(startTotp).toHaveBeenCalledWith('mi-clave');
    expect(el.querySelector('.qr svg')).not.toBeNull();
    expect(el.querySelector('.manual code')?.textContent).toBe(
      'JBSWY3DPEHPK3PXP',
    );
    expect(el.querySelector('#code')).not.toBeNull();
  });

  it('shows the error when the password is wrong', async () => {
    const { el, submit, alert } = await open();
    startTotp.mockRejectedValue(
      new UserFacingError('La contraseña no es correcta.'),
    );
    await submit('password', 'mala');
    expect(alert()).toBe('La contraseña no es correcta.');
    expect(el.querySelector('#password')).not.toBeNull();
  });

  async function toScan() {
    const page = await open();
    startTotp.mockResolvedValue({ totpURI: URI, backupCodes: ['aaa', 'bbb'] });
    await page.submit('password', 'mi-clave');
    return page;
  }

  it('requires 6 digits to confirm', async () => {
    const { submit, alert } = await toScan();
    await submit('code', '12ab');
    expect(confirmTotp).not.toHaveBeenCalled();
    expect(alert()).toBe('Escribe los 6 dígitos del código.');
  });

  it('shows the code error from the server', async () => {
    const { submit, alert } = await toScan();
    confirmTotp.mockRejectedValue(new UserFacingError('Código incorrecto.'));
    await submit('code', '123456');
    expect(alert()).toBe('Código incorrecto.');
  });

  it('shows the backup codes after confirming, and finishes at /inicio', async () => {
    const { el, submit, settle } = await toScan();
    confirmTotp.mockResolvedValue(undefined);
    await submit('code', '123456');
    expect(confirmTotp).toHaveBeenCalledWith('123456');
    expect(
      [...el.querySelectorAll('.codes li')].map((l) => l.textContent),
    ).toEqual(['aaa', 'bbb']);
    const buttons = el.querySelectorAll<HTMLButtonElement>(
      'button[type="button"]',
    );
    buttons[1].click();
    await settle();
    expect(navigate).toHaveBeenCalledWith('/inicio');
  });

  it('downloads the backup codes as a text file', async () => {
    const { el, submit, settle } = await toScan();
    confirmTotp.mockResolvedValue(undefined);
    await submit('code', '123456');
    const createObjectURL = vi.fn(() => 'blob:x');
    const revokeObjectURL = vi.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);
    el.querySelectorAll<HTMLButtonElement>('button[type="button"]')[0].click();
    await settle();
    expect(click).toHaveBeenCalled();
    const blob = (createObjectURL.mock.calls[0] as unknown as [Blob])[0];
    const text = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.readAsText(blob);
    });
    expect(text).toContain('aaa\nbbb');
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:x');
    click.mockRestore();
  });
});
