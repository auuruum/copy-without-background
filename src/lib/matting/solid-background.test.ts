import { describe, expect, it } from 'vitest';
import { detectSolidBackground, fillEnclosedForeground } from './solid-background';

const BG = [252, 252, 245];
const OUTLINE = [80, 80, 80];
const WHITE = [255, 255, 255];

/** A w×h image of `bg` with a square ring outline from (x0,y0) to (x1,y1) inclusive, filled with `fill`. */
function ringImage(w: number, h: number, fill: number[], bg = BG): Uint8Array {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const ring = x >= 4 && x <= w - 5 && y >= 4 && y <= h - 5;
      const edge = ring && (x === 4 || x === w - 5 || y === 4 || y === h - 5);
      const c = edge ? OUTLINE : ring ? fill : bg;
      data.set([...c, 255], (y * w + x) * 4);
    }
  }
  return data;
}

/** A mask where the model only kept the outline, like ISNet on a white-on-off-white cartoon. */
function outlineOnlyMask(w: number, h: number): Float32Array {
  const mask = new Float32Array(w * h);
  for (let y = 4; y <= h - 5; y++) {
    for (let x = 4; x <= w - 5; x++) {
      if (x === 4 || x === w - 5 || y === 4 || y === h - 5) mask[y * w + x] = 1;
    }
  }
  return mask;
}

describe('detectSolidBackground', () => {
  it('finds a flat border color', () => {
    expect(detectSolidBackground(ringImage(20, 20, WHITE), 20, 20)?.color).toEqual(BG);
  });

  it('rejects a varied border', () => {
    const data = Uint8Array.from({ length: 20 * 20 * 4 }, (_, i) => (i * 7919) % 256);
    expect(detectSolidBackground(data, 20, 20)).toBeUndefined();
  });
});

describe('fillEnclosedForeground', () => {
  it('fills a near-background-colored area enclosed by the outline', () => {
    const [w, h] = [24, 24];
    const mask = outlineOnlyMask(w, h);
    expect(fillEnclosedForeground(ringImage(w, h, WHITE), mask, w, h)).toBe(true);
    expect(mask[12 * w + 12]).toBe(1);
    expect(mask[0]).toBe(0);
  });

  it('keeps the model alpha for enclosed areas of the exact background color', () => {
    const [w, h] = [24, 24];
    const mask = outlineOnlyMask(w, h);
    fillEnclosedForeground(ringImage(w, h, BG), mask, w, h);
    expect(mask[12 * w + 12]).toBe(0);
  });

  it('leaves the mask alone without a solid background', () => {
    const [w, h] = [24, 24];
    const data = Uint8Array.from({ length: w * h * 4 }, (_, i) => (i * 7919) % 256);
    const mask = outlineOnlyMask(w, h);
    const before = Float32Array.from(mask);
    expect(fillEnclosedForeground(data, mask, w, h)).toBe(false);
    expect(mask).toEqual(before);
  });

  it('ignores enclosed components the model rejected entirely', () => {
    const [w, h] = [24, 24];
    const mask = new Float32Array(w * h);
    fillEnclosedForeground(ringImage(w, h, WHITE), mask, w, h);
    expect(mask.every((v) => v === 0)).toBe(true);
  });
});
