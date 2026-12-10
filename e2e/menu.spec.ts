import type { browser } from 'wxt/browser';
import { expect, test } from './fixtures';

declare const chrome: typeof browser;

// There is no API to list context-menu items, but `update` rejects for an unknown id.
test('registers the image context menu', async ({ serviceWorker }) => {
  const result = await serviceWorker.evaluate(async () => {
    const ids = ['remove-background', 'copy-without-background', 'download-without-background'];
    for (let i = 0; i < 50; i++) {
      const ok = await Promise.all(
        ids.map((id) =>
          chrome.contextMenus.update(id, {}).then(
            () => true,
            () => false,
          ),
        ),
      );
      if (ok.every(Boolean)) return ok;
      await new Promise((r) => setTimeout(r, 100));
    }
    return ids.map(() => false);
  });
  expect(result).toEqual([true, true, true]);
});
