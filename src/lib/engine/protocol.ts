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

export interface RunRequest {
  type: 'run';
  image: RgbaImage;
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
  mask: Float32Array;
  /** Can differ from the loaded backend if WebGPU failed mid-run and the worker fell back to WASM. */
  backend: Backend;
  fallbackReason?: string;
  preMs: number;
  inferMs: number;
  postMs: number;
}

export type FromWorker =
  { id: number; ok: true; result: LoadInfo | RunInfo } | { id: number; ok: false; error: string };
