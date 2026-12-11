import { errorCode, type PipelineErrorCode } from '../pipeline/errors';

const KEYS: Record<Exclude<PipelineErrorCode, 'cancelled'>, string> = {
  blocked: 'errorBlocked',
  'not-found': 'errorNotFound',
  http: 'errorHttp',
  network: 'errorNetwork',
  svg: 'errorSvg',
  'too-large': 'errorTooLarge',
  decode: 'errorDecode',
  engine: 'errorEngine',
  download: 'errorDownload',
};

/** The i18n message name explaining a failed job. */
export function errorMessageKey(error: unknown): string {
  const code = errorCode(error);
  if (code && code !== 'cancelled') return KEYS[code];
  const text = error instanceof Error ? error.message : String(error);
  if (/expired/i.test(text)) return 'errorExpired';
  return 'errorUnknown';
}
