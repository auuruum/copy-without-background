// Functions injected into the page frame with `scripting.executeScript`. They are serialized,
// so each must be self-contained: no imports, no references to module scope.
import type { ImageElementInfo } from '../image/srcset';

export interface PageFetchResult {
  dataUrl?: string;
  contentDisposition?: string | null;
  error?: string;
}

/** Finds the clicked `<img>`: exactly via Firefox's `menus.getTargetElement`, else by matching `srcUrl`. */
export function describeTarget(srcUrl: string, targetElementId: number | null): ImageElementInfo | null {
  const api = (globalThis as { browser?: { menus?: { getTargetElement?(id: number): Element | null } } })
    .browser;
  let el: Element | null | undefined = null;
  if (targetElementId !== null) el = api?.menus?.getTargetElement?.(targetElementId);
  if (!(el instanceof HTMLImageElement)) {
    const images = Array.from(document.images);
    el = images.find((i) => i.currentSrc === srcUrl) ?? images.find((i) => i.src === srcUrl);
  }
  if (!(el instanceof HTMLImageElement)) return null;
  const srcsets: string[] = [];
  if (el.srcset) srcsets.push(el.srcset);
  const picture = el.parentElement;
  if (picture instanceof HTMLPictureElement) {
    for (const source of Array.from(picture.querySelectorAll('source'))) {
      if (source.srcset && (!source.media || matchMedia(source.media).matches)) srcsets.push(source.srcset);
    }
  }
  return {
    baseUrl: document.baseURI,
    src: el.src,
    currentSrc: el.currentSrc,
    srcsets,
    naturalWidth: el.naturalWidth,
  };
}

/** Fetches from inside the page: sends the page's Referer and cookies, and can read `blob:` URLs. */
export async function fetchInPage(url: string): Promise<PageFetchResult> {
  try {
    const response = await fetch(url, { credentials: 'include' });
    if (!response.ok) return { error: `HTTP ${response.status}` };
    const blob = await response.blob();
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.addEventListener('load', () => resolve(reader.result as string));
      reader.addEventListener('error', () => reject(reader.error));
      reader.readAsDataURL(blob);
    });
    return { dataUrl, contentDisposition: response.headers.get('content-disposition') };
  } catch (error) {
    return { error: String(error) };
  }
}

/** Last resort: draws the already-loaded image to a canvas. Fails when the canvas would be tainted. */
export function captureInPage(srcUrl: string): PageFetchResult {
  const img = Array.from(document.images).find((i) => i.currentSrc === srcUrl || i.src === srcUrl);
  if (!img || !img.complete || !img.naturalWidth) return { error: 'image not loaded' };
  try {
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    canvas.getContext('2d')!.drawImage(img, 0, 0);
    return { dataUrl: canvas.toDataURL('image/png') };
  } catch (error) {
    return { error: String(error) };
  }
}
