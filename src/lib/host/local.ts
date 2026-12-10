import { InferenceEngine, type WorkerLike } from '../engine/engine';
import { DEFAULT_MODEL_ID, getModel } from '../models';
import { loadImage } from '../pipeline/load';
import type { ImageSource } from '../acquire';
import type { AcquireResult, DebugRunResult, HostRequest, HostStatus, ProcessResult } from './protocol';

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** The inference host: lives in a DOM context and owns the engine (and its worker). */
export function createLocalHost() {
  const engine = new InferenceEngine({
    createWorker: () =>
      new Worker(browser.runtime.getURL('/inference-worker.js'), { type: 'module' }) as unknown as WorkerLike,
    resolveUrl: (path) => browser.runtime.getURL(`/${path}` as '/'),
  });

  async function debugRun(url: string, preferCpu: boolean): Promise<DebugRunResult> {
    const t0 = performance.now();
    const { image } = await loadImage({ fetchUrl: url, originalUrl: url });
    const decodeMs = performance.now() - t0;
    const { width, height } = image;
    const model = getModel(DEFAULT_MODEL_ID)!;
    const result = await engine.run(image, { model, preferCpu, output: 'mask' });
    const timings = { decodeMs, ...result.timings };
    console.info(`[cwb] ${width}×${height} on ${result.backend} (${result.threads} threads)`, timings);
    const quantized = Uint8Array.from(result.mask!, (v) => Math.round(v * 255));
    return {
      width,
      height,
      backend: result.backend,
      fallbackReason: result.fallbackReason,
      threads: result.threads,
      coldStart: result.coldStart,
      timings,
      maskBase64: toBase64(quantized),
    };
  }

  async function process(source: ImageSource, preferCpu: boolean): Promise<ProcessResult> {
    const t0 = performance.now();
    const { image, filename } = await loadImage(source);
    const loadImageMs = performance.now() - t0;
    const { width, height } = image;
    const model = getModel(DEFAULT_MODEL_ID)!;
    const stages: string[] = [];
    const result = await engine.run(image, { model, preferCpu, onStage: (s) => stages.push(s) });
    const png = result.png!;
    const timings = { loadImageMs, ...result.timings };
    console.info(`[cwb] ${filename} ${width}×${height} on ${result.backend}`, timings);
    const head = new Uint8Array(await png.slice(0, 33).arrayBuffer());
    return {
      width,
      height,
      filename,
      backend: result.backend,
      stages,
      timings,
      pngSize: png.size,
      pngHeadBase64: toBase64(head),
    };
  }

  async function handle(request: HostRequest): Promise<unknown> {
    switch (request.type) {
      case 'debug-run':
        return debugRun(request.url, request.preferCpu);
      case 'process':
        return process(request.source, request.preferCpu);
      case 'acquire': {
        const { image, filename, mime } = await loadImage(request.source);
        return { width: image.width, height: image.height, filename, mime } satisfies AcquireResult;
      }
      case 'status':
        return { state: engine.state, idleMs: engine.idleMs } satisfies HostStatus;
      case 'unload':
        engine.unload();
        return null;
      case 'set-idle':
        engine.idleMs = request.ms;
        return null;
    }
  }

  return { engine, handle };
}

export type LocalHost = ReturnType<typeof createLocalHost>;
