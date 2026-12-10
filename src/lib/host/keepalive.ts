/**
 * Firefox's MV3 background is an event page that gets suspended after ~30 s without extension
 * events, which would kill the inference worker mid-job. While the engine holds a model (running,
 * or within its idle-unload window), call an extension API periodically to keep the page alive.
 */
export function keepAliveWhile(
  active: () => boolean,
  onChange: (listener: () => void) => void,
  intervalMs = 20_000,
) {
  let timer: ReturnType<typeof setInterval> | undefined;
  onChange(() => {
    if (active() && !timer) {
      timer = setInterval(() => void browser.runtime.getPlatformInfo(), intervalMs);
    } else if (!active() && timer) {
      clearInterval(timer);
      timer = undefined;
    }
  });
}
