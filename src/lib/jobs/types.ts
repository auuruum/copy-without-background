import type { OutputAction } from '../host/protocol';

export type ActiveStage =
  'queued' | 'fetching' | 'loading-model' | 'removing-background' | 'cleaning-edges' | 'copying' | 'saving';

/** `copy-failed`: the result is ready but the clipboard write failed; the row offers fallbacks. */
export type FinalStage = 'copied' | 'saved' | 'copy-failed' | 'error';

export type JobStage = ActiveStage | FinalStage;

/** What the toast and popup show for one job. */
export interface JobView {
  id: string;
  action: OutputAction;
  /** Short image name for the row title. */
  name: string;
  stage: JobStage;
  /** Human-readable, already localized. */
  error?: string;
  /** Set while the job runs (or waits) on the CPU: the expected processing time. */
  cpuEstimateS?: number;
}

/** Row buttons: ✕, "Download instead", and the toast reporting a successful click-to-copy. */
export type JobCommand = 'close' | 'download' | 'copied';

/** Background → toast (top frame of the job's tab). */
export const TOAST_UPDATE = 'cwb-toast-update';
/** Toast or popup → background. */
export const JOB_COMMAND = 'cwb-job-command';
/** Toast → background port, open while the toast shows unfinished jobs. */
export const TOAST_PORT = 'cwb-toast';
/** Popup → background: the jobs of a tab. */
export const TAB_JOBS = 'cwb-tab-jobs';

export interface ToastUpdate {
  type: typeof TOAST_UPDATE;
  jobs: JobView[];
}

export interface JobCommandMessage {
  type: typeof JOB_COMMAND;
  jobId: string;
  command: JobCommand;
}

export const isActive = (stage: JobStage): stage is ActiveStage =>
  stage !== 'copied' && stage !== 'saved' && stage !== 'copy-failed' && stage !== 'error';
