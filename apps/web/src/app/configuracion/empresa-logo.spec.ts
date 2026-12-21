import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { button, query } from '../../testing/dom';
import type { CompanyDetail } from '../core/api.types';
import { EmpresaLogo } from './empresa-logo';

const URL = '/api/v1/companies/c1/logo';

describe('EmpresaLogo', () => {
  let ctrl: HttpTestingController;
  const created: string[] = [];
  const revoked: string[] = [];

  beforeEach(() => {
    created.length = 0;
    revoked.length = 0;
    // jsdom has no blob URLs.
    globalThis.URL.createObjectURL = vi.fn(() => {
      const url = `blob:logo-${created.length + 1}`;
      created.push(url);
      return url;
    });
    globalThis.URL.revokeObjectURL = vi.fn((url: string) => {
      revoked.push(url);
    });
  });
  afterEach(() => ctrl.verify());

  async function open(version: string | null, uploads = true) {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    ctrl = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(EmpresaLogo);
    fixture.componentRef.setInput('companyId', 'c1');
    fixture.componentRef.setInput('companyName', 'Las Brisas');
    fixture.componentRef.setInput('version', version);
    fixture.componentRef.setInput('uploads', uploads);
    const changed: Partial<CompanyDetail>[] = [];
    fixture.componentInstance.changed.subscribe((c) => changed.push(c));
    const el = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    fixture.detectChanges();
    const pick = (file: File) => {
      const input = query<HTMLInputElement>(el, 'input[type="file"]');
      Object.defineProperty(input, 'files', {
        value: [file],
        configurable: true,
      });
      input.dispatchEvent(new Event('change'));
    };
    return { fixture, el, settle, pick, changed };
  }

  const text = (el: Element) =>
    el.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const png = (bytes = 10) =>
    new File([new Uint8Array(bytes)], 'logo.png', { type: 'image/png' });
  const blob = () => new Blob([new Uint8Array([1])], { type: 'image/png' });

  it('shows the stored logo from a blob URL, and frees the old one when the logo changes', async () => {
    const { fixture, el, settle } = await open('v1');
    ctrl.expectOne(`${URL}?v=v1`).flush(blob());
    await settle();
    const img = query<HTMLImageElement>(el, 'img');
    expect(img.getAttribute('src')).toBe('blob:logo-1');
    expect(img.alt).toBe('Logo de Las Brisas');
    expect(button(el, 'Cambiar logo')).toBeTruthy();
    expect(button(el, 'Quitar logo')).toBeTruthy();

    fixture.componentRef.setInput('version', 'v2');
    await settle();
    ctrl.expectOne(`${URL}?v=v2`).flush(blob());
    await settle();
    expect(revoked).toEqual(['blob:logo-1']);
    expect(query(el, 'img').getAttribute('src')).toBe('blob:logo-2');

    // The image belongs to CompanyLogos: the sidebar may still show it.
    fixture.destroy();
    expect(revoked).toEqual(['blob:logo-1']);
  });

  it('offers to upload one when there is none, and sends the file', async () => {
    const { el, settle, pick, changed } = await open(null);
    expect(el.querySelector('img')).toBeNull();
    expect(text(query(el, '#logo-hint'))).toBe(
      'Aparece en los comprobantes de pago. PNG, JPG o WebP, hasta 1 MB; mejor horizontal y con fondo transparente.',
    );
    const upload = button(el, 'Subir logo');
    expect(upload.getAttribute('aria-describedby')).toBe('logo-hint');
    expect(el.textContent).not.toContain('Quitar logo');

    pick(png());
    await settle();
    expect(text(upload)).toBe('Subiendo…');
    const req = ctrl.expectOne(URL);
    expect(req.request.method).toBe('POST');
    const body = req.request.body as FormData;
    expect((body.get('logo') as File).name).toBe('logo.png');
    req.flush({ data: { logoVersion: 'v1' } });
    await settle();
    expect(changed).toEqual([{ logoVersion: 'v1' }]);
  });

  it('checks the type and size before sending, and shows the API field error', async () => {
    const { el, settle, pick } = await open(null);
    pick(new File(['<svg/>'], 'logo.svg', { type: 'image/svg+xml' }));
    await settle();
    expect(text(query(el, '#logo-error'))).toBe(
      'Usa una imagen PNG, JPG o WebP.',
    );
    expect(button(el, 'Subir logo').getAttribute('aria-describedby')).toBe(
      'logo-error',
    );

    pick(png(1024 * 1024 + 1));
    await settle();
    expect(text(query(el, '#logo-error'))).toBe(
      'El logo pesa más de 1 MB. Usa uno más liviano.',
    );

    pick(png());
    await settle();
    expect(el.querySelector('#logo-error')).toBeNull();
    ctrl.expectOne(URL).flush(
      {
        code: 'VALIDATION_FAILED',
        message: 'Revisa los datos marcados.',
        fields: { logo: 'Usa una imagen PNG, JPG o WebP.' },
      },
      { status: 400, statusText: 'Bad Request' },
    );
    await settle();
    expect(text(query(el, '#logo-error'))).toBe(
      'Usa una imagen PNG, JPG o WebP.',
    );
  });

  it('removes the logo, and shows the server message when it fails', async () => {
    const { el, settle, changed } = await open('v1');
    ctrl.expectOne(`${URL}?v=v1`).flush(blob());
    await settle();
    button(el, 'Quitar logo').click();
    await settle();
    expect(text(button(el, 'Quitando…'))).toBe('Quitando…');
    const req = ctrl.expectOne(URL);
    expect(req.request.method).toBe('DELETE');
    req.flush(
      {
        code: 'STORAGE_DISABLED',
        message: 'El servidor no tiene almacenamiento de archivos configurado.',
      },
      { status: 503, statusText: 'Service Unavailable' },
    );
    await settle();
    expect(text(query(el, '#logo-error'))).toBe(
      'El servidor no tiene almacenamiento de archivos configurado.',
    );

    button(el, 'Quitar logo').click();
    ctrl.expectOne(URL).flush({ data: { logoVersion: null } });
    await settle();
    expect(changed).toEqual([{ logoVersion: null }]);
  });

  it('keeps the frame empty when the image does not load', async () => {
    const { el, settle } = await open('v1');
    expect(text(query(el, '.frame'))).toBe('Cargando…');
    ctrl
      .expectOne(`${URL}?v=v1`)
      .flush(blob(), { status: 404, statusText: 'Not Found' });
    await settle();
    expect(el.querySelector('img')).toBeNull();
    expect(text(query(el, '.frame'))).toBe('');
  });

  it('explains that uploads need file storage when the server has none', async () => {
    const { el } = await open(null, false);
    expect(text(query(el, '#logo-hint'))).toBe(
      'Para subir el logo, el servidor necesita almacenamiento de archivos. Pídelo a quien administra Peopletrak.',
    );
    expect(el.querySelector('button')).toBeNull();
    expect(el.querySelector('input[type="file"]')).toBeNull();
  });
});
