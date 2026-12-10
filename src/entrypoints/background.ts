import { MENU_COPY, MENU_DOWNLOAD, MENU_PARENT, menuAction } from '@/lib/menus';

// Firefox exposes `menus` (with getTargetElement); Chromium only has `contextMenus`.
const menus = (browser as unknown as { menus?: typeof browser.contextMenus }).menus ?? browser.contextMenus;

export default defineBackground(() => {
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
    // Placeholder until the pipeline exists (M3+).
    console.info(`[cwb] ${action}`, info.srcUrl);
  });
});
