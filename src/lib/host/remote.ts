import { DEFAULT_IDLE_MS } from '../engine/engine';
import { PipelineError } from '../pipeline/errors';
import { OFFSCREEN_IDLE, OFFSCREEN_TARGET, type HostRequest, type HostResponse } from './protocol';

const OFFSCREEN_PATH = '/offscreen.html';
let creating: Promise<void> | undefined;

async function hasOffscreen(): Promise<boolean> {
  const contexts = await browser.runtime.getContexts({
    contextTypes: [browser.runtime.ContextType.OFFSCREEN_DOCUMENT],
  });
  return contexts.length > 0;
}

async function ensureOffscreen(): Promise<void> {
  if (await hasOffscreen()) return;
  creating ??= browser.offscreen
    .createDocument({
      url: OFFSCREEN_PATH,
      reasons: [browser.offscreen.Reason.WORKERS],
      justification: 'Runs the on-device background-removal model in a Web Worker.',
    })
    .finally(() => (creating = undefined));
  await creating;
}

/** Chromium: forwards host requests to the offscreen document, creating it on demand. */
export async function callOffscreenHost<T>(request: HostRequest): Promise<T> {
  if (
    (request.type === 'status' || request.type === 'unload' || request.type === 'set-idle') &&
    !(await hasOffscreen())
  ) {
    // Nothing loaded; answer without spinning up the document.
    if (request.type === 'status') return { state: 'unloaded', idleMs: DEFAULT_IDLE_MS } as T;
    return null as T;
  }
  await ensureOffscreen();
  const response = (await browser.runtime.sendMessage({
    target: OFFSCREEN_TARGET,
    request,
  })) as HostResponse<T>;
  if (!response) throw new Error('No response from the offscreen document');
  if (!response.ok)
    throw response.code ? new PipelineError(response.code, response.error) : new Error(response.error);
  return response.value;
}

/** Closes the offscreen document once its engine has unloaded after idling. */
export function listenForOffscreenIdle(): void {
  browser.runtime.onMessage.addListener((message: { type?: string }) => {
    if (message?.type !== OFFSCREEN_IDLE) return;
    void browser.offscreen.closeDocument().catch(() => undefined);
  });
}
