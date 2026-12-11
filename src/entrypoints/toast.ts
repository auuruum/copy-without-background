// In-page progress toast. Injected into the top frame on demand (scripting.executeScript) when the
// user runs a job in this tab; renders inside a shadow root so page CSS can't reach it.
import rowsCss from '@/lib/ui/rows.css?inline';
import { PNG_PORT_PREFIX } from '@/lib/host/protocol';
import {
  JOB_COMMAND,
  TOAST_PORT,
  TOAST_UPDATE,
  isActive,
  type JobCommandMessage,
  type JobView,
  type ToastUpdate,
} from '@/lib/jobs/types';
import { copyFromHost } from '@/lib/output/page';
import { syncRows, type Translate } from '@/lib/ui/rows';

const TOAST_CSS = `
:host { all: initial; }
.rows {
  position: fixed;
  right: 16px;
  bottom: 16px;
  width: min(340px, calc(100vw - 32px));
  max-height: calc(100vh - 32px);
  overflow: auto;
}
.row { animation: enter 160ms ease-out; }
@keyframes enter { from { opacity: 0; transform: translateY(8px); } }
@media (prefers-reduced-motion: reduce) { .row { animation: none; } }
`;

const cache = new Map<string, string>();
/** Cached, because i18n stops working once an extension reload orphans this script. */
const t: Translate = (key, substitutions) => {
  const id = substitutions === undefined ? key : `${key}|${String(substitutions)}`;
  let text = cache.get(id);
  if (text === undefined) {
    try {
      text = browser.i18n.getMessage(key as never, substitutions);
      cache.set(id, text);
    } catch {
      text = '';
    }
  }
  return text;
};
// What the rows of an orphaned toast still need.
const ORPHAN_KEYS = ['errorInterrupted', 'buttonClose', 'buttonClickToCopy', 'buttonDownloadInstead'];

declare global {
  interface Window {
    /** The toast script loaded in this isolated world. `alive` is false once its extension context died. */
    cwbToast?: { alive(): boolean };
  }
}

/** False in a script orphaned by an extension reload or update: its extension APIs are gone. */
const contextAlive = () => {
  try {
    return Boolean(browser.runtime?.id);
  } catch {
    return false;
  }
};

export default defineUnlistedScript(() => {
  if (window.cwbToast?.alive()) return;
  window.cwbToast = { alive: contextAlive };
  for (const key of ORPHAN_KEYS) t(key);

  let host: HTMLElement | undefined;
  let list: HTMLElement | undefined;
  let jobs: JobView[] = [];
  let port: Browser.runtime.Port | undefined;
  let orphaned = false;

  const send = (jobId: string, command: JobCommandMessage['command']) => {
    if (orphaned || !contextAlive()) {
      orphaned = true;
      if (command === 'close') render(jobs.filter((j) => j.id !== jobId));
      return;
    }
    try {
      void browser.runtime
        .sendMessage({ type: JOB_COMMAND, jobId, command } satisfies JobCommandMessage)
        .catch(() => undefined);
    } catch {
      // The extension context is gone; the port's disconnect handles the rows.
    }
  };

  function mount(): HTMLElement {
    if (host?.isConnected && list) return list;
    // A toast left behind by an earlier, orphaned copy of this script.
    for (const stale of Array.from(document.querySelectorAll('cwb-toast'))) stale.remove();
    host = document.createElement('cwb-toast');
    for (const [name, value] of [
      ['all', 'initial'],
      ['position', 'fixed'],
      ['z-index', '2147483647'],
      ['inset', 'auto 0 0 auto'],
    ])
      host.style.setProperty(name!, value!, 'important');
    const root = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = rowsCss + TOAST_CSS;
    list = document.createElement('div');
    list.className = 'rows';
    list.setAttribute('role', 'status');
    list.setAttribute('aria-live', 'polite');
    list.setAttribute('aria-label', t('toastLabel'));
    root.append(style, list);
    document.documentElement.append(host);
    return list;
  }

  /** Holds a port to the background while jobs are unfinished, to notice it going away. */
  function watchBackground(): void {
    const active = jobs.some((j) => isActive(j.stage));
    if (active && !port && !orphaned) {
      try {
        port = browser.runtime.connect({ name: TOAST_PORT });
      } catch {
        return interrupt();
      }
      port.onDisconnect.addListener(() => {
        port = undefined;
        interrupt();
      });
    } else if (!active && port) {
      port.disconnect();
      port = undefined;
    }
  }

  /** The background is gone (extension reloaded or crashed): unfinished jobs won't report back. */
  function interrupt(): void {
    if (!contextAlive()) orphaned = true;
    render(
      jobs.map((j) =>
        isActive(j.stage)
          ? { ...j, stage: 'error', error: t('errorInterrupted'), cpuEstimateS: undefined }
          : j,
      ),
    );
  }

  function render(next: JobView[]): void {
    jobs = next;
    if (!next.length && !host?.isConnected) return;
    const rows = mount();
    syncRows(rows, next, t, {
      command: send,
      copy: (jobId) =>
        void copyFromHost(PNG_PORT_PREFIX + jobId).then((result) => {
          if (result.ok) send(jobId, 'copied');
        }),
    });
    if (!next.length) {
      host?.remove();
      host = undefined;
      list = undefined;
    }
    watchBackground();
  }

  browser.runtime.onMessage.addListener(
    (message: ToastUpdate, _sender, sendResponse: (ack: true) => void) => {
      if (message?.type !== TOAST_UPDATE) return;
      // The ack tells the background this document has a live toast script.
      sendResponse(true);
      render(message.jobs);
    },
  );
});
