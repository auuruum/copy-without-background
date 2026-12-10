import type { Server } from 'node:http';
import type { AcquiredVia, ClickTarget } from '../src/lib/acquire';
import type { ProcessResult } from '../src/lib/host/protocol';
import { expect, test } from './fixtures';
import { SIZES, startFixtureServer } from './server';

declare const chrome: typeof import('wxt/browser').browser;
declare const cwbDebug: {
  process(target: ClickTarget): Promise<{ value: ProcessResult; via: AcquiredVia; url: string }>;
};

let server: Server;
let origin: string;

test.beforeAll(async () => {
  ({ server, origin } = await startFixtureServer());
});
test.afterAll(() => server.close());

/** Width, height and color type from the PNG IHDR chunk. */
function ihdr(base64: string) {
  const head = Buffer.from(base64, 'base64');
  expect(head.subarray(1, 4).toString()).toBe('PNG');
  return { width: head.readUInt32BE(16), height: head.readUInt32BE(20), colorType: head[25] };
}

test('produces an RGBA PNG at the original size, including 6000×4000', async ({ context, serviceWorker }) => {
  test.setTimeout(240_000);
  const page = await context.newPage();
  await page.goto(`${origin}/page.html`);
  const tabId = await serviceWorker.evaluate(
    async (url) => (await chrome.tabs.query({ url }))[0]!.id!,
    `${origin}/page.html`,
  );
  const run = (srcUrl: string) =>
    serviceWorker.evaluate((t) => cwbDebug.process(t), { tabId, frameId: 0, srcUrl });

  const small = await run(`${origin}/img/same.png`);
  expect(small.value.stages).toEqual(['loading-model', 'removing-background', 'cleaning-edges']);
  // colorType 6 = truecolor with alpha.
  expect(ihdr(small.value.pngHeadBase64)).toEqual({
    width: SIZES.same[0],
    height: SIZES.same[1],
    colorType: 6,
  });

  const big = await run(`${origin}/img/huge.png`);
  console.log(
    '6000×4000',
    big.value.backend,
    big.value.timings,
    `${(big.value.pngSize / 1e6).toFixed(1)} MB`,
  );
  expect(big.value.stages).toEqual(['removing-background', 'cleaning-edges']);
  expect(ihdr(big.value.pngHeadBase64)).toEqual({ width: 6000, height: 4000, colorType: 6 });
});
