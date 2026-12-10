import { PipelineError } from '../pipeline/errors';
import type { RgbaImage } from '../pipeline/tensor';

/**
 * Decodes an encoded image to straight-alpha RGBA (first frame for animations).
 * Needs a DOM or worker context (createImageBitmap + OffscreenCanvas).
 */
export async function decodeImage(
  blob: Blob,
  limits: { maxSide: number; maxPixels: number },
): Promise<RgbaImage> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  } catch (error) {
    throw new PipelineError('decode', String(error));
  }
  try {
    const { width, height } = bitmap;
    if (width > limits.maxSide || height > limits.maxSide || width * height > limits.maxPixels) {
      throw new PipelineError('too-large', `${width}×${height}`);
    }
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new PipelineError('too-large', `no 2D canvas for ${width}×${height}`);
    ctx.drawImage(bitmap, 0, 0);
    const { data } = ctx.getImageData(0, 0, width, height);
    return { width, height, data: new Uint8Array(data.buffer) };
  } finally {
    bitmap.close();
  }
}
