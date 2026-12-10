import { boxBlur } from './box-blur';

/** Window sizes from the paper: a large pass for the global colors, then a small refining pass. */
export const LARGE_WINDOW = 90;
export const SMALL_WINDOW = 6;
const EPS = 1e-5;

/**
 * Foreground color decontamination by blur fusion (Forte & Pitié, "Approximate Fast Foreground
 * Colour Estimation", ICIP 2021), two passes (r = 90, then r = 6) as in the reference code.
 *
 * Writes the result into `rgba` in place: RGB becomes the estimated foreground color and A the
 * alpha. Pixels with alpha = 1 keep their color exactly. Processes one channel at a time to keep
 * memory at five float buffers (~20 bytes per pixel) on top of the inputs.
 */
export function decontaminate(
  rgba: Uint8Array | Uint8ClampedArray,
  alpha: Float32Array,
  width: number,
  height: number,
): void {
  const n = width * height;
  const largeR = LARGE_WINDOW / 2;
  const smallR = SMALL_WINDOW / 2;
  const tmp = new Float32Array(n);
  const blurA1 = Float32Array.from(alpha);
  boxBlur(blurA1, width, height, largeR, tmp);
  const blurA2 = Float32Array.from(alpha);
  boxBlur(blurA2, width, height, smallR, tmp);
  const f = new Float32Array(n);
  const b = new Float32Array(n);

  for (let c = 0; c < 3; c++) {
    // Pass 1 with F = B = image.
    for (let i = 0; i < n; i++) {
      const v = rgba[i * 4 + c]! / 255;
      const a = alpha[i]!;
      f[i] = v * a;
      b[i] = v * (1 - a);
    }
    boxBlur(f, width, height, largeR, tmp);
    boxBlur(b, width, height, largeR, tmp);
    for (let i = 0; i < n; i++) {
      const a = alpha[i]!;
      const ba = blurA1[i]!;
      const bf = f[i]! / (ba + EPS);
      const bb = b[i]! / (1 - ba + EPS);
      const v = rgba[i * 4 + c]! / 255;
      const fg = bf + a * (v - a * bf - (1 - a) * bb);
      // Prepare pass 2 inputs: F·α and B·(1−α), with B = the blurred background of pass 1.
      f[i] = Math.min(1, Math.max(0, fg)) * a;
      b[i] = bb * (1 - a);
    }
    // Pass 2 with the refined F and the blurred B.
    boxBlur(f, width, height, smallR, tmp);
    boxBlur(b, width, height, smallR, tmp);
    for (let i = 0; i < n; i++) {
      const a = alpha[i]!;
      if (a >= 1) continue;
      const ba = blurA2[i]!;
      const bf = f[i]! / (ba + EPS);
      const bb = b[i]! / (1 - ba + EPS);
      const v = rgba[i * 4 + c]! / 255;
      const fg = bf + a * (v - a * bf - (1 - a) * bb);
      rgba[i * 4 + c] = Math.round(Math.min(1, Math.max(0, fg)) * 255);
    }
  }
  for (let i = 0; i < n; i++) rgba[i * 4 + 3] = Math.round(Math.min(1, Math.max(0, alpha[i]!)) * 255);
}
