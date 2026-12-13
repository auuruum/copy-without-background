/** Share of border pixels that must match the background color for the image to count as "solid". */
export const MIN_UNIFORM_BORDER = 0.97;
/** Largest per-channel deviation from the background color still treated as background noise. */
export const MAX_TOLERANCE = 12;
/** Pixels this close (Chebyshev distance) to the outside background keep the model's soft edge. */
const EDGE_BAND = 2;
/** A component is filled only if at least this share of its pixels is already foreground in the mask. */
const MIN_MODEL_COVERAGE = 0.05;

export interface SolidBackground {
  color: [number, number, number];
  tolerance: number;
}

/**
 * Detects a flat background (logos, icons, app art): a border made of one color, give or take
 * compression noise. Returns undefined for photos and anything else with a varied border.
 */
export function detectSolidBackground(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
): SolidBackground | undefined {
  if (width < 3 || height < 3) return undefined;
  const border: number[] = [];
  for (let x = 0; x < width; x++) border.push(x, (height - 1) * width + x);
  for (let y = 1; y < height - 1; y++) border.push(y * width, y * width + width - 1);

  const color = [0, 1, 2].map((c) => median(border.map((i) => rgba[i * 4 + c]!))) as [number, number, number];
  const deviations = border.map((i) => deviation(rgba, i, color)).toSorted((a, b) => a - b);
  const p = deviations[Math.ceil(deviations.length * MIN_UNIFORM_BORDER) - 1]!;
  if (p > MAX_TOLERANCE) return undefined;
  return { color, tolerance: Math.max(4, p + 2) };
}

/**
 * Fills holes the model left inside a subject drawn on a flat background. Typical case: a white
 * part of a cartoon on an off-white background, where the model can't tell the two whites apart
 * but the subject's outline clearly separates them.
 *
 * Flood-fills the outside from the image border, through background-colored pixels and pixels
 * the model rejected, so a soft shadow under a product stays outside. Whatever the fill can't
 * reach is enclosed by the subject. Enclosed pixels that aren't background-colored become opaque,
 * in components the model already marked (partly) as foreground. Enclosed background-colored
 * areas (the hole of an "O"), a thin band along the outside edge, and pixels that aren't fully
 * opaque in the source keep the model's alpha. Updates `mask` in place and returns whether the
 * image had a solid background.
 */
export function fillEnclosedForeground(
  rgba: Uint8Array | Uint8ClampedArray,
  mask: Float32Array,
  width: number,
  height: number,
): boolean {
  const bg = detectSolidBackground(rgba, width, height);
  if (!bg) return false;
  const n = width * height;
  const isBg = new Uint8Array(n);
  for (let i = 0; i < n; i++) isBg[i] = deviation(rgba, i, bg.color) <= bg.tolerance ? 1 : 0;

  // 1. Flood fill the outside from the border (4-connected), through the background color and
  // through whatever the model rejected: a shadow or reflection attached to the subject differs
  // from the background color but is still outside it.
  const outside = new Uint8Array(n);
  const stack = new Int32Array(n);
  let top = 0;
  const push = (i: number) => {
    if ((isBg[i] || mask[i]! < 0.5) && !outside[i]) {
      outside[i] = 1;
      stack[top++] = i;
    }
  };
  for (let x = 0; x < width; x++) {
    push(x);
    push((height - 1) * width + x);
  }
  for (let y = 0; y < height; y++) {
    push(y * width);
    push(y * width + width - 1);
  }
  while (top > 0) {
    const i = stack[--top]!;
    const x = i % width;
    if (x > 0) push(i - 1);
    if (x < width - 1) push(i + 1);
    if (i >= width) push(i - width);
    if (i < n - width) push(i + width);
  }

  // 2. Band along the outside edge where the model's soft alpha is kept.
  const nearOutside = dilate(outside, width, height, EDGE_BAND);

  // 3. Fill the enclosed components (4-connected, not outside) that the model partly kept.
  // `stack` is free again: use it as a queue whose prefix ends up holding the whole component.
  const seen = new Uint8Array(n);
  for (let start = 0; start < n; start++) {
    if (outside[start] || seen[start]) continue;
    let covered = 0;
    seen[start] = 1;
    stack[0] = start;
    let read = 0;
    let size = 1;
    const visit = (j: number) => {
      if (!outside[j] && !seen[j]) {
        seen[j] = 1;
        stack[size++] = j;
      }
    };
    while (read < size) {
      const i = stack[read++]!;
      if (mask[i]! >= 0.5) covered++;
      const x = i % width;
      if (x > 0) visit(i - 1);
      if (x < width - 1) visit(i + 1);
      if (i >= width) visit(i - width);
      if (i < n - width) visit(i + width);
    }
    if (covered < size * MIN_MODEL_COVERAGE) continue;
    for (let k = 0; k < size; k++) {
      const i = stack[k]!;
      if (!isBg[i] && !nearOutside[i] && rgba[i * 4 + 3] === 255) mask[i] = 1;
    }
  }
  return true;
}

function deviation(rgba: Uint8Array | Uint8ClampedArray, i: number, color: readonly number[]): number {
  return Math.max(
    Math.abs(rgba[i * 4]! - color[0]!),
    Math.abs(rgba[i * 4 + 1]! - color[1]!),
    Math.abs(rgba[i * 4 + 2]! - color[2]!),
  );
}

function median(values: number[]): number {
  const hist = new Uint32Array(256);
  for (const v of values) hist[v]!++;
  let seen = 0;
  for (let v = 0; v < 256; v++) {
    seen += hist[v]!;
    if (seen * 2 >= values.length) return v;
  }
  return 255;
}

/** Square (Chebyshev) dilation of a binary map, done as a separable max filter. */
function dilate(src: Uint8Array, width: number, height: number, r: number): Uint8Array {
  const tmp = new Uint8Array(src.length);
  const out = new Uint8Array(src.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let v = 0;
      for (let k = Math.max(0, x - r); k <= Math.min(width - 1, x + r) && !v; k++) v = src[y * width + k]!;
      tmp[y * width + x] = v;
    }
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let v = 0;
      for (let k = Math.max(0, y - r); k <= Math.min(height - 1, y + r) && !v; k++) v = tmp[k * width + x]!;
      out[y * width + x] = v;
    }
  }
  return out;
}
