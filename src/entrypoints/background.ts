import { withImage, type ClickTarget } from '@/lib/acquire';
import { keepAliveWhile } from '@/lib/host/keepalive';
import { createLocalHost } from '@/lib/host/local';
import type { AcquireResult, DebugRunResult, HostStatus, OutputAction } from '@/lib/host/protocol';
import { callOffscreenHost, listenForOffscreenIdle } from '@/lib/host/remote';
import { runJob, type CallHost } from '@/lib/jobs/run';
import { MENU_COPY, MENU_DOWNLOAD, MENU_PARENT, menuAction } from '@/lib/menus';
import { forceCpu } from '@/lib/settings';

// Firefox exposes `menus` (with getTargetElement); Chromium only has `contextMenus`.
const menus = (browser as unknown as { menus?: typeof browser.contextMenus }).menus ?? browser.contextMenus;

interface FirefoxClipboard {
  setImageData(data: ArrayBuffer, type: 'png' | 'jpeg'): Promise<void>;
}

export default defineBackground(() => {
  // Firefox: this event page is the inference host. Chromium: the offscreen document is.
  let callHost: CallHost;
  if (import.meta.env.FIREFOX) {
    const host = createLocalHost({
      // Works without page focus, even if the user switched tabs meanwhile.
      writeClipboard: async (png) =>
        (browser as unknown as { clipboard: FirefoxClipboard }).clipboard.setImageData(
          await png.arrayBuffer(),
          'png',
        ),
    });
    keepAliveWhile(
      () => host.engine.state !== 'unloaded',
      (listener) => host.engine.onStateChange(listener),
    );
    callHost = (request) => host.handle(request) as Promise<never>;
  } else {
    listenForOffscreenIdle();
    callHost = callOffscreenHost;
  }

  const run = (target: ClickTarget, action: OutputAction) => runJob(callHost, target, action);

  // Debug hooks for e2e tests and manual timing checks from the background console.
  Object.assign(globalThis, {
    cwbDebug: {
      run: async (url: string) =>
        callHost<DebugRunResult>({ type: 'debug-run', url, preferCpu: await forceCpu.getValue() }),
      job: run,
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
    // Feedback UI (toast, queue, errors) comes in M7.
    run(target, action).then(
      (outcome) => console.info('[cwb] done', outcome),
      (error: unknown) => console.error('[cwb] failed', error),
    );
  });
});
