import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PipelineError } from '../pipeline/errors';
import { imageName } from './name';
import { errorMessageKey } from './errors';
import { CancelledError, JobQueue, type ExecuteResult, type JobContext, type QueueDeps } from './queue';
import type { JobView } from './types';

const target = (tabId = 1) => ({ tabId, frameId: 0, srcUrl: 'https://x.test/a.png' });

/** A queue whose jobs finish only when the test settles them. */
function setup(overrides: Partial<QueueDeps> = {}) {
  const runs: { job: JobContext; resolve(r: ExecuteResult): void; reject(e: unknown): void }[] = [];
  const views = new Map<number, JobView[]>();
  const deps: QueueDeps = {
    execute: (job) =>
      new Promise<ExecuteResult>((resolve, reject) => {
        runs.push({ job, resolve, reject });
      }),
    render: (tabId, jobs) => views.set(tabId, jobs),
    cancelRunning: vi.fn(),
    release: vi.fn(),
    downloadResult: vi.fn(async () => undefined),
    describeError: (e) => `failed: ${(e as Error).message}`,
    ...overrides,
  };
  const queue = new JobQueue(deps);
  const stages = (tabId = 1) => (views.get(tabId) ?? []).map((j) => `${j.name}:${j.stage}`);
  return { queue, deps, runs, views, stages };
}

describe('JobQueue', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
  afterEach(() => vi.useRealTimers());

  it('runs jobs one at a time in click order', async () => {
    const { queue, runs, stages } = setup();
    queue.enqueue(target(), 'copy', 'a');
    queue.enqueue(target(), 'download', 'b');
    queue.enqueue(target(), 'copy', 'c');
    await vi.advanceTimersByTimeAsync(0);
    expect(runs).toHaveLength(1);
    expect(stages()).toEqual(['a:fetching', 'b:queued', 'c:queued']);
    runs[0]!.job.setStage('copying');
    expect(stages()[0]).toBe('a:copying');
    runs[0]!.resolve('copied');
    await vi.advanceTimersByTimeAsync(0);
    expect(runs).toHaveLength(2);
    expect(stages()).toEqual(['a:copied', 'b:fetching', 'c:queued']);
  });

  it('auto-hides successes after ~4 s; errors stay until closed', async () => {
    const { queue, runs, stages } = setup();
    const a = queue.enqueue(target(), 'copy', 'a');
    const b = queue.enqueue(target(), 'copy', 'b');
    await vi.advanceTimersByTimeAsync(0);
    runs[0]!.resolve('copied');
    await vi.advanceTimersByTimeAsync(0);
    runs[1]!.reject(new Error('boom'));
    await vi.advanceTimersByTimeAsync(3999);
    expect(stages()).toEqual(['a:copied', 'b:error']);
    await vi.advanceTimersByTimeAsync(1);
    expect(stages()).toEqual(['b:error']);
    expect(queue.jobsForTab(1)[0]!.error).toBe('failed: boom');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(stages()).toEqual(['b:error']);
    queue.command(b, 'close');
    expect(stages()).toEqual([]);
    expect(queue.size).toBe(0);
    queue.command(a, 'close'); // already gone: no-op
  });

  it('cancelling a queued job removes it without running it', async () => {
    const { queue, runs, stages } = setup();
    queue.enqueue(target(), 'copy', 'a');
    const b = queue.enqueue(target(), 'copy', 'b');
    queue.enqueue(target(), 'copy', 'c');
    queue.command(b, 'close');
    expect(stages()).toEqual(['a:fetching', 'c:queued']);
    runs[0]!.resolve('copied');
    await vi.advanceTimersByTimeAsync(0);
    expect(runs.map((r) => r.job.id)).not.toContain(b);
    expect(runs).toHaveLength(2);
  });

  it('cancelling a running job tells the host, hides the row and ignores its result', async () => {
    const { queue, runs, stages, deps } = setup();
    const a = queue.enqueue(target(), 'copy', 'a');
    queue.enqueue(target(), 'copy', 'b');
    await vi.advanceTimersByTimeAsync(0);
    queue.command(a, 'close');
    expect(deps.cancelRunning).toHaveBeenCalledWith(a);
    expect(stages()).toEqual(['b:queued']);
    expect(() => runs[0]!.job.checkpoint()).toThrow(CancelledError);
    runs[0]!.job.setStage('copying'); // late updates are dropped
    runs[0]!.resolve('copy-failed');
    await vi.advanceTimersByTimeAsync(0);
    expect(deps.release).toHaveBeenCalledWith(a);
    expect(stages()).toEqual(['b:fetching']);
  });

  it('copy-failed rows wait for click-to-copy or download-instead', async () => {
    const { queue, runs, stages, deps } = setup();
    const a = queue.enqueue(target(), 'copy', 'a');
    const b = queue.enqueue(target(), 'copy', 'b');
    await vi.advanceTimersByTimeAsync(0);
    runs[0]!.resolve('copy-failed');
    await vi.advanceTimersByTimeAsync(0);
    runs[1]!.resolve('copy-failed');
    await vi.advanceTimersByTimeAsync(0);
    expect(stages()).toEqual(['a:copy-failed', 'b:copy-failed']);
    await vi.advanceTimersByTimeAsync(60_000);
    queue.command(a, 'copied');
    expect(deps.release).toHaveBeenCalledWith(a);
    queue.command(b, 'download');
    expect(stages()).toEqual(['a:copied', 'b:saving']);
    await vi.advanceTimersByTimeAsync(0);
    expect(deps.downloadResult).toHaveBeenCalledWith(b);
    expect(stages()).toEqual(['a:copied', 'b:saved']);
  });

  it('a cancelled Save As removes the row silently', async () => {
    const { queue, runs, stages } = setup();
    queue.enqueue(target(), 'download', 'a');
    await vi.advanceTimersByTimeAsync(0);
    runs[0]!.reject(new CancelledError());
    await vi.advanceTimersByTimeAsync(0);
    expect(stages()).toEqual([]);
  });

  it('keeps tabs apart, shows the CPU estimate on unfinished rows, and drops closed tabs', async () => {
    const { queue, runs, stages, deps } = setup();
    queue.enqueue(target(1), 'copy', 'a');
    queue.enqueue(target(2), 'copy', 'b');
    await vi.advanceTimersByTimeAsync(0);
    queue.setCpuEstimate(3);
    expect(queue.jobsForTab(1)[0]!.cpuEstimateS).toBe(3);
    expect(queue.jobsForTab(2)[0]!.cpuEstimateS).toBe(3);
    queue.report(runs[0]!.job.id, 'removing-background');
    expect(stages(1)).toEqual(['a:removing-background']);
    expect(stages(2)).toEqual(['b:queued']);
    runs[0]!.resolve('copied');
    await vi.advanceTimersByTimeAsync(0);
    expect(queue.jobsForTab(1)[0]!.cpuEstimateS).toBeUndefined();
    queue.dropTab(2);
    expect(deps.cancelRunning).toHaveBeenCalledWith(runs[1]!.job.id);
    expect(queue.jobsForTab(2)).toEqual([]);
  });

  it('is busy while jobs wait or run; navigation drops only failed rows', async () => {
    const { queue, runs, stages } = setup();
    expect(queue.busy).toBe(false);
    queue.enqueue(target(), 'download', 'a');
    queue.enqueue(target(), 'copy', 'b');
    queue.enqueue(target(), 'download', 'c');
    expect(queue.busy).toBe(true);
    runs[0]!.reject(new Error('404'));
    await vi.advanceTimersByTimeAsync(0);
    runs[1]!.resolve('copy-failed');
    await vi.advanceTimersByTimeAsync(0);
    expect(stages()).toEqual(['a:error', 'b:copy-failed', 'c:fetching']);

    queue.navigated(1);
    queue.rerender(1);
    expect(stages()).toEqual(['b:copy-failed', 'c:fetching']);
    runs[2]!.resolve('saved');
    await vi.advanceTimersByTimeAsync(0);
    expect(queue.busy).toBe(false);
  });
});

describe('errorMessageKey', () => {
  it('maps pipeline codes and leaves unknown errors generic', () => {
    expect(errorMessageKey(new PipelineError('blocked'))).toBe('errorBlocked');
    expect(errorMessageKey(new PipelineError('svg'))).toBe('errorSvg');
    expect(errorMessageKey(new PipelineError('expired'))).toBe('errorExpired');
    expect(errorMessageKey(new PipelineError('cancelled'))).toBe('errorUnknown');
    expect(errorMessageKey(new Error('Result expired'))).toBe('errorUnknown');
    expect(errorMessageKey('weird')).toBe('errorUnknown');
  });
});

describe('imageName', () => {
  it('uses the decoded file name, else the host', () => {
    expect(imageName('https://cdn.test/a/my%20photo.jpg?w=2')).toBe('my photo.jpg');
    expect(imageName('https://cdn.test/')).toBe('cdn.test');
    expect(imageName('data:image/png;base64,AAAA')).toBe('image');
    expect(imageName('blob:https://x.test/uuid')).toBe('image');
  });
});
