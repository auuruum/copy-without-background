import type { ImageSource } from '../acquire';
import { deriveFilename } from '../filenames';
import { decodeImage } from '../image/decode';
import { PipelineError } from './errors';
import type { RgbaImage } from './tensor';

/** Canvas and memory limits: the mask and RGBA buffers alone take ~8 bytes per pixel. */
export const MAX_SIDE = 16_384;
export const MAX_PIXELS = 50_000_000;

export interface LoadedImage {
  image: RgbaImage;
  filename: string;
  mime: string;
}

async function looksLikeSvg(blob: Blob): Promise<boolean> {
  if (blob.type.includes('svg')) return true;
  if (blob.type.startsWith('image/') && blob.type !== 'image/xml') return false;
  const head = await blob.slice(0, 512).text();
  return /<svg[\s>]/i.test(head);
}

/** Fetches and decodes an image in the host. Maps every failure to a PipelineError code. */
export async function loadImage(source: ImageSource): Promise<LoadedImage> {
  let response: Response;
  try {
    response = await fetch(source.fetchUrl, { credentials: 'include' });
  } catch (error) {
    throw new PipelineError('network', String(error));
  }
  if (!response.ok) {
    const { status } = response;
    const code =
      status === 401 || status === 403 ? 'blocked' : status === 404 || status === 410 ? 'not-found' : 'http';
    throw new PipelineError(code, `HTTP ${status}`);
  }
  const blob = await response.blob();
  if (await looksLikeSvg(blob)) throw new PipelineError('svg');
  const image = await decodeImage(blob, { maxSide: MAX_SIDE, maxPixels: MAX_PIXELS });
  const contentDisposition = source.contentDisposition ?? response.headers.get('content-disposition');
  return { image, filename: deriveFilename(source.originalUrl, contentDisposition), mime: blob.type };
}
