import { withImage, type ClickTarget } from '@/lib/acquire';
import { createKeepAlive } from '@/lib/host/keepalive';
import { createLocalHost } from '@/lib/host/local';
import type { Backend, EngineStage, InferenceEngine } from '@/lib/engine/engine';
import {
  HOST_STAGE,
  PNG_PORT_PREFIX,
  type AcquireResult,
  type DebugRunResult,
  type HostStageMessage,
  type HostStatus,
  type OutputAction,
  type ProcessResult,
  type StoredBlobUrl,
} from '@/lib/host/protocol';
import { callOffscreenHost, hasOffscreen, listenForOffscreenIdle } from '@/lib/host/remote';
import { errorMessageKey } from '@/lib/jobs/errors';
import { imageName } from '@/lib/jobs/name';
import { CancelledError, JobQueue, type ExecuteResult, type JobContext } from '@/lib/jobs/queue';
import { checkDownload, runJob, type CallHost } from '@/lib/jobs/run';
import { JOB_COMMAND, TAB_JOBS, type JobCommandMessage } from '@/lib/jobs/types';
import { MENU_COPY, MENU_DOWNLOAD, MENU_PARENT, menuAction } from '@/lib/menus';
import { downloadPng } from '@/lib/output';
import { errorCode } from '@/lib/pipeline/errors';
import { askWhereToSave, cpuJobMs, forceCpu, lastBackend } from '@/lib/settings';
import { createFeedback } from '@/lib/ui/feedback';

// Firefox exposes `menus` (with getTargetElement); Chromium only has `contextMenus`.
const menus = (browser as unknown as { menus?: typeof browser.contextMenus }).menus ?? browser.contextMenus;

interface FirefoxClipboard {
  setImageData(data: ArrayBuffer, type: 'png' | 'jpeg'): Promise<void>;
}

/** Shown before any CPU run was measured. */
const DEFAULT_CPU_JOB_MS = 15_000;

async function cpuEstimateS(): Promise<number> {
  return Math.max(1, Math.round(((await cpuJobMs.getValue()) ?? DEFAULT_CPU_JOB_MS) / 1000));
}

/** Remembers the backend for the popup and folds CPU timings into the toast's estimate. */
async function recordRun(result: ProcessResult): Promise<void> {
  await lastBackend.setValue({ backend: result.backend, fallbackReason: result.fallbackReason });
  if (result.backend !== 'wasm') return;
  const { loadMs: _load, ...work } = result.timings;
  const ms = Object.values(work).reduce<number>((sum, v) => sum + (v ?? 0), 0);
  const previous = await cpuJobMs.getValue();
  await cpuJobMs.setValue(previous === null ? ms : Math.round(previous * 0.6 + ms * 0.4));
}

export default defineBackground(() => {
  // Firefox: this event page is the inference host. Chromium: the offscreen document is.
  let callHost: CallHost;
  // Firefox only: the event page hosts the model, so it stays alive while the model is loaded.
  let localEngine: InferenceEngine | undefined;
  const keepAlive = createKeepAlive(() => (localEngine && localEngine.state !== 'unloaded') || queue.busy);
  if (import.meta.env.FIREFOX) {
    const host = createLocalHost({
      onStage: (jobId, stage, backend) => onHostStage(jobId, stage, backend),
      // Works without page focus, even if the user switched tabs meanwhile.
      writeClipboard: async (png) =>
        (browser as unknown as { clipboard: FirefoxClipboard }).clipboard.setImageData(
          await png.arrayBuffer(),
          'png',
        ),
    });
    localEngine = host.engine;
    localEngine.onStateChange(keepAlive);
    callHost = (request) => host.handle(request) as Promise<never>;
  } else {
    listenForOffscreenIdle();
    callHost = callOffscreenHost;
    browser.runtime.onMessage.addListener((message: HostStageMessage) => {
      if (message?.type === HOST_STAGE) onHostStage(message.jobId, message.stage, message.backend);
    });
  }

  const run = (target: ClickTarget, action: OutputAction) => runJob(callHost, target, action);

  async function execute(job: JobContext): Promise<ExecuteResult> {
    try {
      const outcome = await runJob(callHost, job.target, job.action, job.id, job);
      void recordRun(outcome.result);
      if (job.action === 'copy') return outcome.copied ? 'copied' : 'copy-failed';
      checkDownload(outcome.download);
      return 'saved';
    } catch (error) {
      if (errorCode(error) === 'cancelled') throw new CancelledError();
      console.warn('[cwb] job failed', error);
      throw error;
    }
  }

  const feedback = createFeedback();
  const queue = new JobQueue({
    execute,
    render: (tabId, jobs) => {
      feedback.render(tabId, jobs);
      keepAlive();
    },
    cancelRunning: (jobId) => void callHost({ type: 'cancel', jobId }).catch(() => undefined),
    release: (jobId) => void callHost({ type: 'release', jobId }).catch(() => undefined),
    downloadResult: async (jobId) => {
      const { blobUrl, filename } = await callHost<StoredBlobUrl>({ type: 'blob-url', jobId });
      const download = await downloadPng(blobUrl, filename, await askWhereToSave.getValue());
      await callHost({ type: 'release', jobId }).catch(() => undefined);
      checkDownload(download);
    },
    describeError: (error) => browser.i18n.getMessage(errorMessageKey(error) as never),
  });

  // Hoisted: the hosts above call it once jobs run.
  function onHostStage(jobId: string, stage: EngineStage, backend?: Backend): void {
    queue.report(jobId, stage);
    if (backend)
      void (async () => queue.setCpuEstimate(backend === 'wasm' ? await cpuEstimateS() : undefined))();
  }

  async function enqueue(target: ClickTarget, action: OutputAction): Promise<string> {
    // Predict the CPU line until the host reports the backend it actually uses.
    const [cpu, last] = await Promise.all([forceCpu.getValue(), lastBackend.getValue()]);
    if (cpu || last?.backend === 'wasm') queue.setCpuEstimate(await cpuEstimateS());
    return queue.enqueue(target, action, imageName(target.srcUrl));
  }

  browser.runtime.onMessage.addListener(
    (message: JobCommandMessage | { type: typeof TAB_JOBS; tabId: number }, _sender, sendResponse) => {
      if (message?.type === JOB_COMMAND) {
        queue.command(message.jobId, message.command);
        sendResponse(true);
      } else if (message?.type === TAB_JOBS) {
        sendResponse(queue.jobsForTab(message.tabId));
      }
    },
  );
  browser.tabs.onRemoved.addListener((tabId) => {
    queue.dropTab(tabId);
    feedback.forget(tabId);
  });
  browser.tabs.onUpdated.addListener((tabId, change) => {
    if (change.status === 'loading') {
      feedback.reset(tabId);
      queue.navigated(tabId);
    } else if (change.status === 'complete') {
      // Running jobs survive navigation: show their rows in the new document.
      queue.rerender(tabId);
    }
  });
  // The toast holds a TOAST_PORT while it shows unfinished jobs: when this context dies (extension
  // reload, crash) the port disconnects and the toast marks those rows as interrupted. PNG ports are
  // the offscreen document's; answer them only when that document is gone, or the page would wait forever.
  browser.runtime.onConnect.addListener(async (port) => {
    if (port.name.startsWith(PNG_PORT_PREFIX) && !import.meta.env.FIREFOX && !(await hasOffscreen()))
      port.postMessage({ error: 'Result expired' });
  });

  // Debug hooks for e2e tests and manual timing checks from the background console.
  Object.assign(globalThis, {
    cwbDebug: {
      run: async (url: string) =>
        callHost<DebugRunResult>({ type: 'debug-run', url, preferCpu: await forceCpu.getValue() }),
      job: run,
      enqueue,
      jobs: (tabId: number) => queue.jobsForTab(tabId),
      queueSize: () => queue.size,
      acquire: (target: ClickTarget) =>
        withImage(target, (source) => callHost<AcquireResult>({ type: 'acquire', source })),
      status: () => callHost<HostStatus>({ type: 'status' }),
      unload: () => callHost<null>({ type: 'unload' }),
      setIdle: (ms: number) => callHost<null>({ type: 'set-idle', ms }),
    },
  });

  browser.runtime.onInstalled.addListener(async () => {
    await menus.removeAll();
    const { getMessage } = browser.i18n;
    menus.create({ id: MENU_PARENT, title: getMessage('menuParent'), contexts: ['image'] });
    menus.create({
      id: MENU_COPY,
      parentId: MENU_PARENT,
      title: getMessage('menuCopy'),
      contexts: ['image'],
    });
    menus.create({
      id: MENU_DOWNLOAD,
      parentId: MENU_PARENT,
      title: getMessage('menuDownload'),
      contexts: ['image'],
    });
  });

  menus.onClicked.addListener((info, tab) => {
    const action = menuAction(info.menuItemId);
    if (!action || !info.srcUrl || tab?.id === undefined) return;
    const target: ClickTarget = {
      tabId: tab.id,
      frameId: info.frameId ?? 0,
      srcUrl: info.srcUrl,
      targetElementId: (info as { targetElementId?: number }).targetElementId,
    };
    void enqueue(target, action);
  });
});
