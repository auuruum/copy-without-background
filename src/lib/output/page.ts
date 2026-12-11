// Injected into the page frame with `scripting.executeScript`; must be self-contained.

export interface CopyResult {
  ok: boolean;
  error?: string;
}

/**
 * Chromium copy: streams the finished PNG from the offscreen host over a runtime port and writes
 * it with the async clipboard API, which needs a focused document (the service worker and the
 * offscreen document have none).
 */
export async function copyFromHost(portName: string): Promise<CopyResult> {
  const runtime = (globalThis as unknown as { chrome: typeof import('wxt/browser').browser }).chrome.runtime;
  const png = new Promise<Blob>((resolve, reject) => {
    const port = runtime.connect({ name: portName });
    const parts: Uint8Array<ArrayBuffer>[] = [];
    port.onMessage.addListener((message: { chunk?: string; done?: boolean; error?: string }) => {
      if (message.error) {
        reject(new Error(message.error));
        port.disconnect();
      }
      if (message.chunk) {
        const text = atob(message.chunk);
        const bytes = new Uint8Array(text.length);
        for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
        parts.push(bytes);
      }
      if (message.done) {
        resolve(new Blob(parts, { type: 'image/png' }));
        port.disconnect();
      }
    });
    port.onDisconnect.addListener(() => reject(new Error('Host disconnected')));
  });
  try {
    // Passing the promise lets the write start immediately (keeps a user activation, if any).
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: String(error) };
  }
}
