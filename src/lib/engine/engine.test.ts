import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ISNET } from '../models';
import type { RgbaImage } from '../pipeline/tensor';
import { InferenceEngine, type EngineState, type WorkerLike } from './engine';
import type { FromWorker, ToWorker } from './protocol';

class FakeWorker implements WorkerLike {
  received: ToWorker[] = [];
  terminated = false;
  failLoad = false;
  silent = false;
  #listeners: Record<string, ((event: never) => void)[]> = {};

  addEventListener(type: string, listener: (event: never) => void): void {
    (this.#listeners[type] ??= []).push(listener);
  }

  postMessage(message: unknown): void {
    const msg = message as ToWorker;
    this.received.push(msg);
    if (this.silent) return;
    const reply: FromWorker =
      msg.type === 'load'
        ? this.failLoad
          ? { id: msg.id, ok: false, error: 'boom' }
          : { id: msg.id, ok: true, result: { backend: 'wasm', threads: 1, loadMs: 5 } }
        : {
            id: msg.id,
            ok: true,
            result: { mask: new Float32Array(4), backend: 'wasm', preMs: 1, inferMs: 2, postMs: 3 },
          };
    if (msg.type === 'run' && msg.output === 'cutout') {
      queueMicrotask(() => this.emit('message', { data: { id: msg.id, stage: 'cleaning-edges' } }));
    }
    queueMicrotask(() => this.emit('message', { data: reply }));
  }

  emit(type: string, event: unknown): void {
    for (const l of this.#listeners[type] ?? []) l(event as never);
  }

  terminate(): void {
    this.terminated = true;
  }
}

const image = (): RgbaImage => ({ width: 2, height: 2, data: new Uint8Array(16) });

describe('InferenceEngine', () => {
  let workers: FakeWorker[];
  let engine: InferenceEngine;
  let states: EngineState[];

  beforeEach(() => {
    vi.useFakeTimers();
    workers = [];
    engine = new InferenceEngine({
      createWorker: () => {
        const w = new FakeWorker();
        workers.push(w);
        return w;
      },
      resolveUrl: (p) => `ext://${p}`,
      idleMs: 1_000,
    });
    states = [];
    engine.onStateChange((s) => states.push(s));
  });

  afterEach(() => vi.useRealTimers());

  it('loads lazily on the first run and reuses the model afterwards', async () => {
    const stages: string[] = [];
    const first = await engine.run(image(), {
      model: ISNET,
      preferCpu: false,
      onStage: (s) => stages.push(s),
    });
    const second = await engine.run(image(), { model: ISNET, preferCpu: false });
    expect(first.coldStart).toBe(true);
    expect(first.timings.loadMs).toBe(5);
    expect(second.coldStart).toBe(false);
    expect(stages).toEqual(['loading-model', 'removing-background', 'cleaning-edges']);
    expect(workers).toHaveLength(1);
    expect(workers[0]!.received.map((m) => m.type)).toEqual(['load', 'run', 'run']);
    const load = workers[0]!.received[0]!;
    expect(load.type === 'load' && load.modelUrl).toBe('ext://models/isnet-general-use-fp16.onnx');
  });

  it('terminates the worker after the idle timeout, and reloads on the next run', async () => {
    await engine.run(image(), { model: ISNET, preferCpu: false });
    vi.advanceTimersByTime(999);
    expect(engine.state).toBe('ready');
    vi.advanceTimersByTime(1);
    expect(engine.state).toBe('unloaded');
    expect(workers[0]!.terminated).toBe(true);
    const again = await engine.run(image(), { model: ISNET, preferCpu: false });
    expect(again.coldStart).toBe(true);
    expect(workers).toHaveLength(2);
    expect(states).toEqual([
      'loading',
      'ready',
      'running',
      'ready',
      'unloaded',
      'loading',
      'ready',
      'running',
      'ready',
    ]);
  });

  it('restarts the idle timer on every run', async () => {
    await engine.run(image(), { model: ISNET, preferCpu: false });
    vi.advanceTimersByTime(800);
    await engine.run(image(), { model: ISNET, preferCpu: false });
    vi.advanceTimersByTime(800);
    expect(engine.state).toBe('ready');
  });

  it('reloads in a fresh worker when the CPU setting changes', async () => {
    await engine.run(image(), { model: ISNET, preferCpu: false });
    const cpu = await engine.run(image(), { model: ISNET, preferCpu: true });
    expect(cpu.coldStart).toBe(true);
    expect(workers[0]!.terminated).toBe(true);
    const load = workers[1]!.received[0]!;
    expect(load.type === 'load' && load.preferCpu).toBe(true);
  });

  it('runs jobs one at a time in call order', async () => {
    const order: number[] = [];
    await Promise.all(
      [1, 2, 3].map((n) => engine.run(image(), { model: ISNET, preferCpu: false }).then(() => order.push(n))),
    );
    expect(order).toEqual([1, 2, 3]);
  });

  it('rejects and unloads when the model fails to load, then retries cleanly', async () => {
    engine = new InferenceEngine({
      createWorker: () => Object.assign(new FakeWorker(), { failLoad: true }),
      resolveUrl: (p) => p,
    });
    await expect(engine.run(image(), { model: ISNET, preferCpu: false })).rejects.toThrow('boom');
    expect(engine.state).toBe('unloaded');
    await expect(engine.run(image(), { model: ISNET, preferCpu: false })).rejects.toThrow('boom');
  });

  it('rejects pending work and unloads when the worker crashes', async () => {
    let worker: FakeWorker | undefined;
    engine = new InferenceEngine({
      createWorker: () => (worker = Object.assign(new FakeWorker(), { silent: true })),
      resolveUrl: (p) => p,
    });
    const pending = engine.run(image(), { model: ISNET, preferCpu: false });
    await vi.waitFor(() => expect(worker?.received).toHaveLength(1));
    worker!.emit('error', { message: 'out of memory' });
    await expect(pending).rejects.toThrow('out of memory');
    expect(engine.state).toBe('unloaded');
    expect(worker!.terminated).toBe(true);
  });
});
