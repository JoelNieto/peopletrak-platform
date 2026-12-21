import { contentTypeOfKey, logoFormat } from './logo-image';

const bytes = (...b: number[]) => new Uint8Array([...b, 0, 0, 0, 0]);
const text = (s: string) => new TextEncoder().encode(s);

describe('logoFormat', () => {
  it('recognizes PNG, JPEG and WebP by their first bytes', () => {
    expect(
      logoFormat(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)),
    ).toEqual({ contentType: 'image/png', extension: 'png' });
    expect(logoFormat(bytes(0xff, 0xd8, 0xff, 0xe0))).toEqual({
      contentType: 'image/jpeg',
      extension: 'jpg',
    });
    expect(logoFormat(text('RIFF\u0000\u0000\u0000\u0000WEBPVP8 '))).toEqual({
      contentType: 'image/webp',
      extension: 'webp',
    });
  });

  it('refuses SVG, PDF, other RIFF files and empty files', () => {
    expect(logoFormat(text('<svg xmlns="http://www.w3.org/2000/svg">'))).toBe(
      null,
    );
    expect(logoFormat(text('%PDF-1.7'))).toBeNull();
    expect(logoFormat(text('RIFF\u0000\u0000\u0000\u0000WAVEfmt '))).toBeNull();
    expect(logoFormat(new Uint8Array())).toBeNull();
  });
});

describe('contentTypeOfKey', () => {
  it('follows the extension the upload gave the key', () => {
    expect(contentTypeOfKey('o/companies/c/logo-1.png')).toBe('image/png');
    expect(contentTypeOfKey('o/companies/c/logo-1.webp')).toBe('image/webp');
    expect(contentTypeOfKey('o/companies/c/logo-1.jpg')).toBe('image/jpeg');
  });
});
