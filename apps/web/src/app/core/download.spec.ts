import { HttpClient, provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { downloadFile, fileNameOf } from './download';

describe('downloadFile', () => {
  let http: HttpClient;
  let backend: HttpTestingController;
  let clicked: { href: string; download: string }[];

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpClient);
    backend = TestBed.inject(HttpTestingController);
    clicked = [];
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked.push({ href: this.href, download: this.download });
    });
  });

  afterEach(() => vi.restoreAllMocks());

  it('saves the file under the name the API gives', async () => {
    const done = downloadFile(http, '/api/v1/x', 'respaldo.pdf');
    backend.expectOne('/api/v1/x').flush(new Blob(['%PDF-']), {
      headers: { 'Content-Disposition': 'attachment; filename="ana.pdf"' },
    });
    await done;
    expect(clicked).toEqual([{ href: 'blob:x', download: 'ana.pdf' }]);
  });

  it('falls back to the given name', async () => {
    const done = downloadFile(http, '/api/v1/x', 'respaldo.pdf');
    backend.expectOne('/api/v1/x').flush(new Blob(['x']));
    await done;
    expect(clicked[0].download).toBe('respaldo.pdf');
  });

  it("reads the API's message out of an error Blob", async () => {
    const done = downloadFile(http, '/api/v1/x', 'a.csv');
    backend.expectOne('/api/v1/x').flush(
      new Blob([
        JSON.stringify({
          code: 'ACH_MISSING_ACCOUNTS',
          message: 'Sin cuenta bancaria: Ana.',
        }),
      ]),
      { status: 409, statusText: 'Conflict' },
    );
    await expect(done).rejects.toMatchObject({
      message: 'Sin cuenta bancaria: Ana.',
      code: 'ACH_MISSING_ACCOUNTS',
    });
    expect(clicked).toEqual([]);
  });

  it('parses the file name out of Content-Disposition', () => {
    expect(fileNameOf('attachment; filename="ach-1.csv"')).toBe('ach-1.csv');
    expect(fileNameOf(null)).toBeNull();
  });
});
