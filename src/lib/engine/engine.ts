import type { ModelDescriptor } from '../models';
import type { RgbaImage } from '../pipeline/tensor';
export type { Backend } from './protocol';
import type { Backend, FromWorker, LoadInfo, LoadRequest, RunInfo, RunOutput, RunRequest } from './protocol';

export interface WorkerLike {
  postMessage(message: unknown, transfer: Transferable[]): void;
  terminate(): void;
  addEventListener(type: 'message', listener: (event: MessageEvent<FromWorker>) => void): void;
  addEventListener(type: 'error', listener: (event: ErrorEvent) => void): void;
}

export interface EngineConfig {
  createWorker(): WorkerLike;
  /** Absolute URL of a file in the extension package, e.g. `models/x.onnx`. */
  resolveUrl(path: string): string;
  idleMs?: number;
}

export type EngineState = 'unloaded' | 'loading' | 'ready' | 'running';
export type EngineStage = 'loading-model' | 'removing-background' | 'cleaning-edges';

export interface RunOptions {
  model: ModelDescriptor;
  preferCpu: boolean;
  /** Defaults to `cutout`. */
  output?: RunOutput;
  /** `backend` comes with `removing-background`, once the model is loaded. */
  onStage?: (stage: EngineStage, backend?: Backend) => void;
}

export interface RunResult {
  mask?: Float32Array;
  png?: Blob;
  backend: Backend;
  fallbackReason?: string;
  threads: number;
  coldStart: boolean;
  timings: {
    loadMs?: number;
    preMs: number;
    inferMs: number;
    postMs: number;
    mattingMs?: number;
    encodeMs?: number;
  };
}

export const DEFAULT_IDLE_MS = 5 * 60_000;
export const ORT_FILES = { script: 'ort/ort.bundle.min.mjs', wasm: 'ort/ort-wasm-simd-threaded.jsep.wasm' };

interface Pending {
  resolve(value: LoadInfo | RunInfo): void;
  reject(error: Error): void;
  onStage?: (stage: EngineStage) => void;
}

/**
 * Owns one inference worker. Loads the model lazily on the first run, runs one job at a time,
 * and terminates the worker (freeing all model memory) after `idleMs` without runs.
 */
export class InferenceEngine {
  idleMs: number;
  #config: EngineConfig;
  #worker?: WorkerLike;
  #loaded?: { key: string; info: Promise<LoadInfo> };
  #pending = new Map<number, Pending>();
  #nextId = 1;
  #idleTimer?: ReturnType<typeof setTimeout>;
  #queue: Promise<unknown> = Promise.resolve();
  #state: EngineState = 'unloaded';
  #listeners = new Set<(state: EngineState) => void>();

  constructor(config: EngineConfig) {
    this.#config = config;
    this.idleMs = config.idleMs ?? DEFAULT_IDLE_MS;
  }

  get state(): EngineState {
    return this.#state;
  }

  onStateChange(listener: (state: EngineState) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** Loads (or reuses) the model with the given settings. `run` calls this itself. */
  load(model: ModelDescriptor, preferCpu: boolean): Promise<LoadInfo> {
    const key = `${model.id}|${preferCpu}`;
    if (this.#loaded?.key === key) return this.#loaded.info;
    this.unload();
    this.#setState('loading');
    const request: LoadRequest = {
      type: 'load',
      ortUrl: this.#config.resolveUrl(ORT_FILES.script),
      wasmUrl: this.#config.resolveUrl(ORT_FILES.wasm),
      modelUrl: this.#config.resolveUrl(
        model.source.kind === 'bundled' ? model.source.path : model.source.url,
      ),
      model,
      preferCpu,
    };
    const info = this.#call(request) as Promise<LoadInfo>;
    this.#loaded = { key, info };
    info.then(
      () => this.#setState('ready'),
      () => this.unload(),
    );
    return info;
  }

  /** Queues a run; jobs execute one at a time in call order. */
  run(image: RgbaImage, options: RunOptions): Promise<RunResult> {
    const result = this.#queue.then(() => this.#run(image, options));
    this.#queue = result.catch(() => undefined);
    return result;
  }

  unload(): void {
    clearTimeout(this.#idleTimer);
    this.#idleTimer = undefined;
    this.#worker?.terminate();
    this.#worker = undefined;
    this.#loaded = undefined;
    this.#rejectAll(new Error('Engine unloaded'));
    this.#setState('unloaded');
  }

  async #run(
    image: RgbaImage,
    { model, preferCpu, output = 'cutout', onStage }: RunOptions,
  ): Promise<RunResult> {
    clearTimeout(this.#idleTimer);
    const coldStart = this.#loaded?.key !== `${model.id}|${preferCpu}`;
    if (coldStart) onStage?.('loading-model');
    try {
      const load = await this.load(model, preferCpu);
      onStage?.('removing-background', load.backend);
      this.#setState('running');
      const request: RunRequest = { type: 'run', image, output };
      const run = (await this.#call(request, [image.data.buffer], onStage)) as RunInfo;
      this.#setState('ready');
      return {
        mask: run.mask,
        png: run.png,
        backend: run.backend,
        fallbackReason: run.fallbackReason ?? load.fallbackReason,
        threads: load.threads,
        coldStart,
        timings: {
          loadMs: coldStart ? load.loadMs : undefined,
          preMs: run.preMs,
          inferMs: run.inferMs,
          postMs: run.postMs,
          mattingMs: run.mattingMs,
          encodeMs: run.encodeMs,
        },
      };
    } finally {
      if (this.#worker) this.#armIdle();
    }
  }

  #armIdle(): void {
    clearTimeout(this.#idleTimer);
    this.#idleTimer = setTimeout(() => this.unload(), this.idleMs);
  }

  #call(
    request: LoadRequest | RunRequest,
    transfer: Transferable[] = [],
    onStage?: (stage: EngineStage) => void,
  ): Promise<LoadInfo | RunInfo> {
    const worker = this.#ensureWorker();
    const id = this.#nextId++;
    return new Promise((resolve, reject) => {
      this.#pending.set(id, { resolve, reject, onStage });
      worker.postMessage({ ...request, id }, transfer);
    });
  }

  #ensureWorker(): WorkerLike {
    if (this.#worker) return this.#worker;
    const worker = this.#config.createWorker();
    worker.addEventListener('message', ({ data }) => {
      const pending = this.#pending.get(data.id);
      if (!pending) return;
      if ('stage' in data) {
        pending.onStage?.(data.stage);
        return;
      }
      this.#pending.delete(data.id);
      if (data.ok) pending.resolve(data.result);
      else pending.reject(new Error(data.error));
    });
    // An uncaught error or OOM kills the worker's state: drop everything and reload next time.
    worker.addEventListener('error', (event) => {
      if (worker !== this.#worker) return;
      this.#rejectAll(new Error(event.message || 'Inference worker crashed'));
      this.unload();
    });
    this.#worker = worker;
    return worker;
  }

  #rejectAll(error: Error): void {
    const pending = [...this.#pending.values()];
    this.#pending.clear();
    for (const p of pending) p.reject(error);
  }

  #setState(state: EngineState): void {
    if (state === this.#state) return;
    this.#state = state;
    for (const listener of this.#listeners) listener(state);
  }
}
