/**
 * Keeps the background alive while there is work. Firefox suspends its MV3 event page and Chromium
 * stops its service worker after ~30 s without extension events; either would lose the job queue
 * (and, on Firefox, kill the inference worker) mid-job. Calling an extension API resets that timer.
 * Call the returned `update` whenever `active()` may have changed.
 */
export function createKeepAlive(active: () => boolean, intervalMs = 20_000): () => void {
  let timer: ReturnType<typeof setInterval> | undefined;
  return () => {
    if (active() && !timer) {
      timer = setInterval(() => void browser.runtime.getPlatformInfo(), intervalMs);
    } else if (!active() && timer) {
      clearInterval(timer);
      timer = undefined;
    }
  };
}
