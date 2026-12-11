import { errorCode, type PipelineErrorCode } from '../pipeline/errors';

export const ERROR_KEYS: Record<Exclude<PipelineErrorCode, 'cancelled'>, string> = {
  blocked: 'errorBlocked',
  'not-found': 'errorNotFound',
  http: 'errorHttp',
  network: 'errorNetwork',
  svg: 'errorSvg',
  'too-large': 'errorTooLarge',
  decode: 'errorDecode',
  engine: 'errorEngine',
  download: 'errorDownload',
  clipboard: 'errorClipboard',
  expired: 'errorExpired',
  interrupted: 'errorInterrupted',
};

/** The i18n message name explaining a failed job. */
export function errorMessageKey(error: unknown): string {
  const code = errorCode(error);
  return code && code !== 'cancelled' ? ERROR_KEYS[code] : 'errorUnknown';
}
