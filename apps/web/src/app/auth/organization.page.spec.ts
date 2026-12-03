import { query } from '../../testing/dom';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { SessionStore, UserFacingError } from '../core/session.store';
import { OrganizationPage } from './organization.page';

describe('OrganizationPage', () => {
  const createOrganization = vi.fn();
  const signOut = vi.fn(async () => undefined);
  let navigate: ReturnType<typeof vi.spyOn>;

  async function open() {
    createOrganization.mockReset();
    signOut.mockClear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: SessionStore,
          useValue: { createOrganization, signOut },
        },
      ],
    });
    navigate = vi
      .spyOn(TestBed.inject(Router), 'navigateByUrl')
      .mockResolvedValue(true);
    const fixture = TestBed.createComponent(OrganizationPage);
    const el = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    await settle();
    const submit = async (name: string) => {
      const input = query<HTMLInputElement>(el, '#org');
      input.value = name;
      input.dispatchEvent(new Event('input'));
      query(el, 'form').dispatchEvent(new Event('submit'));
      await settle();
      await settle();
    };
    return { el, submit, settle };
  }

  it('requires a name of at least 2 characters', async () => {
    const { el, submit } = await open();
    await submit('A');
    expect(createOrganization).not.toHaveBeenCalled();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'Escribe el nombre de tu organización.',
    );
  });

  it('creates the organization and continues to two-step setup', async () => {
    const { submit } = await open();
    createOrganization.mockResolvedValue(undefined);
    await submit('Grupo Las Brisas');
    expect(createOrganization).toHaveBeenCalledWith('Grupo Las Brisas');
    expect(navigate).toHaveBeenCalledWith('/seguridad/doble-factor');
  });

  it('shows API errors', async () => {
    const { el, submit } = await open();
    createOrganization.mockRejectedValue(new UserFacingError('No se pudo.'));
    await submit('Grupo');
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'No se pudo.',
    );
    expect(navigate).not.toHaveBeenCalled();
  });

  it('lets the user sign out', async () => {
    const { el, settle } = await open();
    query<HTMLButtonElement>(el, 'button[type="button"]').click();
    await settle();
    expect(signOut).toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith('/ingresar');
  });
});
