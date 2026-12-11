import { TOAST_UPDATE, isActive, type JobView, type ToastUpdate } from '../jobs/types';

async function sendToToast(tabId: number, jobs: JobView[]): Promise<boolean> {
  try {
    const ack = await browser.tabs.sendMessage(tabId, { type: TOAST_UPDATE, jobs } satisfies ToastUpdate, {
      frameId: 0,
    });
    return ack === true;
  } catch {
    return false;
  }
}

async function injectToast(tabId: number): Promise<boolean> {
  try {
    await browser.scripting.executeScript({ target: { tabId, frameIds: [0] }, files: ['/toast.js'] });
    return true;
  } catch {
    return false;
  }
}

async function setBadge(tabId: number, jobs: JobView[]): Promise<void> {
  const active = jobs.some((j) => isActive(j.stage));
  const failed = jobs.find((j) => j.stage === 'error' || j.stage === 'copy-failed');
  const text = active ? '…' : failed ? '!' : jobs.length ? '✓' : '';
  const color = failed && !active ? '#d93025' : '#1a73e8';
  const title = failed?.error ?? (failed ? browser.i18n.getMessage('badgeCopyFailed') : '');
  try {
    await browser.action.setBadgeBackgroundColor({ tabId, color });
    await browser.action.setBadgeText({ tabId, text });
    await browser.action.setTitle({ tabId, title: title || browser.i18n.getMessage('extName') });
  } catch {
    // The tab is gone.
  }
}

/**
 * Shows job progress in the tab: an in-page toast in the top frame, injected on first use, or the
 * toolbar badge on pages where extensions can't inject (about:, stores, PDF viewer, view-source:).
 */
export function createFeedback() {
  const badgeTabs = new Set<number>();
  const queues = new Map<number, Promise<void>>();

  async function show(tabId: number, jobs: JobView[]): Promise<void> {
    if (!badgeTabs.has(tabId)) {
      if (await sendToToast(tabId, jobs)) return;
      // Nothing to show and no toast: don't inject just to hide it.
      if (!jobs.length) return;
      if ((await injectToast(tabId)) && (await sendToToast(tabId, jobs))) return;
      badgeTabs.add(tabId);
    }
    await setBadge(tabId, jobs);
  }

  return {
    /** Updates are applied in order per tab. */
    render(tabId: number, jobs: JobView[]): void {
      const next = (queues.get(tabId) ?? Promise.resolve()).then(() => show(tabId, jobs));
      queues.set(tabId, next);
      void next.finally(() => {
        if (queues.get(tabId) === next) queues.delete(tabId);
      });
    },
    /** The tab navigated: a new document has no toast yet, and may allow injection again. */
    reset(tabId: number): void {
      badgeTabs.delete(tabId);
    },
    forget(tabId: number): void {
      badgeTabs.delete(tabId);
      queues.delete(tabId);
    },
  };
}
