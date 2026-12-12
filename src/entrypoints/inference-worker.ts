// Dedicated inference worker. Started by InferenceEngine from the offscreen document (Chromium)
// or the background page (Firefox). Extension APIs aren't available here: URLs come in the load request.
import type * as OrtModule from 'onnxruntime-web';
import type {
  Backend,
  FromWorker,
  LoadInfo,
  LoadRequest,
  RunInfo,
  RunRequest,
  ToWorker,
} from '@/lib/engine/protocol';
import { decontaminate } from '@/lib/matting/blur-fusion';
import { fillEnclosedForeground } from '@/lib/matting/solid-background';
import type { ModelDescriptor } from '@/lib/models';
import { toInputTensor, toMask, type RgbaImage } from '@/lib/pipeline/tensor';

type Ort = typeof OrtModule;

interface GpuAdapterLike {
  features: { has(name: string): boolean };
}
interface GpuLike {
  requestAdapter(options?: { powerPreference?: string }): Promise<GpuAdapterLike | null>;
}

let ort: Ort | undefined;
let loaded:
  | { request: LoadRequest; session: OrtModule.InferenceSession; backend: Backend; fallbackReason?: string }
  | undefined;

async function pickBackend(
  preferCpu: boolean,
): Promise<{ backend: Backend; reason?: string; adapter?: GpuAdapterLike }> {
  if (preferCpu) return { backend: 'wasm', reason: 'forced-cpu' };
  const gpu = (navigator as Navigator & { gpu?: GpuLike }).gpu;
  if (!gpu) return { backend: 'wasm', reason: 'no-webgpu' };
  const adapter = await gpu.requestAdapter({ powerPreference: 'high-performance' }).catch(() => null);
  if (!adapter) return { backend: 'wasm', reason: 'no-adapter' };
  // The bundled model is fp16; without shader-f16 WebGPU can't run it natively.
  if (!adapter.features.has('shader-f16')) return { backend: 'wasm', reason: 'no-shader-f16' };
  return { backend: 'webgpu', adapter };
}

async function createSession(runtime: Ort, bytes: Uint8Array, backend: Backend) {
  return runtime.InferenceSession.create(bytes, {
    executionProviders: [backend],
    graphOptimizationLevel: 'all',
  });
}

async function load(request: LoadRequest): Promise<LoadInfo> {
  const start = performance.now();
  if (!ort) {
    ort = (await import(/* @vite-ignore */ request.ortUrl)) as Ort;
    ort.env.wasm.wasmPaths = { wasm: request.wasmUrl };
    ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
    ort.env.wasm.proxy = false;
  }
  const response = await fetch(request.modelUrl);
  if (!response.ok) throw new Error(`Model fetch failed: HTTP ${response.status}`);
  const bytes = new Uint8Array(await response.arrayBuffer());

  let { backend, reason, adapter } = await pickBackend(request.preferCpu);
  let session: OrtModule.InferenceSession;
  if (backend === 'webgpu') {
    try {
      ort.env.webgpu.adapter = adapter as never;
      session = await createSession(ort, bytes, 'webgpu');
    } catch (error) {
      backend = 'wasm';
      reason = `webgpu-error: ${String(error)}`;
      session = await createSession(ort, bytes, 'wasm');
    }
  } else {
    session = await createSession(ort, bytes, 'wasm');
  }
  loaded = { request, session, backend, fallbackReason: reason };
  return {
    backend,
    fallbackReason: reason,
    threads: ort.env.wasm.numThreads ?? 1,
    loadMs: performance.now() - start,
  };
}

async function infer(
  runtime: Ort,
  session: OrtModule.InferenceSession,
  model: ModelDescriptor,
  input: Float32Array,
) {
  const size = model.inputSize;
  const feeds = { [model.inputName]: new runtime.Tensor('float32', input, [1, 3, size, size]) };
  const outputs = await session.run(feeds, [model.outputName]);
  const tensor = outputs[model.outputName]!;
  const data = tensor.data as Float32Array;
  // A broken GPU driver can produce garbage instead of failing; treat NaN as an error.
  for (const v of data) {
    if (Number.isNaN(v)) {
      tensor.dispose();
      throw new Error('Model output contains NaN');
    }
  }
  return { data, dispose: () => tensor.dispose() };
}

async function run({ image, output: wanted }: RunRequest, onEdges: () => void): Promise<RunInfo> {
  if (!ort || !loaded) throw new Error('Model not loaded');
  const { model } = loaded.request;
  const t0 = performance.now();
  const input = toInputTensor(image, model);
  const t1 = performance.now();
  let output;
  try {
    output = await infer(ort, loaded.session, model, input);
  } catch (error) {
    if (loaded.backend !== 'webgpu') throw error;
    // WebGPU failed at run time: switch this worker to WASM for good and retry once.
    await loaded.session.release().catch(() => undefined);
    const bytes = new Uint8Array(await (await fetch(loaded.request.modelUrl)).arrayBuffer());
    loaded = {
      ...loaded,
      session: await createSession(ort, bytes, 'wasm'),
      backend: 'wasm',
      fallbackReason: `webgpu-error: ${String(error)}`,
    };
    output = await infer(ort, loaded.session, model, input);
  }
  const t2 = performance.now();
  const mask = toMask(output.data, model, image.width, image.height);
  output.dispose();
  fillEnclosedForeground(image.data, mask, image.width, image.height);
  const t3 = performance.now();
  const info: RunInfo = {
    backend: loaded.backend,
    fallbackReason: loaded.fallbackReason,
    preMs: t1 - t0,
    inferMs: t2 - t1,
    postMs: t3 - t2,
  };
  if (wanted === 'mask') return { ...info, mask };

  onEdges();
  decontaminate(image.data, mask, image.width, image.height);
  const t4 = performance.now();
  return { ...info, png: await encodePng(image), mattingMs: t4 - t3, encodeMs: performance.now() - t4 };
}

async function encodePng({ width, height, data }: RgbaImage): Promise<Blob> {
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error(`No 2D canvas for ${width}×${height}`);
  const pixels = new Uint8ClampedArray(data.buffer as ArrayBuffer, data.byteOffset, data.byteLength);
  ctx.putImageData(new ImageData(pixels, width, height), 0, 0);
  return canvas.convertToBlob({ type: 'image/png' });
}

export default defineUnlistedScript(() => {
  const scope = self as unknown as { postMessage(message: FromWorker, transfer: Transferable[]): void };
  self.addEventListener('message', async ({ data }: MessageEvent<ToWorker>) => {
    let reply: FromWorker;
    try {
      if (data.type === 'load') {
        reply = { id: data.id, ok: true, result: await load(data) };
      } else {
        const result = await run(data, () => scope.postMessage({ id: data.id, stage: 'cleaning-edges' }, []));
        reply = { id: data.id, ok: true, result };
        scope.postMessage(reply, result.mask ? [result.mask.buffer] : []);
        return;
      }
    } catch (error) {
      reply = { id: data.id, ok: false, error: error instanceof Error ? error.message : String(error) };
    }
    scope.postMessage(reply, []);
  });
});
