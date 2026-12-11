import { readFileSync, readdirSync } from 'node:fs';
import type { Server } from 'node:http';
import type { Page, Worker } from '@playwright/test';
import type { ClickTarget } from '../src/lib/acquire';
import type { OutputAction } from '../src/lib/host/protocol';
import { expect, test } from './fixtures';
import { startFixtureServer } from './server';

declare const chrome: typeof import('wxt/browser').browser;
declare const cwbDebug: {
  enqueue(target: ClickTarget, action: OutputAction): Promise<string>;
  queueSize(): number;
  status(): Promise<{ results: number }>;
};

let server: Server;
let origin: string;

test.beforeAll(async () => {
  ({ server, origin } = await startFixtureServer());
});
test.afterAll(() => server.close());

async function openFixture(page: Page, sw: Worker): Promise<number> {
  await page.goto(`${origin}/page.html`);
  await page.bringToFront();
  return sw.evaluate(async (url) => (await chrome.tabs.query({ url }))[0]!.id!, `${origin}/page.html`);
}

const enqueue = (sw: Worker, tabId: number, srcUrl: string, action: OutputAction = 'download') =>
  sw.evaluate(({ target, kind }) => cwbDebug.enqueue(target, kind), {
    target: { tabId, frameId: 0, srcUrl },
    kind: action,
  });

const row = (page: Page, id: string) => page.locator(`cwb-toast .row[data-id="${id}"]`);

/** The `data-id` of the row holding keyboard focus inside the toast. */
const focusedRow = (page: Page) =>
  page.evaluate(
    () =>
      (document.querySelector('cwb-toast')?.shadowRoot?.activeElement?.closest('.row') as HTMLElement | null)
        ?.dataset.id,
  );

test('failures show readable, sticky messages; the toast is keyboard accessible', async ({
  context,
  serviceWorker,
}) => {
  test.setTimeout(60_000);
  const page = await context.newPage();
  const tabId = await openFixture(page, serviceWorker);
  const cases = [
    ['/img/missing.png', 'The image is no longer available on the site'],
    ['/img/vector.svg', "Vector (SVG) images aren't supported"],
    ['/img/broken.png', "This image format can't be read"],
    ['/img/forbidden.png', 'The site blocked access to this image'],
  ] as const;
  const ids: string[] = [];
  for (const [path] of cases) ids.push(await enqueue(serviceWorker, tabId, `${origin}${path}`));
  for (const [i, [, text]] of cases.entries()) {
    await expect(row(page, ids[i]!)).toHaveAttribute('data-stage', 'error', { timeout: 20_000 });
    await expect(row(page, ids[i]!).locator('.stage')).toHaveText(text);
  }
  // Errors stay until closed.
  await page.waitForTimeout(5000);
  await expect(page.locator('cwb-toast .row')).toHaveCount(cases.length);

  const list = page.locator('cwb-toast .rows');
  await expect(list).toHaveAttribute('role', 'status');
  await expect(list).toHaveAttribute('aria-live', 'polite');
  // The toast never takes focus by itself.
  expect(await focusedRow(page)).toBeUndefined();

  // Tab reaches the close buttons; Enter closes the row and focus moves on to the next one.
  for (let i = 0; i < 20 && (await focusedRow(page)) === undefined; i++) await page.keyboard.press('Tab');
  expect(await focusedRow(page)).toBe(ids[0]);
  await page.keyboard.press('Enter');
  await expect(row(page, ids[0]!)).toHaveCount(0);
  expect(await focusedRow(page)).toBe(ids[1]);
  // Escape closes the focused row.
  await page.keyboard.press('Escape');
  await expect(row(page, ids[1]!)).toHaveCount(0);
  expect(await focusedRow(page)).toBe(ids[2]);
  // Closing the last row in the list moves focus to the one before it.
  await row(page, ids[3]!).locator('.close').focus();
  await page.keyboard.press('Enter');
  await expect(row(page, ids[3]!)).toHaveCount(0);
  expect(await focusedRow(page)).toBe(ids[2]);
});

test('jobs survive navigation; closing the tab drops them and frees their results', async ({
  context,
  serviceWorker,
  downloadDir,
}) => {
  test.setTimeout(120_000);
  const page = await context.newPage();
  const tabId = await openFixture(page, serviceWorker);
  const failed = await enqueue(serviceWorker, tabId, `${origin}/img/missing.png`);
  await expect(row(page, failed)).toHaveAttribute('data-stage', 'error');
  const id = await enqueue(serviceWorker, tabId, `${origin}/img/large.png`);
  await expect(row(page, id)).toHaveAttribute('data-stage', /loading-model|removing-background/, {
    timeout: 30_000,
  });

  // A new document: the running job shows up again and finishes; the old page's error is gone.
  await page.goto(`${origin}/frame.html`);
  await expect(row(page, id)).toHaveAttribute('data-stage', 'saved', { timeout: 60_000 });
  await expect(row(page, failed)).toHaveCount(0);
  expect(readdirSync(downloadDir)).toEqual(['large-no-bg.png']);

  // Close the tab mid-job: nothing is saved, and the host keeps nothing.
  const second = await enqueue(serviceWorker, tabId, `${origin}/img/huge.png`);
  await expect(row(page, second)).toHaveAttribute('data-stage', /removing-background|cleaning-edges/, {
    timeout: 30_000,
  });
  await page.close();
  expect(await serviceWorker.evaluate(() => cwbDebug.queueSize())).toBe(0);
  await expect.poll(async () => (await serviceWorker.evaluate(() => cwbDebug.status())).results).toBe(0);
  await new Promise((resolve) => setTimeout(resolve, 3000));
  expect(readdirSync(downloadDir)).toEqual(['large-no-bg.png']);
});

test('an extension reload mid-job marks the row interrupted, and the orphaned toast still closes', async ({
  context,
  serviceWorker,
}) => {
  test.setTimeout(120_000);
  const page = await context.newPage();
  const tabId = await openFixture(page, serviceWorker);
  const id = await enqueue(serviceWorker, tabId, `${origin}/img/large.png`);
  await expect(row(page, id)).toHaveAttribute('data-stage', /loading-model|removing-background/, {
    timeout: 30_000,
  });

  await serviceWorker.evaluate(() => chrome.runtime.reload()).catch(() => undefined);
  await expect(row(page, id)).toHaveAttribute('data-stage', 'error');
  await expect(row(page, id).locator('.stage')).toHaveText(
    'Background removal was interrupted. Please try again',
  );
  // The orphaned toast still closes its rows.
  await row(page, id).getByRole('button', { name: 'Close' }).click();
  await expect(row(page, id)).toHaveCount(0);

  // The reloaded copy can't be driven here: Chromium blocks an extension loaded with --load-extension
  // after chrome.runtime.reload(). Cleaning up the orphaned toast is in the manual checklist.
});

/**
 * Resident memory of the whole browser (all processes started with this profile), in MiB. Linux only.
 * Covers what a leak could pin: page and offscreen JS heaps, the worker's WASM heap, and blob storage.
 */
function browserRssMiB(profileDir: string): number {
  let kib = 0;
  for (const pid of readdirSync('/proc').filter((p) => /^\d+$/.test(p))) {
    try {
      if (!readFileSync(`/proc/${pid}/cmdline`, 'utf8').includes(profileDir)) continue;
      kib += Number(/VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${pid}/status`, 'utf8'))?.[1] ?? 0);
    } catch {
      // The process exited meanwhile.
    }
  }
  return Math.round(kib / 1024);
}

test('soak: 20 images in a row with stable memory and nothing left behind', async ({
  context,
  serviceWorker,
  downloadDir,
  profileDir,
}) => {
  test.skip(process.platform !== 'linux', 'reads /proc');
  test.setTimeout(900_000);
  const page = await context.newPage();
  const tabId = await openFixture(page, serviceWorker);
  const rss: number[] = [];
  for (let i = 0; i < 20; i++) {
    const id = await enqueue(serviceWorker, tabId, `${origin}/img/table.png`);
    await expect(row(page, id)).toHaveAttribute('data-stage', 'saved', { timeout: 120_000 });
    rss.push(browserRssMiB(profileDir));
  }
  console.log(`[soak] browser RSS after each job (MiB): ${rss.join(' ')}`);
  // Each 1600×900 job allocates ~60 MB of buffers; a per-job leak would add up over 15 jobs.
  // After warm-up (model loaded, heaps grown), memory must stay flat within GC noise.
  const warm = Math.max(...rss.slice(3, 6));
  expect(Math.max(...rss.slice(15)) - warm).toBeLessThan(100);
  expect(readdirSync(downloadDir)).toHaveLength(20);
  await expect(page.locator('cwb-toast')).toHaveCount(0, { timeout: 10_000 });
  expect(await serviceWorker.evaluate(() => cwbDebug.queueSize())).toBe(0);
  expect((await serviceWorker.evaluate(() => cwbDebug.status())).results).toBe(0);
});
