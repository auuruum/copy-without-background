import { readdirSync, readFileSync } from 'node:fs';
import * as ort from 'onnxruntime-node';
import { PNG } from 'pngjs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ISNET } from '../../src/lib/models';
import { toInputTensor, toMask, type RgbaImage } from '../../src/lib/pipeline/tensor';

const DIR = 'tests/golden';
const MODELS = '.cache/models';
const FIXTURES = readdirSync(`${DIR}/fixtures`).filter((f) => f.endsWith('.png'));
const MIN_IOU = 0.98;

function readPng(path: string): RgbaImage {
  const png = PNG.sync.read(readFileSync(path));
  return { width: png.width, height: png.height, data: png.data };
}

function iou(a: ArrayLike<number>, b: ArrayLike<number>, threshold: number, bThreshold = threshold): number {
  let inter = 0;
  let union = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i]! >= threshold;
    const y = b[i]! >= bThreshold;
    if (x && y) inter++;
    if (x || y) union++;
  }
  return union === 0 ? 1 : inter / union;
}

async function predict(session: ort.InferenceSession, image: RgbaImage): Promise<Float32Array> {
  const size = ISNET.inputSize;
  const input = new ort.Tensor('float32', toInputTensor(image, ISNET), [1, 3, size, size]);
  const out = await session.run({ [ISNET.inputName]: input }, [ISNET.outputName]);
  return toMask(out[ISNET.outputName]!.data as Float32Array, ISNET, image.width, image.height);
}

let fp16: ort.InferenceSession;
let fp32: ort.InferenceSession;

beforeAll(async () => {
  fp16 = await ort.InferenceSession.create(`${MODELS}/isnet-general-use-fp16.onnx`);
  fp32 = await ort.InferenceSession.create(`${MODELS}/isnet-general-use.onnx`);
});

afterAll(async () => {
  await fp16?.release();
  await fp32?.release();
});

describe.each(FIXTURES)('%s', (file) => {
  const image = readPng(`${DIR}/fixtures/${file}`);
  const reference = readPng(`${DIR}/reference/${file}`);
  // The reference PNG is grayscale (decoded as RGBA): take the red channel, in 0–255.
  const refMask = reference.data.filter((_, i) => i % 4 === 0);

  it(`fp16 matches the rembg reference (IoU ≥ ${MIN_IOU})`, async () => {
    const mask = await predict(fp16, image);
    expect(mask).toHaveLength(image.width * image.height);
    const score = iou(mask, refMask, 0.5, 127.5);
    console.log(`${file}: IoU vs rembg = ${score.toFixed(4)}`);
    expect(score).toBeGreaterThanOrEqual(MIN_IOU);
  });

  it(`fp16 matches fp32 (IoU ≥ ${MIN_IOU})`, async () => {
    const [a, b] = [await predict(fp16, image), await predict(fp32, image)];
    const score = iou(a, b, 0.5);
    let maxDiff = 0;
    for (let i = 0; i < a.length; i++) maxDiff = Math.max(maxDiff, Math.abs(a[i]! - b[i]!));
    console.log(`${file}: IoU fp16 vs fp32 = ${score.toFixed(4)}, max |Δ| = ${maxDiff.toFixed(4)}`);
    expect(score).toBeGreaterThanOrEqual(MIN_IOU);
  });
});
