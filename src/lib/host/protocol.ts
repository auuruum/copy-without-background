import type { ImageSource } from '../acquire';
import type { Backend, EngineStage, EngineState } from '../engine/engine';
import type { PipelineErrorCode } from '../pipeline/errors';

export type OutputAction = 'copy' | 'download';

/** Requests from the background to the inference host (offscreen document or Firefox background page). */
export type HostRequest =
  | {
      type: 'process';
      jobId: string;
      source: ImageSource;
      modelId: string;
      preferCpu: boolean;
      action: OutputAction;
    }
  | { type: 'release'; jobId: string }
  /** Discard the job's result at the next stage boundary. */
  | { type: 'cancel'; jobId: string }
  /** A blob URL for a stored result, e.g. for "Download instead" after a failed copy. */
  | { type: 'blob-url'; jobId: string }
  | { type: 'acquire'; source: ImageSource }
  | { type: 'debug-run'; url: string; preferCpu: boolean }
  | { type: 'status' }
  | { type: 'unload' }
  | { type: 'set-idle'; ms: number };

export interface ProcessResult {
  width: number;
  height: number;
  filename: string;
  backend: Backend;
  fallbackReason?: string;
  timings: Record<string, number | undefined>;
  pngSize: number;
  /** `download`: a blob URL owned by the host, valid until `release`. */
  blobUrl?: string;
  /** `copy` on Firefox: the host already wrote the clipboard. */
  copied?: boolean;
}

export interface StoredBlobUrl {
  blobUrl: string;
  filename: string;
}

export interface AcquireResult {
  width: number;
  height: number;
  filename: string;
  mime: string;
}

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
  results: number;
}

export type HostResponse<T = unknown> =
  { ok: true; value: T } | { ok: false; error: string; code?: PipelineErrorCode };

/** Stage updates the host sends to the background while processing a job. */
export interface HostStageMessage {
  type: typeof HOST_STAGE;
  jobId: string;
  stage: EngineStage;
  backend?: Backend;
}

/** Runtime-messaging envelope between the Chromium service worker and the offscreen document. */
export const OFFSCREEN_TARGET = 'cwb-offscreen';
export const OFFSCREEN_IDLE = 'cwb-offscreen-idle';
export const HOST_STAGE = 'cwb-host-stage';
/** Port name prefix a page script uses to stream a finished PNG from the host (Chromium copy). */
export const PNG_PORT_PREFIX = 'cwb-png:';
/** base64 characters per port message; keeps each message far below Chromium's 64 MB limit. */
export const PNG_CHUNK_CHARS = 8 * 1024 * 1024;
