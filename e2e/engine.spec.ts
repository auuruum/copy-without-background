import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import type { browser } from 'wxt/browser';
import type { DebugRunResult, HostStatus } from '../src/lib/host/protocol';
import { expect, test } from './fixtures';

declare const chrome: typeof browser;
interface DebugApi {
  run(url: string): Promise<DebugRunResult>;
  status(): Promise<HostStatus>;
  setIdle(ms: number): Promise<null>;
}
declare const cwbDebug: DebugApi;

const FIXTURE = 'ball-640x480.png';

test('runs ISNet in the offscreen host, matches rembg, and unloads after idle', async ({ serviceWorker }) => {
  test.setTimeout(180_000);
  const dataUrl = `data:image/png;base64,${readFileSync(`tests/golden/fixtures/${FIXTURE}`).toString('base64')}`;

  const cold = await serviceWorker.evaluate((url) => cwbDebug.run(url), dataUrl);
  console.log('cold', cold.backend, cold.threads, cold.fallbackReason, cold.timings);
  // Headless Chromium has no WebGPU adapter, so this exercises the WASM fallback.
  expect(cold.backend).toBe('wasm');
  expect(cold.coldStart).toBe(true);
  // Cross-origin isolation of the offscreen document enables multi-threaded WASM.
  expect(cold.threads).toBeGreaterThan(1);
  expect([cold.width, cold.height]).toEqual([640, 480]);

  const mask = Buffer.from(cold.maskBase64, 'base64');
  const reference = PNG.sync.read(readFileSync(`tests/golden/reference/${FIXTURE}`)).data;
  let inter = 0;
  let union = 0;
  for (let i = 0; i < mask.length; i++) {
    const a = mask[i]! >= 128;
    const b = reference[i * 4]! >= 128;
    if (a && b) inter++;
    if (a || b) union++;
  }
  expect(inter / union).toBeGreaterThanOrEqual(0.98);

  const warm = await serviceWorker.evaluate((url) => cwbDebug.run(url), dataUrl);
  console.log('warm', warm.timings);
  expect(warm.coldStart).toBe(false);

  await serviceWorker.evaluate(() => cwbDebug.setIdle(1_000));
  await serviceWorker.evaluate((url) => cwbDebug.run(url), dataUrl);
  await expect
    .poll(
      () =>
        serviceWorker.evaluate(
          async () =>
            (await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT' as never] })).length,
        ),
      { timeout: 15_000 },
    )
    .toBe(0);
  expect((await serviceWorker.evaluate(() => cwbDebug.status())).state).toBe('unloaded');
});
