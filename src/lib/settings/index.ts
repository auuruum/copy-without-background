import { storage } from 'wxt/utils/storage';

/** Skip WebGPU even when available, e.g. when a GPU driver produces broken output. */
export const forceCpu = storage.defineItem<boolean>('local:forceCpu', { fallback: false });

/** Show the Save As dialog for downloads instead of saving silently to the Downloads folder. */
export const askWhereToSave = storage.defineItem<boolean>('local:askWhereToSave', { fallback: false });
