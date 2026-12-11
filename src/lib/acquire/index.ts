import { pickLargestSource } from '../image/srcset';
import { PipelineError, errorCode } from '../pipeline/errors';
import { captureInPage, describeTarget, fetchInPage, type PageFetchResult } from './page';

/** What the context menu tells us about the click. */
export interface ClickTarget {
  tabId: number;
  frameId: number;
  srcUrl: string;
  /** Firefox only. */
  targetElementId?: number;
}

/** Where the host should read the image from. */
export interface ImageSource {
  /** http(s) URL, or a `data:` URL with bytes obtained in the page. */
  fetchUrl: string;
  /** The image's own URL, used for the filename. */
  originalUrl: string;
  contentDisposition?: string | null;
}

export type AcquiredVia = 'extension' | 'page' | 'canvas';

async function inject<A extends unknown[], R>(
  target: ClickTarget,
  func: (...args: A) => R | Promise<R>,
  args: A,
): Promise<R | undefined> {
  try {
    const [result] = await browser.scripting.executeScript({
      target: { tabId: target.tabId, frameIds: [target.frameId] },
      func,
      args,
    });
    return result?.result as R | undefined;
  } catch {
    // Restricted page (about:, store, PDF viewer…) or the frame is gone.
    return undefined;
  }
}

/** The largest version of the clicked image, falling back to the menu's `srcUrl`. */
export async function resolveImageUrl(target: ClickTarget): Promise<string> {
  const info = await inject(target, describeTarget, [target.srcUrl, target.targetElementId ?? null]);
  return (info && pickLargestSource(info)) ?? target.srcUrl;
}

const isFinal = (error: unknown) => {
  const code = errorCode(error);
  return code === 'svg' || code === 'too-large' || code === 'engine' || code === 'cancelled';
};

/**
 * Runs `use` on the image, trying in order: the extension's own fetch (host permissions, no CORS),
 * a fetch from inside the page (Referer + cookies; the only way to read `blob:` URLs), and drawing
 * the loaded `<img>` to a canvas. Errors that another route can't fix (SVG, too large) stop the chain.
 */
export async function withImage<T>(
  target: ClickTarget,
  use: (source: ImageSource) => Promise<T>,
): Promise<{ value: T; via: AcquiredVia; url: string }> {
  const url = await resolveImageUrl(target);
  let firstError: unknown;
  const attempt = async (via: AcquiredVia, source: ImageSource | undefined) => {
    if (!source) return undefined;
    try {
      return { value: await use(source), via, url };
    } catch (error) {
      if (isFinal(error)) throw error;
      firstError ??= error;
      return undefined;
    }
  };
  const fromPage = (r: PageFetchResult | undefined): ImageSource | undefined =>
    r?.dataUrl
      ? { fetchUrl: r.dataUrl, originalUrl: url, contentDisposition: r.contentDisposition }
      : undefined;

  if (!url.startsWith('blob:')) {
    const direct = await attempt('extension', { fetchUrl: url, originalUrl: url });
    if (direct) return direct;
  }
  const page = await attempt('page', fromPage(await inject(target, fetchInPage, [url])));
  if (page) return page;
  const canvas = await attempt('canvas', fromPage(await inject(target, captureInPage, [target.srcUrl])));
  if (canvas) return canvas;
  throw firstError ?? new PipelineError('blocked', 'Could not read the image');
}
