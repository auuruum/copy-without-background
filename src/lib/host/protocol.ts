import type { ImageSource } from '../acquire';
import type { Backend, EngineState } from '../engine/engine';
import type { PipelineErrorCode } from '../pipeline/errors';

/** Requests from the background to the inference host (offscreen document or Firefox background page). */
export type HostRequest =
  | { type: 'debug-run'; url: string; preferCpu: boolean }
  | { type: 'acquire'; source: ImageSource }
  | { type: 'process'; source: ImageSource; preferCpu: boolean }
  | { type: 'status' }
  | { type: 'unload' }
  | { type: 'set-idle'; ms: number };

export interface DebugRunResult {
  width: number;
  height: number;
  backend: Backend;
  fallbackReason?: string;
  threads: number;
  coldStart: boolean;
  timings: { decodeMs: number; loadMs?: number; preMs: number; inferMs: number; postMs: number };
  /** The mask quantized to 0–255, base64-encoded. */
  maskBase64: string;
}

export interface HostStatus {
  state: EngineState;
  idleMs: number;
}

/** Debug summary of a full run; M6 replaces it with the copy/download outputs. */
export interface ProcessResult {
  width: number;
  height: number;
  filename: string;
  backend: Backend;
  stages: string[];
  timings: Record<string, number | undefined>;
  pngSize: number;
  /** Signature + IHDR chunk of the PNG, for checking dimensions and color type. */
  pngHeadBase64: string;
}

export interface AcquireResult {
  width: number;
  height: number;
  filename: string;
  mime: string;
}

export type HostResponse<T = unknown> =
  { ok: true; value: T } | { ok: false; error: string; code?: PipelineErrorCode };

/** Envelope used on runtime messaging between the Chromium service worker and the offscreen document. */
export const OFFSCREEN_TARGET = 'cwb-offscreen';
export const OFFSCREEN_IDLE = 'cwb-offscreen-idle';
