import { describe, expect, it } from 'vitest';
import { deriveFilename, filenameFromContentDisposition, sanitizeBase } from '.';

describe('deriveFilename', () => {
  it('uses the last path segment without query or extension', () => {
    expect(deriveFilename('https://cdn.example/a/b/Photo_01.JPG?w=800&h=600#x')).toBe('Photo_01-no-bg.png');
    expect(deriveFilename('https://cdn.example/cat.webp')).toBe('cat-no-bg.png');
    expect(deriveFilename('https://cdn.example/archive.tar.gz')).toBe('archive.tar-no-bg.png');
  });

  it('decodes percent-encoding', () => {
    expect(deriveFilename('https://x.example/caf%C3%A9%20au%20lait.png')).toBe('café au lait-no-bg.png');
    expect(deriveFilename('https://x.example/bad%E0%A4%A.png')).toBe('bad%E0%A4%A-no-bg.png');
  });

  it('keeps names without an extension, and dotted names', () => {
    expect(deriveFilename('https://x.example/images/12345')).toBe('12345-no-bg.png');
    expect(deriveFilename('https://x.example/v1.2.final.png')).toBe('v1.2.final-no-bg.png');
  });

  it('prefers Content-Disposition', () => {
    expect(deriveFilename('https://x.example/download?id=7', 'attachment; filename="holiday.jpeg"')).toBe(
      'holiday-no-bg.png',
    );
  });

  it('falls back to image for data:, blob: and nameless URLs', () => {
    expect(deriveFilename('data:image/png;base64,AAAA')).toBe('image-no-bg.png');
    expect(deriveFilename('blob:https://x.example/0f1e-22')).toBe('image-no-bg.png');
    expect(deriveFilename('https://x.example/')).toBe('image-no-bg.png');
    expect(deriveFilename('not a url')).toBe('image-no-bg.png');
    expect(deriveFilename('https://x.example/.png')).toBe('image-no-bg.png');
  });

  it('sanitizes names coming from headers', () => {
    expect(deriveFilename('https://x.example/', 'attachment; filename="../../etc/passwd"')).toBe(
      '_.._etc_passwd-no-bg.png',
    );
  });
});

describe('sanitizeBase', () => {
  it('replaces characters that are illegal on Windows, macOS or Linux', () => {
    expect(sanitizeBase('a<b>c:d"e/f\\g|h?i*j')).toBe('a_b_c_d_e_f_g_h_i_j');
    expect(sanitizeBase('tab\there\u0000nul')).toBe('tab_here_nul');
  });

  it('trims dots and spaces at the ends', () => {
    expect(sanitizeBase('  ..hidden. ')).toBe('hidden');
    expect(sanitizeBase('...')).toBe('image');
  });

  it('avoids Windows reserved device names', () => {
    expect(sanitizeBase('CON')).toBe('CON_');
    expect(sanitizeBase('lpt1')).toBe('lpt1_');
    expect(sanitizeBase('console')).toBe('console');
  });

  it('caps the length without splitting characters', () => {
    expect([...sanitizeBase('😀'.repeat(300))]).toHaveLength(100);
    expect(sanitizeBase('a'.repeat(500))).toHaveLength(100);
  });
});

describe('filenameFromContentDisposition', () => {
  it('reads quoted, unquoted and RFC 5987 forms', () => {
    expect(filenameFromContentDisposition('inline; filename="a b.png"')).toBe('a b.png');
    expect(filenameFromContentDisposition('attachment; filename=plain.jpg; size=3')).toBe('plain.jpg');
    expect(
      filenameFromContentDisposition(`attachment; filename="x.png"; filename*=UTF-8''%E2%82%AC.png`),
    ).toBe('€.png');
    expect(filenameFromContentDisposition('attachment; filename="q\\"uote.png"')).toBe('q"uote.png');
  });

  it('returns undefined without a filename', () => {
    expect(filenameFromContentDisposition(null)).toBeUndefined();
    expect(filenameFromContentDisposition('inline')).toBeUndefined();
  });
});
