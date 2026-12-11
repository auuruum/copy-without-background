/** A short label for the image in a job row: the file name from the URL, else the host. */
export function imageName(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'data:' || parsed.protocol === 'blob:') return 'image';
    const last = parsed.pathname.split('/').filter(Boolean).pop();
    if (!last) return parsed.hostname || 'image';
    try {
      return decodeURIComponent(last);
    } catch {
      return last;
    }
  } catch {
    return 'image';
  }
}
