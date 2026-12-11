import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PipelineError, errorCode } from '../pipeline/errors';
import { createLocalHost } from './local';
import type { HostRequest } from './protocol';
import { callOffscreenHost } from './remote';

const load = vi.hoisted(() => ({ loadImage: vi.fn() }));
vi.mock('../pipeline/load', () => load);

const codeOf = (promise: Promise<unknown>) =>
  promise.then(
    () => 'resolved',
    (error: unknown) => errorCode(error) ?? String(error),
  );

const source = { fetchUrl: 'https://x.test/a.png', originalUrl: 'https://x.test/a.png' };
const process = (jobId: string, action: 'copy' | 'download' = 'copy'): HostRequest => ({
  type: 'process',
  jobId,
  source,
  modelId: 'isnet-general-use',
  preferCpu: true,
  action,
});

afterEach(() => vi.restoreAllMocks());

describe('callOffscreenHost', () => {
  beforeEach(() => {
    Object.assign(browser.runtime, {
      ContextType: { OFFSCREEN_DOCUMENT: 'OFFSCREEN_DOCUMENT' },
      getContexts: async () => [{}],
    });
  });

  it('a closed or crashed offscreen document is "interrupted"', async () => {
    vi.spyOn(browser.runtime, 'sendMessage').mockRejectedValueOnce(
      new Error('A listener indicated an asynchronous response, but the message channel closed'),
    );
    expect(await codeOf(callOffscreenHost({ type: 'release', jobId: 'a' }))).toBe('interrupted');
    vi.spyOn(browser.runtime, 'sendMessage').mockResolvedValueOnce(undefined);
    expect(await codeOf(callOffscreenHost({ type: 'release', jobId: 'a' }))).toBe('interrupted');
  });

  it('keeps the code of a host error', async () => {
    vi.spyOn(browser.runtime, 'sendMessage').mockResolvedValueOnce({
      ok: false,
      error: 'x',
      code: 'svg',
    } as never);
    expect(await codeOf(callOffscreenHost(process('a')))).toBe('svg');
  });
});

const image = () => ({ width: 2, height: 2, data: new Uint8Array(16) });

function setup(writeClipboard?: (png: Blob) => Promise<void>) {
  const host = createLocalHost({ writeClipboard });
  load.loadImage.mockImplementation(async () => ({
    image: image(),
    filename: 'a-no-bg.png',
    mime: 'image/png',
  }));
  const run = vi.spyOn(host.engine, 'run').mockImplementation(async () => ({
    png: new Blob(['png']),
    backend: 'wasm',
    threads: 1,
    coldStart: false,
    timings: { preMs: 0, inferMs: 0, postMs: 0 },
  }));
  const results = async () => ((await host.handle({ type: 'status' })) as { results: number }).results;
  return { host, run, results };
}

describe('local host', () => {
  it('an engine failure is "engine"', async () => {
    const { host, run } = setup();
    run.mockRejectedValueOnce(new Error('Inference worker crashed'));
    expect(await codeOf(host.handle(process('a')))).toBe('engine');
  });

  it('Firefox: a failed clipboard write is "clipboard" and frees the result', async () => {
    const { host, results } = setup(async () => {
      throw new Error('Clipboard is not available');
    });
    expect(await codeOf(host.handle(process('a')))).toBe('clipboard');
    expect(await results()).toBe(0);
  });

  it('a released result has "expired"', async () => {
    const { host } = setup();
    await host.handle(process('a'));
    await host.handle({ type: 'release', jobId: 'a' });
    expect(await codeOf(host.handle({ type: 'blob-url', jobId: 'a' }))).toBe('expired');
  });

  it('a job cancelled mid-flight ends as "cancelled", even if it failed meanwhile', async () => {
    const { host, results } = setup();
    load.loadImage.mockImplementationOnce(async () => {
      await host.handle({ type: 'cancel', jobId: 'a' });
      throw new PipelineError('network');
    });
    expect(await codeOf(host.handle(process('a')))).toBe('cancelled');
    // The cancel mark was consumed: the same id runs normally again.
    expect(await codeOf(host.handle(process('a', 'download')))).toBe('resolved');
    expect(await results()).toBe(1);
  });
});
