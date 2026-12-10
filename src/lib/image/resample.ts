/**
 * Separable resampling with an antialiased triangle (bilinear) filter, like Pillow's BILINEAR:
 * when downscaling, the filter support widens with the scale factor so every source pixel
 * contributes (area-like averaging); when upscaling it is plain bilinear interpolation.
 */

interface Taps {
  start: Int32Array;
  count: Int32Array;
  weights: Float32Array;
  maxTaps: number;
}

function computeTaps(srcSize: number, dstSize: number): Taps {
  const scale = srcSize / dstSize;
  const filterScale = Math.max(scale, 1);
  const support = filterScale; // triangle filter has support 1
  const maxTaps = Math.ceil(support) * 2 + 1;
  const start = new Int32Array(dstSize);
  const count = new Int32Array(dstSize);
  const weights = new Float32Array(dstSize * maxTaps);
  for (let i = 0; i < dstSize; i++) {
    const center = (i + 0.5) * scale;
    const lo = Math.max(0, Math.floor(center - support));
    const hi = Math.min(srcSize, Math.ceil(center + support));
    let total = 0;
    let n = 0;
    for (let j = lo; j < hi && n < maxTaps; j++, n++) {
      const w = Math.max(0, 1 - Math.abs((j + 0.5 - center) / filterScale));
      weights[i * maxTaps + n] = w;
      total += w;
    }
    if (total > 0) for (let k = 0; k < n; k++) weights[i * maxTaps + k]! /= total;
    start[i] = lo;
    count[i] = n;
  }
  return { start, count, weights, maxTaps };
}

/**
 * Resample an interleaved image. Reads the first `channels` values of each `srcStride`-wide
 * pixel (e.g. RGB out of RGBA) and returns an interleaved Float32Array with `channels` values per pixel.
 */
export function resample(
  src: ArrayLike<number>,
  srcWidth: number,
  srcHeight: number,
  srcStride: number,
  channels: number,
  dstWidth: number,
  dstHeight: number,
): Float32Array {
  const h = computeTaps(srcWidth, dstWidth);
  const tmp = new Float32Array(dstWidth * srcHeight * channels);
  for (let y = 0; y < srcHeight; y++) {
    const row = y * srcWidth;
    for (let x = 0; x < dstWidth; x++) {
      const s = h.start[x]!;
      const n = h.count[x]!;
      const wo = x * h.maxTaps;
      const out = (y * dstWidth + x) * channels;
      for (let c = 0; c < channels; c++) {
        let acc = 0;
        for (let k = 0; k < n; k++) acc += src[(row + s + k) * srcStride + c]! * h.weights[wo + k]!;
        tmp[out + c] = acc;
      }
    }
  }

  const v = computeTaps(srcHeight, dstHeight);
  const dst = new Float32Array(dstWidth * dstHeight * channels);
  const rowLen = dstWidth * channels;
  for (let y = 0; y < dstHeight; y++) {
    const s = v.start[y]!;
    const n = v.count[y]!;
    const wo = y * v.maxTaps;
    const out = y * rowLen;
    for (let k = 0; k < n; k++) {
      const w = v.weights[wo + k]!;
      const inRow = (s + k) * rowLen;
      for (let i = 0; i < rowLen; i++) dst[out + i]! += tmp[inRow + i]! * w;
    }
  }
  return dst;
}
