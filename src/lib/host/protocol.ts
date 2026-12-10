import type { Backend, EngineState } from '../engine/engine';

/** Requests from the background to the inference host (offscreen document or Firefox background page). */
export type HostRequest =
  | { type: 'debug-run'; url: string; preferCpu: boolean }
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

export type HostResponse<T = unknown> = { ok: true; value: T } | { ok: false; error: string };

/** Envelope used on runtime messaging between the Chromium service worker and the offscreen document. */
export const OFFSCREEN_TARGET = 'cwb-offscreen';
export const OFFSCREEN_IDLE = 'cwb-offscreen-idle';
