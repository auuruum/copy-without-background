import { storage } from 'wxt/utils/storage';
import type { Backend } from '../engine/engine';
import { DEFAULT_MODEL_ID } from '../models';

/** Skip WebGPU even when available, e.g. when a GPU driver produces broken output. */
export const forceCpu = storage.defineItem<boolean>('local:forceCpu', { fallback: false });

/** Show the Save As dialog for downloads instead of saving silently to the Downloads folder. */
export const askWhereToSave = storage.defineItem<boolean>('local:askWhereToSave', { fallback: false });

export const selectedModel = storage.defineItem<string>('local:selectedModel', {
  fallback: DEFAULT_MODEL_ID,
});

/** Moving average of measured CPU (WASM) processing time per image, for the toast's estimate. */
export const cpuJobMs = storage.defineItem<number | null>('local:cpuJobMs', { fallback: null });

/** The backend the last job ran on (this browser session), for the popup's status line. */
export const lastBackend = storage.defineItem<{ backend: Backend; fallbackReason?: string } | null>(
  'session:lastBackend',
  { fallback: null },
);
