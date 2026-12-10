import { storage } from 'wxt/utils/storage';

/** Skip WebGPU even when available, e.g. when a GPU driver produces broken output. */
export const forceCpu = storage.defineItem<boolean>('local:forceCpu', { fallback: false });
