import { describe, expect, it } from 'vitest';
import { decontaminate } from './blur-fusion';
import { boxBlur } from './box-blur';

describe('boxBlur', () => {
  it('averages over the window, using only in-bounds pixels at the borders', () => {
    const data = Float32Array.from([0, 3, 6, 9, 12]);
    boxBlur(data, 5, 1, 1, new Float32Array(5));
    expect(Array.from(data)).toEqual([1.5, 3, 6, 9, 10.5]);
  });

  it('keeps a constant field constant, including with a radius larger than the image', () => {
    const data = new Float32Array(6 * 4).fill(0.25);
    boxBlur(data, 6, 4, 50, new Float32Array(24));
    for (const v of data) expect(v).toBeCloseTo(0.25, 6);
  });

  it('matches a brute-force 2D box average', () => {
    const w = 9;
    const h = 7;
    const src = Float32Array.from({ length: w * h }, (_, i) => (i * 7919) % 13);
    const data = Float32Array.from(src);
    boxBlur(data, w, h, 2, new Float32Array(w * h));
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let sum = 0;
        let count = 0;
        for (let yy = Math.max(0, y - 2); yy <= Math.min(h - 1, y + 2); yy++) {
          for (let xx = Math.max(0, x - 2); xx <= Math.min(w - 1, x + 2); xx++) {
            sum += src[yy * w + xx]!;
            count++;
          }
        }
        expect(data[y * w + x]).toBeCloseTo(sum / count, 4);
      }
    }
  });
});

/**
 * Synthetic matte: a known foreground composited over a known, very different background with a
 * soft alpha band (like hair). Decontamination must recover the foreground color in the band.
 */
function scene(width: number, height: number, ramp = 20) {
  const fg = new Float32Array(width * height * 3);
  const bg = new Float32Array(width * height * 3);
  const alpha = new Float32Array(width * height);
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      // Foreground: warm orange gradient. Background: saturated green/blue gradient.
      const F = [0.95, 0.55 + 0.2 * (y / height), 0.15];
      const B = [0.05, 0.8, 0.3 + 0.6 * (x / width)];
      // Soft edge: subject on the left, a `ramp` px wide transition with some wobble.
      const edge = width * 0.5 + 10 * Math.sin(y / 9);
      const a = Math.min(1, Math.max(0, (edge - x) / ramp + 0.5));
      alpha[i] = a;
      for (let c = 0; c < 3; c++) {
        fg[i * 3 + c] = F[c]!;
        bg[i * 3 + c] = B[c]!;
        rgba[i * 4 + c] = Math.round((a * F[c]! + (1 - a) * B[c]!) * 255);
      }
      rgba[i * 4 + 3] = 255;
    }
  }
  return { fg, bg, alpha, rgba };
}

function meanBandError(rgba: Uint8Array, fg: Float32Array, alpha: Float32Array): number {
  let err = 0;
  let count = 0;
  for (let i = 0; i < alpha.length; i++) {
    const a = alpha[i]!;
    if (a <= 0.2 || a >= 0.95) continue;
    for (let c = 0; c < 3; c++) err += Math.abs(rgba[i * 4 + c]! / 255 - fg[i * 3 + c]!);
    count += 3;
  }
  return err / count;
}

describe('decontaminate', () => {
  it('recovers the foreground color in the soft band', () => {
    const { fg, alpha, rgba } = scene(320, 200);
    const before = meanBandError(rgba, fg, alpha);
    decontaminate(rgba, alpha, 320, 200);
    const after = meanBandError(rgba, fg, alpha);
    expect(before).toBeGreaterThan(0.2);
    expect(after).toBeLessThan(0.04);
  });

  // The paper's reference code (cv2.blur) gives 0.2136 → 0.0247 for ramp 20 and 0.2136 → 0.0940
  // for ramp 60 on this scene; wide transitions are a limit of the method, not of this port.
  it('matches the reference implementation on a wide transition', () => {
    const { fg, alpha, rgba } = scene(320, 200, 60);
    decontaminate(rgba, alpha, 320, 200);
    expect(meanBandError(rgba, fg, alpha)).toBeCloseTo(0.094, 2);
  });

  it('keeps opaque pixels unchanged and writes alpha, at the same dimensions', () => {
    const { alpha, rgba } = scene(64, 48);
    const original = Uint8Array.from(rgba);
    decontaminate(rgba, alpha, 64, 48);
    expect(rgba).toHaveLength(64 * 48 * 4);
    for (let i = 0; i < alpha.length; i++) {
      expect(rgba[i * 4 + 3]).toBe(Math.round(alpha[i]! * 255));
      if (alpha[i] === 1)
        expect(Array.from(rgba.subarray(i * 4, i * 4 + 3))).toEqual(
          Array.from(original.subarray(i * 4, i * 4 + 3)),
        );
    }
  });
});
