import type { ClickTarget } from '../acquire';
import { PNG_PORT_PREFIX } from '../host/protocol';
import { copyFromHost, type CopyResult } from './page';

export interface DownloadOutcome {
  state: 'complete' | 'interrupted';
  /** Absolute path chosen by the browser (after uniquifying). */
  path?: string;
  error?: string;
}

/**
 * Starts the download and resolves when it completes or is interrupted. The caller releases the
 * blob URL only then: Firefox fails downloads whose blob URL is revoked early.
 */
export async function downloadPng(url: string, filename: string, saveAs: boolean): Promise<DownloadOutcome> {
  let id: number;
  try {
    id = await browser.downloads.download({ url, filename, saveAs, conflictAction: 'uniquify' });
  } catch (error) {
    // E.g. the user cancelled the Save As dialog (Firefox throws here).
    return { state: 'interrupted', error: String(error) };
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = async () => {
      const [item] = await browser.downloads.search({ id });
      if (settled || !item || item.state === 'in_progress') return;
      settled = true;
      browser.downloads.onChanged.removeListener(listener);
      resolve({ state: item.state, path: item.filename || undefined, error: item.error });
    };
    const listener = (delta: { id: number; state?: { current?: string } }) => {
      if (delta.id === id && delta.state?.current && delta.state.current !== 'in_progress') void finish();
    };
    browser.downloads.onChanged.addListener(listener);
    // It may have finished before the listener was attached.
    void finish();
  });
}

/** Chromium: copies a finished result from inside the page frame (see `copyFromHost`). */
export async function copyInPage(target: ClickTarget, jobId: string): Promise<CopyResult> {
  try {
    const [result] = await browser.scripting.executeScript({
      target: { tabId: target.tabId, frameIds: [target.frameId] },
      func: copyFromHost,
      args: [PNG_PORT_PREFIX + jobId],
    });
    return (result?.result as CopyResult | undefined) ?? { ok: false, error: 'No result from the page' };
  } catch (error) {
    return { ok: false, error: String(error) };
  }
}
