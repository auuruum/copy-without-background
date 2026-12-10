// Chromium inference host. The service worker has no DOM or Worker support for this, so it
// forwards host requests here; this document owns the engine and its worker.
import { createLocalHost } from '@/lib/host/local';
import { errorCode } from '@/lib/pipeline/errors';
import { OFFSCREEN_IDLE, OFFSCREEN_TARGET, type HostRequest, type HostResponse } from '@/lib/host/protocol';

const host = createLocalHost();

// After the idle unload, ask the service worker to close this document too.
host.engine.onStateChange((state) => {
  if (state === 'unloaded') void browser.runtime.sendMessage({ type: OFFSCREEN_IDLE }).catch(() => undefined);
});

browser.runtime.onMessage.addListener(
  (message: { target?: string; request: HostRequest }, _sender, sendResponse: (r: HostResponse) => void) => {
    if (message?.target !== OFFSCREEN_TARGET) return false;
    host.handle(message.request).then(
      (value) => sendResponse({ ok: true, value }),
      (error: unknown) =>
        sendResponse({
          ok: false,
          error: error instanceof Error ? error.message : String(error),
          code: errorCode(error),
        }),
    );
    return true;
  },
);
