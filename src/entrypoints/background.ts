import { withImage, type ClickTarget } from '@/lib/acquire';
import { keepAliveWhile } from '@/lib/host/keepalive';
import { createLocalHost } from '@/lib/host/local';
import type {
  AcquireResult,
  DebugRunResult,
  HostRequest,
  HostStatus,
  ProcessResult,
} from '@/lib/host/protocol';
import { callOffscreenHost, listenForOffscreenIdle } from '@/lib/host/remote';
import { MENU_COPY, MENU_DOWNLOAD, MENU_PARENT, menuAction } from '@/lib/menus';
import { forceCpu } from '@/lib/settings';

// Firefox exposes `menus` (with getTargetElement); Chromium only has `contextMenus`.
const menus = (browser as unknown as { menus?: typeof browser.contextMenus }).menus ?? browser.contextMenus;

export default defineBackground(() => {
  // Firefox: this event page is the inference host. Chromium: the offscreen document is.
  let callHost: <T>(request: HostRequest) => Promise<T>;
  if (import.meta.env.FIREFOX) {
    const host = createLocalHost();
    keepAliveWhile(
      () => host.engine.state !== 'unloaded',
      (listener) => host.engine.onStateChange(listener),
    );
    callHost = (request) => host.handle(request) as Promise<never>;
  } else {
    listenForOffscreenIdle();
    callHost = callOffscreenHost;
  }

  // Debug hooks for e2e tests and manual timing checks from the background console.
  Object.assign(globalThis, {
    cwbDebug: {
      run: async (url: string) =>
        callHost<DebugRunResult>({ type: 'debug-run', url, preferCpu: await forceCpu.getValue() }),
      status: () => callHost<HostStatus>({ type: 'status' }),
      unload: () => callHost<null>({ type: 'unload' }),
      setIdle: (ms: number) => callHost<null>({ type: 'set-idle', ms }),
      process: async (target: ClickTarget) => {
        const preferCpu = await forceCpu.getValue();
        return withImage(target, (source) => callHost<ProcessResult>({ type: 'process', source, preferCpu }));
      },
      acquire: (target: ClickTarget) =>
        withImage(target, (source) => callHost<AcquireResult>({ type: 'acquire', source })),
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

  menus.onClicked.addListener((info) => {
    const action = menuAction(info.menuItemId);
    if (!action) return;
    // Placeholder until image acquisition (M4) and outputs (M6) exist.
    console.info(`[cwb] ${action}`, info.srcUrl);
  });
});
