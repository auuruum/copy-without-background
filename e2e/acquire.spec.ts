import type { Server } from 'node:http';
import type { browser } from 'wxt/browser';
import type { AcquiredVia, ClickTarget } from '../src/lib/acquire';
import type { AcquireResult } from '../src/lib/host/protocol';
import { expect, test } from './fixtures';
import { SIZES, startFixtureServer } from './server';

declare const chrome: typeof browser;
declare const cwbDebug: {
  acquire(target: ClickTarget): Promise<{ value: AcquireResult; via: AcquiredVia; url: string }>;
};

let server: Server;
let origin: string;

test.beforeAll(async () => {
  ({ server, origin } = await startFixtureServer());
});
test.afterAll(() => server.close());

test('acquires images from every kind of source on the fixture page', async ({ context, serviceWorker }) => {
  const page = await context.newPage();
  // The server listens on 127.0.0.1; "localhost" must resolve there for the page origin.
  await page.goto(`${origin}/page.html`);
  await page.waitForFunction(() =>
    Array.from(document.images).every((i) => i.id === 'svg' || i.naturalWidth > 0),
  );
  await page
    .frameLocator('#frame')
    .locator('#framed')
    .evaluate((img: HTMLImageElement) => img.decode());

  const frames = await serviceWorker.evaluate(async (pageUrl) => {
    const [tab] = await chrome.tabs.query({ url: pageUrl });
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab!.id!, allFrames: true },
      func: () => location.pathname,
    });
    return {
      tabId: tab!.id!,
      frames: results.map((r) => ({ frameId: r.frameId, path: r.result as string })),
    };
  }, `${origin}/page.html`);
  const frameId = (path: string) => frames.frames.find((f) => f.path === path)!.frameId;

  // What Chromium puts in `info.srcUrl`: the element's currentSrc.
  const srcUrl = (id: string) => page.locator(`#${id}`).evaluate((img: HTMLImageElement) => img.currentSrc);
  const acquire = (target: Omit<ClickTarget, 'tabId'>) =>
    serviceWorker.evaluate((t) => cwbDebug.acquire(t), { ...target, tabId: frames.tabId });
  const top = frameId('/page.html');

  const cases: [string, number, AcquiredVia, readonly [number, number], string][] = [
    ['same', top, 'extension', SIZES.same, 'same-no-bg.png'],
    ['cross', top, 'extension', SIZES.cross, 'cross-no-bg.png'],
    ['srcset', top, 'extension', SIZES.large, 'large-no-bg.png'],
    ['data', top, 'extension', [10, 10], 'image-no-bg.png'],
    ['blob', top, 'page', SIZES.same, 'image-no-bg.png'],
    ['hotlink', top, 'page', SIZES.hotlink, 'hotlink-no-bg.png'],
  ];
  for (const [id, fid, via, [width, height], filename] of cases) {
    const result = await acquire({ frameId: fid, srcUrl: await srcUrl(id) });
    expect
      .soft({
        id,
        via: result.via,
        size: [result.value.width, result.value.height],
        filename: result.value.filename,
      })
      .toEqual({ id, via, size: [width, height], filename });
  }

  const framedSrc = await page
    .frameLocator('#frame')
    .locator('#framed')
    .evaluate((img: HTMLImageElement) => img.currentSrc);
  const framed = await acquire({ frameId: frameId('/frame.html'), srcUrl: framedSrc });
  expect([framed.value.width, framed.value.height]).toEqual([...SIZES.framed]);

  await expect(acquire({ frameId: top, srcUrl: await srcUrl('svg') })).rejects.toThrow(/svg/);
});
