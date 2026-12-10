import type { ModelDescriptor } from '../models';
import type { RgbaImage } from '../pipeline/tensor';

export type Backend = 'webgpu' | 'wasm';

export interface LoadRequest {
  type: 'load';
  ortUrl: string;
  wasmUrl: string;
  modelUrl: string;
  model: ModelDescriptor;
  preferCpu: boolean;
}

/** `mask`: return the alpha mask. `cutout`: decontaminate edges and return a transparent PNG. */
export type RunOutput = 'mask' | 'cutout';

export interface RunRequest {
  type: 'run';
  image: RgbaImage;
  output: RunOutput;
}

export type ToWorker = (LoadRequest | RunRequest) & { id: number };

export interface LoadInfo {
  backend: Backend;
  /** Why WebGPU isn't used, when backend is `wasm`. */
  fallbackReason?: string;
  threads: number;
  loadMs: number;
}

export interface RunInfo {
  mask?: Float32Array;
  png?: Blob;
  /** Can differ from the loaded backend if WebGPU failed mid-run and the worker fell back to WASM. */
  backend: Backend;
  fallbackReason?: string;
  preMs: number;
  inferMs: number;
  postMs: number;
  mattingMs?: number;
  encodeMs?: number;
}

export type FromWorker =
  | { id: number; stage: 'cleaning-edges' }
  | { id: number; ok: true; result: LoadInfo | RunInfo }
  | { id: number; ok: false; error: string };
