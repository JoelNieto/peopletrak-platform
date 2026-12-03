import { button, query } from '../../testing/dom';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { ImportPreview } from '../core/api.types';
import { SessionStore } from '../core/session.store';
import { ImportarPage } from './importar.page';

const PREVIEW: ImportPreview = {
  totalRows: 3,
  validRows: 2,
  errors: [
    { row: 4, name: 'Luis Díaz', field: 'Cédula', message: 'Cédula repetida.' },
  ],
  warnings: [
    { row: 2, name: 'Ana Ruiz', field: 'Banco', message: 'Sin banco' },
  ],
  totalMonthlySalary: '2300.5',
};

describe('ImportarPage', () => {
  let ctrl: HttpTestingController;
  const BASE = '/api/v1/companies/c1/employees/import';

  async function open() {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: SessionStore,
          useValue: {
            activeCompany: () => ({ id: 'c1', legalName: 'Comercial Brisas' }),
          },
        },
      ],
    });
    ctrl = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(ImportarPage);
    const el = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      for (let i = 0; i < 3; i++) {
        fixture.detectChanges();
        await new Promise((r) => setTimeout(r));
      }
    };
    await settle();
    const pick = async (file: File) => {
      const input = query<HTMLInputElement>(el, 'input[type="file"]');
      Object.defineProperty(input, 'files', {
        value: [file],
        configurable: true,
      });
      input.dispatchEvent(new Event('change'));
      await settle();
    };
    const alert = () => el.querySelector('[role="alert"]')?.textContent?.trim();
    return { el, settle, pick, alert };
  }
  afterEach(() => ctrl.verify());

  const xlsx = (name = 'equipo.xlsx') =>
    new File(['x'], name, {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });

  it.each(['equipo.xls', 'equipo.pdf', 'equipo.xlsx.exe', 'equipo'])(
    'rejects %s before uploading',
    async (name) => {
      const { pick, alert } = await open();
      await pick(new File(['x'], name));
      ctrl.expectNone(() => true);
      expect(alert()).toBe('Sube el archivo como Excel (.xlsx) o CSV.');
    },
  );

  it('accepts .csv in any case', async () => {
    const { pick } = await open();
    await pick(new File(['x'], 'EQUIPO.CSV'));
    ctrl.expectOne(`${BASE}/preview`).flush({ data: PREVIEW });
  });

  it('rejects files over 5 MB', async () => {
    const { pick, alert } = await open();
    const big = new File(['x'], 'grande.xlsx');
    Object.defineProperty(big, 'size', { value: 5 * 1024 * 1024 + 1 });
    await pick(big);
    ctrl.expectNone(() => true);
    expect(alert()).toBe(
      'El archivo pesa más de 5 MB. Divídelo en varios archivos.',
    );
  });

  it('uploads the file for review and shows the summary', async () => {
    const { el, pick, settle } = await open();
    await pick(xlsx());
    const req = ctrl.expectOne(`${BASE}/preview`);
    expect(req.request.method).toBe('POST');
    expect((req.request.body as FormData).get('file')).toBeInstanceOf(File);
    req.flush({ data: PREVIEW });
    await settle();
    const text = el.textContent ?? '';
    expect(text).toContain('Listos para importar');
    expect(text).toContain('de 3 filas');
    expect(text).toContain('B/. 2,300.50');
    expect(text).toContain('Filas con errores');
    expect(text).toContain('Cédula repetida.');
    expect(text).toContain('1 colaborador sin cuenta bancaria');
    expect(text).toContain('Puedes importar los 2 válidos ahora');
    expect(text).toContain('Importar 2 colaboradores');
  });

  it('disables the import when no row is valid', async () => {
    const { el, pick, settle } = await open();
    await pick(xlsx());
    ctrl
      .expectOne(`${BASE}/preview`)
      .flush({ data: { ...PREVIEW, validRows: 0, warnings: [] } });
    await settle();
    expect(el.textContent).toContain('Ninguna fila está lista.');
    expect(button(el, 'Importar').disabled).toBe(true);
  });

  it('shows the API error when the review fails and forgets the file', async () => {
    const { el, pick, settle, alert } = await open();
    await pick(xlsx());
    ctrl
      .expectOne(`${BASE}/preview`)
      .flush(
        { code: 'INVALID_FILE', message: 'No pudimos leer el archivo.' },
        { status: 422, statusText: 'Unprocessable' },
      );
    await settle();
    expect(alert()).toBe('No pudimos leer el archivo.');
    expect(el.textContent).toContain('Elige un archivo');
  });

  it('commits the valid rows and reports how many were imported', async () => {
    const { el, pick, settle } = await open();
    await pick(xlsx());
    ctrl.expectOne(`${BASE}/preview`).flush({ data: PREVIEW });
    await settle();
    button(el, 'Importar 2').click();
    const commit = ctrl.expectOne(BASE);
    expect(commit.request.method).toBe('POST');
    commit.flush({ data: { ...PREVIEW, imported: 2 } });
    await settle();
    expect(el.textContent).toContain('Importamos 2 colaboradores');
    expect(el.textContent).toContain('1 fila quedó fuera por errores');
    expect(el.textContent).toContain('1 sin cuenta bancaria');
  });

  it('shows the API error when the commit fails and keeps the preview', async () => {
    const { el, pick, settle, alert } = await open();
    await pick(xlsx());
    ctrl.expectOne(`${BASE}/preview`).flush({ data: PREVIEW });
    await settle();
    button(el, 'Importar 2').click();
    ctrl
      .expectOne(BASE)
      .flush(
        { code: 'X', message: 'Algo falló al guardar.' },
        { status: 500, statusText: 'Error' },
      );
    await settle();
    expect(alert()).toBe('Algo falló al guardar.');
    expect(el.textContent).toContain('Filas con errores');
  });

  it('lets the user start over after importing', async () => {
    const { el, pick, settle } = await open();
    await pick(xlsx());
    ctrl.expectOne(`${BASE}/preview`).flush({ data: PREVIEW });
    await settle();
    button(el, 'Importar 2').click();
    ctrl.expectOne(BASE).flush({ data: { ...PREVIEW, imported: 2 } });
    await settle();
    button(el, 'Importar otro archivo').click();
    await settle();
    expect(el.textContent).toContain('Descarga la plantilla');
  });

  it('downloads the template as .xlsx', async () => {
    const { settle, el } = await open();
    const createObjectURL = vi.fn(() => 'blob:t');
    const revokeObjectURL = vi.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    let download = '';
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function (this: HTMLAnchorElement) {
        download = this.download;
      });
    button(el, 'Descargar plantilla').click();
    const req = ctrl.expectOne(`${BASE}/template`);
    expect(req.request.responseType).toBe('blob');
    req.flush(new Blob(['x']));
    await settle();
    expect(download).toBe('plantilla-colaboradores-peopletrak.xlsx');
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:t');
    click.mockRestore();
  });
});
