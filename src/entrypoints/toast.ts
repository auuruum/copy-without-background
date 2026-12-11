// In-page progress toast. Injected into the top frame on demand (scripting.executeScript) when the
// user runs a job in this tab; renders inside a shadow root so page CSS can't reach it.
import rowsCss from '@/lib/ui/rows.css?inline';
import { PNG_PORT_PREFIX } from '@/lib/host/protocol';
import { JOB_COMMAND, TOAST_UPDATE, type JobCommandMessage, type ToastUpdate } from '@/lib/jobs/types';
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

const t: Translate = (key, substitutions) => browser.i18n.getMessage(key as never, substitutions);

const send = (jobId: string, command: JobCommandMessage['command']) =>
  void browser.runtime
    .sendMessage({ type: JOB_COMMAND, jobId, command } satisfies JobCommandMessage)
    .catch(() => undefined);

declare global {
  interface Window {
    cwbToastLoaded?: true;
  }
}

export default defineUnlistedScript(() => {
  if (window.cwbToastLoaded) return;
  window.cwbToastLoaded = true;

  let host: HTMLElement | undefined;
  let list: HTMLElement | undefined;

  function mount(): HTMLElement {
    if (host?.isConnected && list) return list;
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

  browser.runtime.onMessage.addListener(
    (message: ToastUpdate, _sender, sendResponse: (ack: true) => void) => {
      if (message?.type !== TOAST_UPDATE) return;
      // The ack tells the background this document has a live toast script.
      sendResponse(true);
      if (!message.jobs.length && !host?.isConnected) return;
      const rows = mount();
      syncRows(rows, message.jobs, t, {
        command: send,
        copy: (jobId) =>
          void copyFromHost(PNG_PORT_PREFIX + jobId).then((result) => {
            if (result.ok) send(jobId, 'copied');
          }),
      });
      if (!message.jobs.length) {
        host?.remove();
        host = undefined;
        list = undefined;
      }
    },
  );
});
