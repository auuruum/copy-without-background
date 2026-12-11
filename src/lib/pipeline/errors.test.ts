import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { withImage } from '../acquire';
import { ERROR_KEYS } from '../jobs/errors';
import { PipelineError, errorCode, isFinalError } from './errors';
import { MAX_SIDE, loadImage } from './load';

const messages = JSON.parse(
  readFileSync(new URL('../../../public/_locales/en/messages.json', import.meta.url), 'utf8'),
) as Record<string, { message: string }>;

const source = { fetchUrl: 'https://x.test/a.png', originalUrl: 'https://x.test/a.png' };

/** The PipelineError code a promise rejects with. */
const codeOf = (promise: Promise<unknown>) =>
  promise.then(
    () => 'resolved',
    (error: unknown) => errorCode(error) ?? String(error),
  );

const respond = (body: BodyInit | null, init: ResponseInit = {}) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(body, init)),
  );

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('error messages', () => {
  it('every failure code has a non-empty English message', () => {
    for (const key of [...Object.values(ERROR_KEYS), 'errorUnknown']) {
      expect(messages[key]?.message, key).toMatch(/\w{3}/);
    }
  });
});

describe('loadImage maps every failure to a code', () => {
  it('network failure', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
    );
    expect(await codeOf(loadImage(source))).toBe('network');
  });

  it.each([
    [401, 'blocked'],
    [403, 'blocked'],
    [404, 'not-found'],
    [410, 'not-found'],
    [500, 'http'],
    [429, 'http'],
  ])('HTTP %i → %s', async (status, code) => {
    respond('nope', { status });
    expect(await codeOf(loadImage(source))).toBe(code);
  });

  it('SVG, by type or by sniffing an untyped body', async () => {
    respond('<svg/>', { headers: { 'content-type': 'image/svg+xml' } });
    expect(await codeOf(loadImage(source))).toBe('svg');
    respond('<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg">', {
      headers: { 'content-type': 'text/plain' },
    });
    expect(await codeOf(loadImage(source))).toBe('svg');
  });

  it('bytes that are not an image', async () => {
    respond('<html>login</html>', { headers: { 'content-type': 'text/html' } });
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(async () => {
        throw new DOMException('The source image could not be decoded.', 'InvalidStateError');
      }),
    );
    expect(await codeOf(loadImage(source))).toBe('decode');
  });

  it('an image beyond the canvas limits, closing its bitmap', async () => {
    respond(new Uint8Array(8), { headers: { 'content-type': 'image/png' } });
    const close = vi.fn();
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(async () => ({ width: MAX_SIDE + 1, height: 10, close })),
    );
    expect(await codeOf(loadImage(source))).toBe('too-large');
    expect(close).toHaveBeenCalledOnce();
  });
});

/** The page-side helpers succeed and return their own data URL. */
function pageRoutesWork() {
  vi.spyOn(browser.scripting, 'executeScript').mockImplementation((async (injection: {
    func: { name: string };
  }) => {
    const result =
      injection.func.name === 'describeTarget' ? null : { dataUrl: `data:,${injection.func.name}` };
    return [{ frameId: 0, result }];
  }) as never);
}

describe('withImage fallback chain', () => {
  const target = { tabId: 1, frameId: 0, srcUrl: 'https://x.test/a.png' };

  it('retries fetch errors through the page, then the canvas', async () => {
    pageRoutesWork();
    const tried: string[] = [];
    const result = await withImage(target, async ({ fetchUrl }) => {
      tried.push(fetchUrl);
      if (!fetchUrl.endsWith('captureInPage')) throw new PipelineError('blocked');
      return 'ok';
    });
    expect(result.via).toBe('canvas');
    expect(tried).toEqual(['https://x.test/a.png', 'data:,fetchInPage', 'data:,captureInPage']);
  });

  it('reports the first error when every route fails', async () => {
    pageRoutesWork();
    let n = 0;
    const codes = ['not-found', 'blocked', 'decode'] as const;
    expect(
      await codeOf(
        withImage(target, async () => {
          throw new PipelineError(codes[n++]!);
        }),
      ),
    ).toBe('not-found');
  });

  it.each(['svg', 'too-large', 'engine', 'clipboard', 'interrupted', 'cancelled'] as const)(
    '%s stops the chain',
    async (code) => {
      pageRoutesWork();
      const use = vi.fn(async () => {
        throw new PipelineError(code);
      });
      expect(await codeOf(withImage(target, use))).toBe(code);
      expect(use).toHaveBeenCalledOnce();
      expect(isFinalError(new PipelineError(code))).toBe(true);
    },
  );

  it('a restricted page with an unreadable blob: URL reports blocked', async () => {
    vi.spyOn(browser.scripting, 'executeScript').mockRejectedValue(new Error('Cannot access contents'));
    const use = vi.fn(async () => 'never');
    expect(await codeOf(withImage({ ...target, srcUrl: 'blob:https://x.test/id' }, use))).toBe('blocked');
    expect(use).not.toHaveBeenCalled();
  });
});
