import { query } from '../../testing/dom';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { SessionStore, UserFacingError } from '../core/session.store';
import { NuevaEmpresaPage } from './nueva-empresa.page';

describe('NuevaEmpresaPage', () => {
  const createCompany = vi.fn();
  let navigate: ReturnType<typeof vi.spyOn>;

  async function open(companies: { id: string }[] = []) {
    createCompany.mockReset();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: SessionStore,
          useValue: { createCompany, companies: () => companies },
        },
      ],
    });
    navigate = vi
      .spyOn(TestBed.inject(Router), 'navigateByUrl')
      .mockResolvedValue(true);
    const fixture = TestBed.createComponent(NuevaEmpresaPage);
    const el = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    await settle();
    const type = (id: string, value: string) => {
      const input = query<HTMLInputElement>(el, `#${id}`);
      input.value = value;
      input.dispatchEvent(new Event('input'));
    };
    const submit = async () => {
      query(el, 'form').dispatchEvent(new Event('submit'));
      await settle();
    };
    return { el, type, submit };
  }

  it('sends every field, with payFrequency defaulting to quincenal', async () => {
    const { submit } = await open();
    createCompany.mockResolvedValue({ id: 'c1' });
    await submit();
    expect(createCompany).toHaveBeenCalledWith({
      legalName: '',
      ruc: '',
      dv: '',
      cssEmployerNumber: '',
      economicActivity: '',
      riskRate: '',
      payFrequency: 'quincenal',
      cutoffDays: '0',
      address: '',
      phone: '',
      contactEmail: '',
      bankCode: '',
      bankAccountType: '',
      bankAccount: '',
    });
  });

  it('strips the % sign and spaces from the risk rate', async () => {
    const { type, submit } = await open();
    createCompany.mockResolvedValue({ id: 'c1' });
    type('legalName', 'Comercial Las Brisas, S.A.');
    type('riskRate', ' 0.98 % ');
    await submit();
    const body = createCompany.mock.calls[0][0];
    expect(body.riskRate).toBe('0.98');
    expect(body.legalName).toBe('Comercial Las Brisas, S.A.');
  });

  it('goes to the employees list after creating the first company', async () => {
    const { el, submit } = await open();
    expect(el.querySelector('h1')?.textContent?.trim()).toBe(
      'Configura tu empresa',
    );
    expect(el.textContent).not.toContain('Cancelar');
    createCompany.mockResolvedValue({ id: 'c1' });
    await submit();
    expect(navigate).toHaveBeenCalledWith('/colaboradores');
  });

  it('opens the settings of another company after creating it (FR-EMP-06)', async () => {
    const { el, submit } = await open([{ id: 'c0' }]);
    expect(el.querySelector('h1')?.textContent?.trim()).toBe('Nueva empresa');
    expect(query(el, 'a.pt-btn-secondary').getAttribute('href')).toBe(
      '/configuracion/empresas',
    );
    createCompany.mockResolvedValue({ id: 'c2' });
    await submit();
    expect(navigate).toHaveBeenCalledWith(
      '/configuracion/empresas/c2?creada=1',
    );
  });

  it('shows the API message and the error under each field', async () => {
    const { el, submit } = await open();
    createCompany.mockRejectedValue(
      new UserFacingError('Revisa los datos marcados.', {
        ruc: 'El RUC no es válido.',
        dv: 'Escribe el DV.',
      }),
    );
    await submit();
    expect(navigate).not.toHaveBeenCalled();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'Revisa los datos marcados.',
    );
    expect(el.querySelector('#ruc-error')?.textContent).toContain(
      'El RUC no es válido.',
    );
    expect(el.querySelector('#dv-error')?.textContent).toContain(
      'Escribe el DV.',
    );
    expect(el.querySelector('#ruc')?.getAttribute('aria-invalid')).toBe('true');
    expect(el.querySelector('#legalName-error')).toBeNull();
  });

  it('clears previous errors when submitting again', async () => {
    const { el, submit } = await open();
    createCompany.mockRejectedValueOnce(
      new UserFacingError('Mal', { ruc: 'Mal RUC' }),
    );
    await submit();
    createCompany.mockResolvedValueOnce({ id: 'c1' });
    await submit();
    expect(el.querySelector('#ruc-error')).toBeNull();
  });
});
