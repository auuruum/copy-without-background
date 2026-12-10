/**
 * In-place separable box blur with a (2·radius+1)² window. Near the borders the average is taken
 * over the in-bounds pixels only. `tmp` must have the same length as `data`.
 */
export function boxBlur(
  data: Float32Array,
  width: number,
  height: number,
  radius: number,
  tmp: Float32Array,
): void {
  if (radius <= 0) return;
  // Horizontal: data → tmp
  for (let y = 0; y < height; y++) {
    const row = y * width;
    let sum = 0;
    const r0 = Math.min(radius, width - 1);
    for (let x = 0; x <= r0; x++) sum += data[row + x]!;
    for (let x = 0; x < width; x++) {
      const lo = Math.max(0, x - radius);
      const hi = Math.min(width - 1, x + radius);
      tmp[row + x] = sum / (hi - lo + 1);
      const add = x + radius + 1;
      const sub = x - radius;
      if (add < width) sum += data[row + add]!;
      if (sub >= 0) sum -= data[row + sub]!;
    }
  }
  // Vertical: tmp → data, one column at a time but with all columns advanced per row for cache locality.
  const sums = new Float64Array(width);
  const r0 = Math.min(radius, height - 1);
  for (let y = 0; y <= r0; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) sums[x]! += tmp[row + x]!;
  }
  for (let y = 0; y < height; y++) {
    const lo = Math.max(0, y - radius);
    const hi = Math.min(height - 1, y + radius);
    const inv = 1 / (hi - lo + 1);
    const row = y * width;
    for (let x = 0; x < width; x++) data[row + x] = sums[x]! * inv;
    const add = y + radius + 1;
    const sub = y - radius;
    if (add < height) {
      const r = add * width;
      for (let x = 0; x < width; x++) sums[x]! += tmp[r + x]!;
    }
    if (sub >= 0) {
      const r = sub * width;
      for (let x = 0; x < width; x++) sums[x]! -= tmp[r + x]!;
    }
  }
}
