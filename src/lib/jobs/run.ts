import { withImage, type AcquiredVia, type ClickTarget } from '../acquire';
import type { HostRequest, OutputAction, ProcessResult } from '../host/protocol';
import { copyInPage, downloadPng, type DownloadOutcome } from '../output';
import { PipelineError } from '../pipeline/errors';
import { askWhereToSave, forceCpu, selectedModel } from '../settings';
import type { ActiveStage } from './types';

export type CallHost = <T>(request: HostRequest) => Promise<T>;

export interface JobOutcome {
  jobId: string;
  action: OutputAction;
  via: AcquiredVia;
  result: ProcessResult;
  download?: DownloadOutcome;
  /** `copy`: whether the clipboard holds the image. If not, the result stays in the host for the fallback. */
  copied?: boolean;
  copyError?: string;
}

export interface RunHooks {
  setStage?(stage: ActiveStage): void;
  /** Throws if the job was cancelled; called between stages. */
  checkpoint?(): void;
}

/** One menu click, end to end: acquire → remove background → copy or download. */
export async function runJob(
  callHost: CallHost,
  target: ClickTarget,
  action: OutputAction,
  jobId: string = crypto.randomUUID(),
  hooks: RunHooks = {},
): Promise<JobOutcome> {
  const [preferCpu, modelId] = await Promise.all([forceCpu.getValue(), selectedModel.getValue()]);
  const { value: result, via } = await withImage(target, (source) =>
    callHost<ProcessResult>({ type: 'process', jobId, source, modelId, preferCpu, action }),
  );
  const outcome: JobOutcome = { jobId, action, via, result };
  try {
    hooks.checkpoint?.();
  } catch (error) {
    await callHost({ type: 'release', jobId });
    throw error;
  }

  if (action === 'download') {
    hooks.setStage?.('saving');
    outcome.download = await downloadPng(result.blobUrl!, result.filename, await askWhereToSave.getValue());
    await callHost({ type: 'release', jobId });
  } else if (result.copied) {
    outcome.copied = true;
  } else {
    hooks.setStage?.('copying');
    const copy = await copyInPage(target, jobId);
    outcome.copied = copy.ok;
    outcome.copyError = copy.error;
    if (copy.ok) await callHost({ type: 'release', jobId });
  }
  return outcome;
}

/** Throws a PipelineError for a download that didn't complete (a cancelled Save As is not an error). */
export function checkDownload(download: DownloadOutcome | undefined): void {
  if (download?.state === 'complete') return;
  const error = download?.error ?? '';
  if (/cancel/i.test(error) || error === 'USER_CANCELED') throw new PipelineError('cancelled');
  throw new PipelineError('download', error || 'Download failed');
}
