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

/** The ring image with `count` black pixels along its top border. */
function withOutliers(count: number): Uint8Array {
  const data = ringImage(24, 24, WHITE);
  for (let k = 0; k < count; k++) data.set([0, 0, 0], (k * 2 + 1) * 4);
  return data;
}

describe('detectSolidBackground', () => {
  it('finds a flat border color', () => {
    expect(detectSolidBackground(ringImage(20, 20, WHITE), 20, 20)?.color).toEqual(BG);
  });

  it('needs at least 97% of the border to match', () => {
    // 24×24 has 92 border pixels: 2 outliers (97.8%) pass, 3 (96.7%) don't.
    expect(detectSolidBackground(withOutliers(2), 24, 24)).toBeDefined();
    expect(detectSolidBackground(withOutliers(3), 24, 24)).toBeUndefined();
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

  it('keeps transparent source pixels transparent', () => {
    const [w, h] = [24, 24];
    const data = ringImage(w, h, [0, 0, 0]);
    for (let y = 5; y < h - 5; y++) for (let x = 5; x < w - 5; x++) data[(y * w + x) * 4 + 3] = 0;
    const mask = outlineOnlyMask(w, h);
    fillEnclosedForeground(data, mask, w, h);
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

  it('keeps a soft shadow transparent when it touches both the subject and the background', () => {
    // A product photo: a dark square subject on white, with a pale gray shadow below it that
    // differs from the background by more than the tolerance. The model drops the shadow.
    const [w, h] = [24, 24];
    const data = new Uint8Array(w * h * 4);
    const mask = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const subject = x >= 4 && x <= 19 && y >= 2 && y <= 11;
        const shadow = x >= 4 && x <= 19 && y >= 12 && y <= 20;
        const c = subject ? [180, 20, 20] : shadow ? [225, 225, 225] : [255, 255, 255];
        data.set([...c, 255], (y * w + x) * 4);
        if (subject) mask[y * w + x] = 1;
      }
    }
    expect(fillEnclosedForeground(data, mask, w, h)).toBe(true);
    expect(mask[15 * w + 12]).toBe(0);
    expect(mask[6 * w + 12]).toBe(1);
  });

  it('ignores enclosed components the model rejected entirely', () => {
    const [w, h] = [24, 24];
    const mask = new Float32Array(w * h);
    fillEnclosedForeground(ringImage(w, h, WHITE), mask, w, h);
    expect(mask.every((v) => v === 0)).toBe(true);
  });
});
