const FALLBACK = 'image';
const SUFFIX = '-no-bg.png';
const MAX_BASE = 100;
// Reserved device names on Windows, with or without an extension.
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i;

/** Extracts the filename from a Content-Disposition header (RFC 6266, `filename*` preferred). */
export function filenameFromContentDisposition(header: string | null | undefined): string | undefined {
  if (!header) return undefined;
  const star = /filename\*\s*=\s*(?:[\w-]+)'[^']*'([^;]+)/i.exec(header);
  if (star?.[1]) {
    try {
      return decodeURIComponent(star[1].trim().replace(/^"|"$/g, ''));
    } catch {
      // fall through to the plain parameter
    }
  }
  const plain = /filename\s*=\s*("((?:[^"\\]|\\.)*)"|[^;\s]+)/i.exec(header);
  if (!plain) return undefined;
  return (plain[2] !== undefined ? plain[2].replace(/\\(.)/g, '$1') : plain[1])!.trim() || undefined;
}

function nameFromUrl(url: string): string | undefined {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return undefined;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:' && parsed.protocol !== 'file:')
    return undefined;
  const last = parsed.pathname.split('/').filter(Boolean).at(-1);
  if (!last) return undefined;
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}

/** Makes a filename base safe on Windows, macOS and Linux. */
export function sanitizeBase(name: string): string {
  let base = name
    // Control characters and characters illegal on Windows (also `/` for everyone).
    // oxlint-disable-next-line no-control-regex -- stripping control characters is the point
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    // Windows strips trailing dots and spaces; leading dots make hidden files.
    .replace(/^[.\s]+|[.\s]+$/g, '');
  if (base.length > MAX_BASE) base = [...base].slice(0, MAX_BASE).join('').trim();
  if (!base || WINDOWS_RESERVED.test(base)) base = base ? `${base}_` : FALLBACK;
  return base;
}

/**
 * `<name>-no-bg.png` for a download: the name comes from Content-Disposition, then the URL path
 * (query and extension stripped), and is `image` for `data:`/`blob:` URLs and other nameless sources.
 */
export function deriveFilename(url: string, contentDisposition?: string | null): string {
  const raw = filenameFromContentDisposition(contentDisposition) ?? nameFromUrl(url) ?? FALLBACK;
  const withoutExt = raw.replace(/\.[a-z0-9]{1,5}$/i, '');
  return sanitizeBase(withoutExt || FALLBACK) + SUFFIX;
}
