import type { ImageSource } from '../acquire';
import { InferenceEngine, type Backend, type EngineStage, type WorkerLike } from '../engine/engine';
import { DEFAULT_MODEL_ID, getModel } from '../models';
import { PipelineError, errorCode } from '../pipeline/errors';
import { loadImage } from '../pipeline/load';
import type {
  AcquireResult,
  StoredBlobUrl,
  DebugRunResult,
  HostRequest,
  HostStatus,
  OutputAction,
  ProcessResult,
} from './protocol';

export function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Finished PNGs wait here for the download to finish or for a copy (including the click-to-copy fallback). */
const RESULT_TTL_MS = 10 * 60_000;

interface StoredResult {
  png: Blob;
  filename: string;
  blobUrl?: string;
  timer: ReturnType<typeof setTimeout>;
}

export interface HostHooks {
  /** Stage updates for the job's UI. */
  onStage?(jobId: string, stage: EngineStage, backend?: Backend): void;
  /** Firefox: write the PNG to the clipboard from the host itself. */
  writeClipboard?(png: Blob): Promise<void>;
}

/** The inference host: lives in a DOM context and owns the engine (and its worker) and the results. */
export function createLocalHost(hooks: HostHooks = {}) {
  const engine = new InferenceEngine({
    createWorker: () =>
      new Worker(browser.runtime.getURL('/inference-worker.js'), { type: 'module' }) as unknown as WorkerLike,
    resolveUrl: (path) => browser.runtime.getURL(`/${path}` as '/'),
  });
  const results = new Map<string, StoredResult>();
  const cancelled = new Set<string>();
  const throwIfCancelled = (jobId: string) => {
    if (cancelled.delete(jobId)) throw new PipelineError('cancelled');
  };
  const idleListeners = new Set<() => void>();
  const notifyIfIdle = () => {
    if (engine.state === 'unloaded' && results.size === 0) for (const l of idleListeners) l();
  };
  engine.onStateChange(notifyIfIdle);

  function release(jobId: string): void {
    const stored = results.get(jobId);
    if (!stored) return;
    clearTimeout(stored.timer);
    if (stored.blobUrl) URL.revokeObjectURL(stored.blobUrl);
    results.delete(jobId);
    cancelled.delete(jobId);
    notifyIfIdle();
  }

  /** A cancelled job always ends as `cancelled`, whatever else went wrong, and leaves no state behind. */
  async function process(...args: Parameters<typeof processJob>): Promise<ProcessResult> {
    const jobId = args[0];
    try {
      return await processJob(...args);
    } catch (error) {
      throwIfCancelled(jobId);
      throw error;
    }
  }

  async function processJob(
    jobId: string,
    source: ImageSource,
    modelId: string,
    preferCpu: boolean,
    action: OutputAction,
  ): Promise<ProcessResult> {
    const t0 = performance.now();
    const { image, filename } = await loadImage(source);
    const loadImageMs = performance.now() - t0;
    throwIfCancelled(jobId);
    const { width, height } = image;
    const model = getModel(modelId) ?? getModel(DEFAULT_MODEL_ID)!;
    const run = await engine
      .run(image, {
        model,
        preferCpu,
        onStage: (stage, backend) => {
          if (!cancelled.has(jobId)) hooks.onStage?.(jobId, stage, backend);
        },
      })
      .catch((error: unknown) => {
        // Engine failures aren't about how the image was fetched: don't retry other fetch routes.
        throw errorCode(error)
          ? error
          : new PipelineError('engine', error instanceof Error ? error.message : String(error));
      });
    throwIfCancelled(jobId);
    const png = run.png!;
    const timings = { loadImageMs, ...run.timings };
    console.info(`[cwb] ${filename} ${width}×${height} on ${run.backend}`, timings);
    const result: ProcessResult = {
      width,
      height,
      filename,
      backend: run.backend,
      fallbackReason: run.fallbackReason,
      timings,
      pngSize: png.size,
    };
    const stored: StoredResult = { png, filename, timer: setTimeout(() => release(jobId), RESULT_TTL_MS) };
    results.set(jobId, stored);
    if (action === 'download') {
      stored.blobUrl = URL.createObjectURL(png);
      result.blobUrl = stored.blobUrl;
    } else if (hooks.writeClipboard) {
      try {
        await hooks.writeClipboard(png);
      } catch (error) {
        throw new PipelineError('clipboard', String(error));
      } finally {
        release(jobId);
      }
      result.copied = true;
    }
    return result;
  }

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

  async function handle(request: HostRequest): Promise<unknown> {
    switch (request.type) {
      case 'process':
        return process(request.jobId, request.source, request.modelId, request.preferCpu, request.action);
      case 'release':
        release(request.jobId);
        return null;
      case 'cancel':
        if (results.has(request.jobId)) release(request.jobId);
        else {
          // Consumed at the job's next stage boundary; the timer covers jobs that never reach one.
          cancelled.add(request.jobId);
          setTimeout(() => cancelled.delete(request.jobId), RESULT_TTL_MS);
        }
        return null;
      case 'blob-url': {
        const stored = results.get(request.jobId);
        if (!stored) throw new PipelineError('expired');
        stored.blobUrl ??= URL.createObjectURL(stored.png);
        return { blobUrl: stored.blobUrl, filename: stored.filename } satisfies StoredBlobUrl;
      }
      case 'acquire': {
        const { image, filename, mime } = await loadImage(request.source);
        return { width: image.width, height: image.height, filename, mime } satisfies AcquireResult;
      }
      case 'debug-run':
        return debugRun(request.url, request.preferCpu);
      case 'status':
        return { state: engine.state, idleMs: engine.idleMs, results: results.size } satisfies HostStatus;
      case 'unload':
        engine.unload();
        return null;
      case 'set-idle':
        engine.idleMs = request.ms;
        return null;
    }
  }

  return {
    engine,
    handle,
    /** The PNG of a finished job, if it hasn't been released or expired. */
    result: (jobId: string) => results.get(jobId)?.png,
    /** Called when the model is unloaded and no results are pending. */
    onIdle: (listener: () => void) => idleListeners.add(listener),
    release,
  };
}

export type LocalHost = ReturnType<typeof createLocalHost>;
