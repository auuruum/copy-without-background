import { describe, expect, it } from 'vitest';
import { ISNET, type ModelDescriptor } from '../models';
import { toInputTensor, toMask } from './tensor';

const tiny: ModelDescriptor = { ...ISNET, inputSize: 2 };

describe('toInputTensor', () => {
  it('scales by the image max and applies mean/std in NCHW order', () => {
    // 2×2 RGBA: max channel value is 200.
    const data = Uint8Array.from([200, 100, 0, 255, 200, 100, 0, 255, 200, 100, 0, 255, 200, 100, 0, 255]);
    const t = toInputTensor({ width: 2, height: 2, data }, tiny);
    expect(Array.from(t)).toEqual([0.5, 0.5, 0.5, 0.5, 0, 0, 0, 0, -0.5, -0.5, -0.5, -0.5]);
  });

  it('handles an all-black image without dividing by zero', () => {
    const t = toInputTensor({ width: 2, height: 2, data: new Uint8Array(16) }, tiny);
    for (const v of t) expect(v).toBe(-0.5);
  });
});

describe('toMask', () => {
  it('min-max normalizes and resizes to the original size', () => {
    const m = toMask(Float32Array.from([2, 2, 4, 4]), tiny, 2, 4);
    expect(m).toHaveLength(8);
    expect(m[0]).toBe(0);
    expect(m[7]).toBe(1);
  });

  it('applies sigmoid before normalizing for logit models', () => {
    const m = toMask(Float32Array.from([-10, 0, 0, 10]), { ...tiny, outputActivation: 'sigmoid' }, 2, 2);
    expect(m[1]).toBeCloseTo(0.5, 3);
  });
});
