/** The largest logo accepted (#27): payslips print it small. */
export const MAX_LOGO_BYTES = 1024 * 1024;

export interface LogoFormat {
  contentType: 'image/png' | 'image/jpeg' | 'image/webp';
  extension: 'png' | 'jpg' | 'webp';
}

const FORMATS: { magic: (b: Uint8Array) => boolean; format: LogoFormat }[] = [
  {
    magic: (b) =>
      [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every(
        (v, i) => b[i] === v,
      ),
    format: { contentType: 'image/png', extension: 'png' },
  },
  {
    magic: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
    format: { contentType: 'image/jpeg', extension: 'jpg' },
  },
  {
    magic: (b) => ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WEBP',
    format: { contentType: 'image/webp', extension: 'webp' },
  },
];

function ascii(b: Uint8Array, from: number, to: number): string {
  return String.fromCharCode(...b.subarray(from, to));
}

/**
 * The image format from the file's first bytes, never from its name or the
 * browser's content type. PNG, JPEG and WebP only: SVG can carry scripts.
 */
export function logoFormat(bytes: Uint8Array): LogoFormat | null {
  return FORMATS.find((f) => f.magic(bytes))?.format ?? null;
}

/** The content type of a stored logo, from the key's extension. */
export function contentTypeOfKey(key: string): LogoFormat['contentType'] {
  if (key.endsWith('.png')) return 'image/png';
  if (key.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}
