import type { ClickTarget } from '../acquire';
import type { OutputAction } from '../host/protocol';
import { isActive, type ActiveStage, type JobCommand, type JobView } from './types';

/** How a job's `execute` ended when it didn't throw. */
export type ExecuteResult = 'copied' | 'saved' | 'copy-failed';

export interface JobContext {
  id: string;
  target: ClickTarget;
  action: OutputAction;
  setStage(stage: ActiveStage): void;
  /** Throws once the user cancelled the job. Call it at stage boundaries. */
  checkpoint(): void;
}

export interface QueueDeps {
  execute(job: JobContext): Promise<ExecuteResult>;
  render(tabId: number, jobs: JobView[]): void;
  /** A running job was cancelled: tell the host to discard its result. */
  cancelRunning(jobId: string): void;
  /** Free a stored result (a `copy-failed` job that won't be used anymore). */
  release(jobId: string): void;
  /** "Download instead" for a `copy-failed` job. Resolves once the download finished. */
  downloadResult(jobId: string): Promise<void>;
  describeError(error: unknown): string;
  /** Success rows close themselves after this long. */
  successHideMs?: number;
}

export class CancelledError extends Error {
  constructor() {
    super('Cancelled');
    this.name = 'CancelledError';
  }
}

interface Job {
  view: JobView;
  target: ClickTarget;
  cancelled: boolean;
  hideTimer?: ReturnType<typeof setTimeout>;
}

/** All jobs across tabs. Runs one at a time in click order; each tab sees only its own rows. */
export class JobQueue {
  #deps: QueueDeps;
  #jobs = new Map<string, Job>();
  #pending: string[] = [];
  #running = false;
  #cpuEstimateS?: number;

  constructor(deps: QueueDeps) {
    this.#deps = deps;
  }

  enqueue(target: ClickTarget, action: OutputAction, name: string, id: string = crypto.randomUUID()): string {
    const view: JobView = { id, action, name, stage: 'queued', cpuEstimateS: this.#cpuEstimateS };
    this.#jobs.set(id, { view, target, cancelled: false });
    this.#pending.push(id);
    this.#render(target.tabId);
    void this.#pump();
    return id;
  }

  /** Expected CPU time per image, or `undefined` when on GPU. Applies to all unfinished rows. */
  setCpuEstimate(seconds: number | undefined): void {
    this.#cpuEstimateS = seconds;
    const tabs = new Set<number>();
    for (const job of this.#jobs.values()) {
      if (!isActive(job.view.stage) || job.view.cpuEstimateS === seconds) continue;
      job.view.cpuEstimateS = seconds;
      tabs.add(job.target.tabId);
    }
    for (const tabId of tabs) this.#render(tabId);
  }

  /** A stage update from the inference host for the running job. */
  report(jobId: string, stage: ActiveStage): void {
    const job = this.#jobs.get(jobId);
    if (job && !job.cancelled && isActive(job.view.stage) && job.view.stage !== 'queued')
      this.#setStage(job, stage);
  }

  jobsForTab(tabId: number): JobView[] {
    return [...this.#jobs.values()].filter((j) => j.target.tabId === tabId).map((j) => ({ ...j.view }));
  }

  get size(): number {
    return this.#jobs.size;
  }

  /** Whether any job is waiting or running. */
  get busy(): boolean {
    return [...this.#jobs.values()].some((j) => isActive(j.view.stage));
  }

  /**
   * The tab started loading a new document. Jobs keep running and show up in the new page; failed
   * rows belonged to the old page and are dropped. `copy-failed` rows stay: their result is still usable.
   */
  navigated(tabId: number): void {
    for (const job of this.#jobs.values()) {
      if (job.target.tabId === tabId && job.view.stage === 'error') this.#jobs.delete(job.view.id);
    }
  }

  /** Sends the tab's rows again, e.g. to a freshly loaded document. */
  rerender(tabId: number): void {
    if (this.jobsForTab(tabId).length) this.#render(tabId);
  }

  command(jobId: string, command: JobCommand): void {
    const job = this.#jobs.get(jobId);
    if (!job) return;
    switch (command) {
      case 'close':
        this.#close(job);
        break;
      case 'copied':
        if (job.view.stage === 'copy-failed') {
          this.#deps.release(jobId);
          this.#finish(job, 'copied');
        }
        break;
      case 'download':
        if (job.view.stage === 'copy-failed') void this.#downloadInstead(job);
        break;
    }
  }

  /** The tab was closed: drop its jobs without rendering. */
  dropTab(tabId: number): void {
    for (const job of this.#jobs.values()) {
      if (job.target.tabId !== tabId) continue;
      this.#discard(job);
      this.#jobs.delete(job.view.id);
    }
  }

  #close(job: Job): void {
    this.#discard(job);
    this.#remove(job);
  }

  #discard(job: Job): void {
    const { id, stage } = job.view;
    clearTimeout(job.hideTimer);
    job.cancelled = true;
    if (stage === 'queued') this.#pending = this.#pending.filter((p) => p !== id);
    else if (isActive(stage)) this.#deps.cancelRunning(id);
    else if (stage === 'copy-failed') this.#deps.release(id);
  }

  async #downloadInstead(job: Job): Promise<void> {
    this.#setStage(job, 'saving');
    try {
      await this.#deps.downloadResult(job.view.id);
      this.#finish(job, 'saved');
    } catch (error) {
      this.#fail(job, error);
    }
  }

  async #pump(): Promise<void> {
    if (this.#running) return;
    this.#running = true;
    try {
      let id: string | undefined;
      while ((id = this.#pending.shift())) {
        const job = this.#jobs.get(id);
        if (job) await this.#execute(job);
      }
    } finally {
      this.#running = false;
    }
  }

  async #execute(job: Job): Promise<void> {
    const { id, action } = job.view;
    const context: JobContext = {
      id,
      target: job.target,
      action,
      setStage: (stage) => {
        if (!job.cancelled) this.#setStage(job, stage);
      },
      checkpoint: () => {
        if (job.cancelled) throw new CancelledError();
      },
    };
    this.#setStage(job, 'fetching');
    try {
      const result = await this.#deps.execute(context);
      if (job.cancelled) {
        if (result === 'copy-failed') this.#deps.release(id);
        return;
      }
      if (result === 'copy-failed') this.#setStage(job, 'copy-failed');
      else this.#finish(job, result);
    } catch (error) {
      if (job.cancelled) return;
      // E.g. the user dismissed the Save As dialog: nothing to report.
      if (error instanceof CancelledError) this.#remove(job);
      else this.#fail(job, error);
    }
  }

  #finish(job: Job, stage: 'copied' | 'saved'): void {
    job.view.cpuEstimateS = undefined;
    this.#setStage(job, stage);
    job.hideTimer = setTimeout(() => this.#remove(job), this.#deps.successHideMs ?? 4000);
  }

  #fail(job: Job, error: unknown): void {
    job.view.error = this.#deps.describeError(error);
    job.view.cpuEstimateS = undefined;
    this.#setStage(job, 'error');
  }

  #setStage(job: Job, stage: JobView['stage']): void {
    if (!this.#jobs.has(job.view.id)) return;
    job.view.stage = stage;
    if (stage === 'copy-failed') job.view.cpuEstimateS = undefined;
    this.#render(job.target.tabId);
  }

  #remove(job: Job): void {
    if (!this.#jobs.delete(job.view.id)) return;
    this.#render(job.target.tabId);
  }

  #render(tabId: number): void {
    this.#deps.render(tabId, this.jobsForTab(tabId));
  }
}
