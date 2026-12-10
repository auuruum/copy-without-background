import { resample } from '../image/resample';
import type { ModelDescriptor } from '../models';

export interface RgbaImage {
  width: number;
  height: number;
  data: Uint8Array | Uint8ClampedArray;
}

/**
 * RGBA image → NCHW float32 input tensor data, following rembg's `BaseSession.normalize`:
 * resize to inputSize², divide by the max channel value of the resized image, then (x - mean) / std.
 */
export function toInputTensor(image: RgbaImage, model: ModelDescriptor): Float32Array {
  const size = model.inputSize;
  const rgb = resample(image.data, image.width, image.height, 4, 3, size, size);
  let max = 0;
  for (const v of rgb) if (v > max) max = v;
  const scale = 1 / Math.max(max, 1e-6);
  const plane = size * size;
  const out = new Float32Array(3 * plane);
  for (let c = 0; c < 3; c++) {
    const mean = model.mean[c]!;
    const invStd = 1 / model.std[c]!;
    const base = c * plane;
    for (let i = 0; i < plane; i++) out[base + i] = (rgb[i * 3 + c]! * scale - mean) * invStd;
  }
  return out;
}

/**
 * Model output (inputSize², single channel) → alpha mask in 0–1 at the original image size:
 * optional sigmoid, min-max normalization (rembg), then resampling back to width×height.
 */
export function toMask(
  output: Float32Array,
  model: ModelDescriptor,
  width: number,
  height: number,
): Float32Array {
  const size = model.inputSize;
  const n = size * size;
  const v = new Float32Array(n);
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < n; i++) {
    let x = output[i]!;
    if (model.outputActivation === 'sigmoid') x = 1 / (1 + Math.exp(-x));
    v[i] = x;
    if (x < lo) lo = x;
    if (x > hi) hi = x;
  }
  const range = hi - lo;
  const inv = range > 0 ? 1 / range : 0;
  for (let i = 0; i < n; i++) v[i] = (v[i]! - lo) * inv;
  const mask = resample(v, size, size, 1, 1, width, height);
  for (let i = 0; i < mask.length; i++) mask[i] = Math.min(1, Math.max(0, mask[i]!));
  return mask;
}
