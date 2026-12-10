import { describe, expect, it } from 'vitest';
import { resample } from './resample';

const mean = (a: Float32Array) => a.reduce((x, y) => x + y, 0) / a.length;

describe('resample', () => {
  it('returns the input unchanged at the same size', () => {
    const src = Float32Array.from({ length: 12 }, (_, i) => i);
    expect(Array.from(resample(src, 4, 3, 1, 1, 4, 3))).toEqual(Array.from(src));
  });

  it('keeps a constant image constant in both directions', () => {
    const src = new Uint8Array(7 * 5 * 4).fill(200);
    for (const [w, h] of [
      [3, 2],
      [20, 13],
    ] as const) {
      const out = resample(src, 7, 5, 4, 3, w, h);
      expect(out).toHaveLength(w * h * 3);
      for (const v of out) expect(v).toBeCloseTo(200, 4);
    }
  });

  it('lets every source pixel contribute when downscaling (no aliasing)', () => {
    for (let pos = 0; pos < 16; pos++) {
      const src = new Float32Array(16);
      src[pos] = 1;
      const out = resample(src, 16, 1, 1, 1, 4, 1);
      expect(out.reduce((a, b) => a + b, 0)).toBeGreaterThan(0.1);
    }
  });

  it('preserves the total intensity when halving', () => {
    const src = Float32Array.from({ length: 64 }, (_, i) => (i * 37) % 11);
    const out = resample(src, 8, 8, 1, 1, 4, 4);
    expect(mean(out)).toBeCloseTo(mean(src), 0);
  });

  it('reads only the requested channels from a strided source', () => {
    const rgba = Uint8Array.from([10, 20, 30, 255, 10, 20, 30, 0]);
    expect(Array.from(resample(rgba, 2, 1, 4, 3, 1, 1))).toEqual([10, 20, 30]);
  });
});
