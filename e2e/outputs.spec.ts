import { existsSync, readFileSync } from 'node:fs';
import type { Server } from 'node:http';
import path from 'node:path';
import { PNG } from 'pngjs';
import type { ClickTarget } from '../src/lib/acquire';
import type { OutputAction } from '../src/lib/host/protocol';
import type { JobOutcome } from '../src/lib/jobs/run';
import { expect, test } from './fixtures';
import { SIZES, startFixtureServer } from './server';

declare const chrome: typeof import('wxt/browser').browser;
declare const cwbDebug: { job(target: ClickTarget, action: OutputAction): Promise<JobOutcome> };

let server: Server;
let origin: string;

test.beforeAll(async () => {
  ({ server, origin } = await startFixtureServer());
});
test.afterAll(() => server.close());

test('copy puts a transparent PNG on the clipboard; download saves <name>-no-bg.png', async ({
  context,
  serviceWorker,
  downloadDir,
}) => {
  test.setTimeout(240_000);
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
  const page = await context.newPage();
  await page.goto(`${origin}/page.html`);
  await page.bringToFront();
  const tabId = await serviceWorker.evaluate(
    async (url) => (await chrome.tabs.query({ url }))[0]!.id!,
    `${origin}/page.html`,
  );
  const job = (srcUrl: string, action: OutputAction) =>
    serviceWorker.evaluate(
      async ({ target, action: kind }) => {
        // Collect the stage updates the host sends while working.
        const stages: string[] = [];
        const listener = (m: { type?: string; stage?: string }) => {
          if (m?.type === 'cwb-host-stage') stages.push(m.stage!);
        };
        chrome.runtime.onMessage.addListener(listener);
        const outcome = await cwbDebug.job(target, kind);
        chrome.runtime.onMessage.removeListener(listener);
        return { outcome, stages };
      },
      { target: { tabId, frameId: 0, srcUrl }, action },
    );

  // Copy, then read the clipboard back from the page.
  const copy = await job(`${origin}/img/ball.png`, 'copy');
  expect(copy.outcome.copied, copy.outcome.copyError).toBe(true);
  expect(copy.stages).toEqual(['loading-model', 'removing-background', 'cleaning-edges']);
  const clip = await page.evaluate(async () => {
    const [item] = await navigator.clipboard.read();
    const blob = await item!.getType('image/png');
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let s = '';
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s);
  });
  const png = PNG.sync.read(Buffer.from(clip, 'base64'));
  expect([png.width, png.height]).toEqual([640, 480]);
  // The red ball (centered at 330,250) is kept, the backdrop is transparent.
  const alphaAt = (x: number, y: number) => png.data[(y * png.width + x) * 4 + 3];
  expect(alphaAt(330, 250)).toBe(255);
  expect(alphaAt(10, 10)).toBe(0);
  const status = await serviceWorker.evaluate(() =>
    (globalThis as unknown as { cwbDebug: { status(): Promise<{ results: number }> } }).cwbDebug.status(),
  );
  expect(status.results).toBe(0);

  // Download twice: the second one is uniquified, never overwritten.
  const first = await job(`${origin}/img/hotlink.png`, 'download');
  const second = await job(`${origin}/img/hotlink.png`, 'download');
  console.log('downloads', first.outcome.download, second.outcome.download);
  expect(first.outcome.download?.state).toBe('complete');
  expect(first.outcome.download?.path).toBe(path.join(downloadDir, 'hotlink-no-bg.png'));
  expect(second.outcome.download?.path).toBe(path.join(downloadDir, 'hotlink-no-bg (1).png'));
  const saved = PNG.sync.read(readFileSync(path.join(downloadDir, 'hotlink-no-bg.png')));
  expect([saved.width, saved.height]).toEqual([...SIZES.hotlink]);
  expect(existsSync(path.join(downloadDir, 'hotlink-no-bg (1).png'))).toBe(true);

  const big = await job(`${origin}/img/huge.png`, 'download');
  console.log('6000×4000', big.outcome.result.backend, big.outcome.result.timings);
  expect(big.outcome.download?.state).toBe('complete');
  expect([big.outcome.result.width, big.outcome.result.height]).toEqual([6000, 4000]);
});
