import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import type { Server } from 'node:http';
import path from 'node:path';
import type { Page, Worker } from '@playwright/test';
import { PNG } from 'pngjs';
import type { ClickTarget } from '../src/lib/acquire';
import type { OutputAction } from '../src/lib/host/protocol';
import type { JobView } from '../src/lib/jobs/types';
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

const SCREENSHOTS = process.env.UPDATE_SCREENSHOTS ? path.resolve('docs/screenshots') : undefined;

async function openFixture(page: Page, sw: Worker): Promise<number> {
  await page.goto(`${origin}/page.html`);
  await page.bringToFront();
  return sw.evaluate(async (url) => (await chrome.tabs.query({ url }))[0]!.id!, `${origin}/page.html`);
}

const enqueue = (sw: Worker, tabId: number, srcUrl: string, action: OutputAction) =>
  sw.evaluate(({ target, kind }) => cwbDebug.enqueue(target, kind), {
    target: { tabId, frameId: 0, srcUrl },
    kind: action,
  });

const rows = (page: Page) => page.locator('cwb-toast .row');
const row = (page: Page, id: string) => page.locator(`cwb-toast .row[data-id="${id}"]`);

test('queue: three downloads run in order, a queued one can be cancelled, rows auto-hide', async ({
  context,
  serviceWorker,
  downloadDir,
}) => {
  test.setTimeout(180_000);
  const page = await context.newPage();
  const tabId = await openFixture(page, serviceWorker);

  const a = await enqueue(serviceWorker, tabId, `${origin}/img/same.png`, 'download');
  const b = await enqueue(serviceWorker, tabId, `${origin}/img/cross.png`, 'download');
  const c = await enqueue(serviceWorker, tabId, `${origin}/img/large.png`, 'download');
  await expect(rows(page)).toHaveCount(3);
  await expect(row(page, b)).toHaveAttribute('data-stage', 'queued');
  await expect(row(page, b).locator('.name')).toHaveText('cross.png');

  // Cancel the queued job with its ✕ button.
  await row(page, b).getByRole('button', { name: 'Cancel' }).click();
  await expect(row(page, b)).toHaveCount(0);

  // Headless Chromium has no WebGPU adapter: once the host reports WASM, unfinished rows get the CPU line.
  await expect(row(page, c).locator('.cpu')).toContainText(/No GPU acceleration — this may take ~\d+ s/);

  await expect(row(page, a)).toHaveAttribute('data-stage', 'saved', { timeout: 60_000 });
  await expect(row(page, a).locator('.stage')).toHaveText('Saved ✓');
  await expect(row(page, a).locator('.cpu')).toBeHidden();
  await expect(row(page, c)).toHaveAttribute('data-stage', 'saved', { timeout: 60_000 });
  // Success rows close themselves after ~4 s, then the toast goes away.
  await expect(page.locator('cwb-toast')).toHaveCount(0, { timeout: 10_000 });

  expect(readdirSync(downloadDir).toSorted()).toEqual(['large-no-bg.png', 'same-no-bg.png']);
  expect(await serviceWorker.evaluate(() => cwbDebug.queueSize())).toBe(0);
});

test('cancelling a running job discards its result', async ({ context, serviceWorker, downloadDir }) => {
  test.setTimeout(120_000);
  const page = await context.newPage();
  const tabId = await openFixture(page, serviceWorker);
  const id = await enqueue(serviceWorker, tabId, `${origin}/img/huge.png`, 'download');
  await expect(row(page, id)).toHaveAttribute('data-stage', /loading-model|removing-background/, {
    timeout: 30_000,
  });
  await row(page, id).getByRole('button', { name: 'Cancel' }).click();
  await expect(page.locator('cwb-toast')).toHaveCount(0);

  // The next job runs normally after the cancelled one finished in the background.
  const next = await enqueue(serviceWorker, tabId, `${origin}/img/same.png`, 'download');
  await expect(row(page, next)).toHaveAttribute('data-stage', 'saved', { timeout: 90_000 });
  expect(readdirSync(downloadDir)).toEqual(['same-no-bg.png']);
  expect((await serviceWorker.evaluate(() => cwbDebug.status())).results).toBe(0);
});

test('copy fallback: a failed clipboard write offers Click to copy', async ({ context, serviceWorker }) => {
  test.setTimeout(120_000);
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
  const page = await context.newPage();
  const tabId = await openFixture(page, serviceWorker);
  // Playwright makes every page look focused; turn that off so switching tabs really blurs this one.
  await (await context.newCDPSession(page)).send('Emulation.setFocusEmulationEnabled', { enabled: false });
  const id = await enqueue(serviceWorker, tabId, `${origin}/img/ball.png`, 'copy');
  // The user switches tabs while it works: the page loses focus, so the clipboard write is rejected.
  const other = await context.newPage();
  await other.bringToFront();
  await expect(row(page, id)).toHaveAttribute('data-stage', 'copy-failed', { timeout: 60_000 });
  await page.bringToFront();
  await expect(row(page, id).getByRole('button', { name: 'Download instead' })).toBeVisible();

  await row(page, id).getByRole('button', { name: 'Click to copy' }).click();
  await expect(row(page, id)).toHaveAttribute('data-stage', 'copied');
  const clip = await page.evaluate(async () => {
    const [item] = await navigator.clipboard.read();
    const bytes = new Uint8Array(await (await item!.getType('image/png')).arrayBuffer());
    let s = '';
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s);
  });
  const png = PNG.sync.read(Buffer.from(clip, 'base64'));
  expect([png.width, png.height]).toEqual([640, 480]);
  await expect.poll(async () => (await serviceWorker.evaluate(() => cwbDebug.status())).results).toBe(0);
});

test('popup: model list and settings persist', async ({ context, serviceWorker }) => {
  const extensionId = new URL(serviceWorker.url()).host;
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  await expect(popup.locator('body[data-ready]')).toHaveCount(1);

  await expect(popup.getByRole('radio', { name: /ISNet/ })).toBeChecked();
  await expect(popup.locator('#version')).toHaveText(/^v\d+\.\d+\.\d+$/);
  await expect(popup.getByRole('radio', { name: 'Auto' })).toBeChecked();
  const ask = popup.getByRole('checkbox', { name: 'Ask where to save each file' });
  await expect(ask).not.toBeChecked();

  await popup.getByRole('radio', { name: 'Force CPU' }).check();
  await ask.check();
  await expect(popup.locator('#accel-status')).toHaveText('🐢 CPU only — slower');
  await expect(popup.locator('#accel-reason')).toHaveText('Force CPU is on.');
  const stored = () => serviceWorker.evaluate(() => chrome.storage.local.get(['forceCpu', 'askWhereToSave']));
  await expect.poll(stored).toEqual({ forceCpu: true, askWhereToSave: true });

  // Survives reopening.
  await popup.reload();
  await expect(popup.locator('body[data-ready]')).toHaveCount(1);
  await expect(popup.getByRole('radio', { name: 'Force CPU' })).toBeChecked();
  await expect(ask).toBeChecked();

  await popup.getByRole('radio', { name: 'Auto' }).check();
  await expect.poll(stored).toEqual({ forceCpu: false, askWhereToSave: true });
  // Headless Chromium: navigator.gpu exists but there is no adapter.
  await expect(popup.locator('#accel-status')).toHaveText('🐢 CPU only — slower');
  await expect(popup.locator('#webgpu-help')).toBeVisible();
});

test('screenshots of the toast and popup in light and dark mode', async ({ context, serviceWorker }) => {
  test.skip(!SCREENSHOTS, 'set UPDATE_SCREENSHOTS=1 to regenerate docs/screenshots');
  mkdirSync(SCREENSHOTS!, { recursive: true });
  const page = await context.newPage();
  await page.setViewportSize({ width: 900, height: 520 });
  const tabId = await openFixture(page, serviceWorker);
  const jobs: JobView[] = [
    { id: '1', action: 'copy', name: 'golden-retriever.jpg', stage: 'copied' },
    { id: '2', action: 'copy', name: 'sneakers.png', stage: 'removing-background', cpuEstimateS: 3 },
    { id: '3', action: 'download', name: 'portrait.webp', stage: 'queued', cpuEstimateS: 3 },
    { id: '4', action: 'copy', name: 'banner.jpg', stage: 'copy-failed' },
    {
      id: '5',
      action: 'download',
      name: 'logo.png',
      stage: 'error',
      error: 'The site blocked access to this image',
    },
  ];
  await serviceWorker.evaluate(
    async ({ tab, list }) => {
      await chrome.scripting.executeScript({ target: { tabId: tab }, files: ['/toast.js'] });
      await chrome.tabs.sendMessage(tab, { type: 'cwb-toast-update', jobs: list });
    },
    { tab: tabId, list: jobs },
  );
  const extensionId = new URL(serviceWorker.url()).host;
  const popup = await context.newPage();
  await popup.setViewportSize({ width: 340, height: 200 });
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await page
      .locator('cwb-toast .rows')
      .screenshot({ path: path.join(SCREENSHOTS!, `toast-${scheme}.png`) });
    await popup.emulateMedia({ colorScheme: scheme });
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    await expect(popup.locator('body[data-ready]')).toHaveCount(1);
    await popup.screenshot({ path: path.join(SCREENSHOTS!, `popup-${scheme}.png`), fullPage: true });
  }
  expect(existsSync(path.join(SCREENSHOTS!, 'popup-dark.png'))).toBe(true);
});
