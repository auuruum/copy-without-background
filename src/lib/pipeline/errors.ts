export type PipelineErrorCode =
  /** The server refused the request (401/403), e.g. hotlink protection. */
  | 'blocked'
  | 'not-found'
  | 'http'
  | 'network'
  | 'svg'
  | 'too-large'
  | 'decode'
  | 'engine'
  /** The browser couldn't save the file. */
  | 'download'
  /** Firefox: writing the clipboard from the background failed. */
  | 'clipboard'
  /** The stored result was released or timed out before it was used. */
  | 'expired'
  /** The inference host went away mid-job (offscreen document closed, extension reloaded). */
  | 'interrupted'
  /** The user cancelled the job; its result is discarded. */
  | 'cancelled';

export class PipelineError extends Error {
  readonly code: PipelineErrorCode;

  constructor(code: PipelineErrorCode, message?: string) {
    super(message ?? code);
    this.name = 'PipelineError';
    this.code = code;
  }
}

export function errorCode(error: unknown): PipelineErrorCode | undefined {
  return error instanceof PipelineError ? error.code : undefined;
}

/** Errors that retrying the image through another fetch route can't fix. */
export function isFinalError(error: unknown): boolean {
  const code = errorCode(error);
  return code !== undefined && !['blocked', 'not-found', 'http', 'network', 'decode'].includes(code);
}
