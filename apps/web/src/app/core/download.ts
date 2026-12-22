import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { toUserFacing, UserFacingError } from './session.store';

/** `attachment; filename="x.pdf"` → `x.pdf`. */
export function fileNameOf(disposition: string | null): string | null {
  return disposition?.match(/filename="([^"]+)"/)?.[1] ?? null;
}

/**
 * Downloads a file the API serves behind the session's headers, which a plain
 * link can't send, and saves it under the name the API gives. Errors come
 * back as JSON inside a Blob; they are read so the message is the API's.
 */
export async function downloadFile(
  http: HttpClient,
  url: string,
  fallbackName: string,
): Promise<void> {
  try {
    const res = await firstValueFrom(
      http.get(url, { responseType: 'blob', observe: 'response' }),
    );
    const href = URL.createObjectURL(res.body as Blob);
    Object.assign(document.createElement('a'), {
      href,
      download:
        fileNameOf(res.headers.get('Content-Disposition')) ?? fallbackName,
    }).click();
    // Let the browser start the download before the URL goes away.
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  } catch (err) {
    throw await readError(err);
  }
}

async function readError(err: unknown): Promise<UserFacingError> {
  if (err instanceof HttpErrorResponse && err.error instanceof Blob) {
    try {
      const body = JSON.parse(await blobText(err.error));
      return toUserFacing(
        new HttpErrorResponse({
          error: body,
          status: err.status,
          url: err.url ?? undefined,
        }),
      );
    } catch {
      return toUserFacing(new HttpErrorResponse({ status: err.status }));
    }
  }
  return toUserFacing(err);
}

/** A Blob's text; FileReader where `Blob.text` is missing (older engines, jsdom). */
function blobText(blob: Blob): Promise<string> {
  if (typeof blob.text === 'function') return blob.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });
}
