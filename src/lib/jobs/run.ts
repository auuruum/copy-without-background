import { withImage, type AcquiredVia, type ClickTarget } from '../acquire';
import type { HostRequest, OutputAction, ProcessResult } from '../host/protocol';
import { copyInPage, downloadPng, type DownloadOutcome } from '../output';
import { askWhereToSave, forceCpu } from '../settings';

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

/** One menu click, end to end: acquire → remove background → copy or download. */
export async function runJob(
  callHost: CallHost,
  target: ClickTarget,
  action: OutputAction,
  jobId: string = crypto.randomUUID(),
): Promise<JobOutcome> {
  const preferCpu = await forceCpu.getValue();
  const { value: result, via } = await withImage(target, (source) =>
    callHost<ProcessResult>({ type: 'process', jobId, source, preferCpu, action }),
  );
  const outcome: JobOutcome = { jobId, action, via, result };

  if (action === 'download') {
    outcome.download = await downloadPng(result.blobUrl!, result.filename, await askWhereToSave.getValue());
    await callHost({ type: 'release', jobId });
  } else if (result.copied) {
    outcome.copied = true;
  } else {
    const copy = await copyInPage(target, jobId);
    outcome.copied = copy.ok;
    outcome.copyError = copy.error;
    if (copy.ok) await callHost({ type: 'release', jobId });
  }
  return outcome;
}
