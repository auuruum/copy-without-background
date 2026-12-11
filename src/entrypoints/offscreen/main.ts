// Chromium inference host. The service worker has no DOM or Worker support for this, so it
// forwards host requests here; this document owns the engine, its worker and the finished PNGs.
import { createLocalHost, toBase64 } from '@/lib/host/local';
import {
  HOST_STAGE,
  OFFSCREEN_IDLE,
  OFFSCREEN_TARGET,
  PNG_CHUNK_CHARS,
  PNG_PORT_PREFIX,
  type HostRequest,
  type HostResponse,
  type HostStageMessage,
} from '@/lib/host/protocol';
import { errorCode } from '@/lib/pipeline/errors';

const host = createLocalHost({
  onStage: (jobId, stage, backend) =>
    void browser.runtime
      .sendMessage({ type: HOST_STAGE, jobId, stage, backend } satisfies HostStageMessage)
      .catch(() => undefined),
});

// Once the model is unloaded and no result is waiting, ask the service worker to close this document.
host.onIdle(() => void browser.runtime.sendMessage({ type: OFFSCREEN_IDLE }).catch(() => undefined));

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

// A page script copying a result streams the PNG directly from here, in base64 chunks: runtime
// messages are JSON-serialized and capped at 64 MB, and a photo-sized PNG can exceed that as base64.
browser.runtime.onConnect.addListener(async (port) => {
  // The toast's port is for the service worker. Don't disconnect it: that would close it for both.
  if (!port.name.startsWith(PNG_PORT_PREFIX)) return;
  const png = host.result(port.name.slice(PNG_PORT_PREFIX.length));
  if (!png) {
    port.postMessage({ error: 'Result expired' });
    return;
  }
  const base64 = toBase64(new Uint8Array(await png.arrayBuffer()));
  for (let i = 0; i < base64.length; i += PNG_CHUNK_CHARS) {
    port.postMessage({ chunk: base64.slice(i, i + PNG_CHUNK_CHARS) });
  }
  port.postMessage({ done: true });
});
