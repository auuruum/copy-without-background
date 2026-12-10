export type PipelineErrorCode =
  /** The server refused the request (401/403), e.g. hotlink protection. */
  'blocked' | 'not-found' | 'http' | 'network' | 'svg' | 'too-large' | 'decode' | 'engine';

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
