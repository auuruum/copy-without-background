import '@/lib/ui/rows.css';
import './style.css';
import { PNG_PORT_PREFIX } from '@/lib/host/protocol';
import { JOB_COMMAND, TAB_JOBS, type JobCommandMessage, type JobView } from '@/lib/jobs/types';
import { MODELS } from '@/lib/models';
import { copyFromHost } from '@/lib/output/page';
import { askWhereToSave, forceCpu, lastBackend, selectedModel } from '@/lib/settings';
import { syncRows, type Translate } from '@/lib/ui/rows';

const t: Translate = (key, substitutions) => browser.i18n.getMessage(key as never, substitutions);
const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;

const MODEL_HINTS: Record<string, string> = { 'isnet-general-use-fp16': 'modelHintIsnet' };

const WEBGPU_STEPS = import.meta.env.FIREFOX
  ? ['webgpuFirefox1', 'webgpuFirefox2', 'webgpuFirefox3']
  : ['webgpuChromium1', 'webgpuChromium2', 'webgpuChromium3'];

function localize(): void {
  for (const node of document.querySelectorAll<HTMLElement>('[data-i18n]')) {
    node.textContent = t(node.dataset.i18n!);
  }
  document.documentElement.lang = browser.i18n.getUILanguage();
  $('#version').textContent = `v${browser.runtime.getManifest().version}`;
  const steps = $('#webgpu-steps');
  for (const key of WEBGPU_STEPS) {
    const li = document.createElement('li');
    li.textContent = t(key);
    steps.append(li);
  }
}

function formatSize(bytes: number): string {
  return `${Math.round(bytes / 1_000_000)} MB`;
}

async function renderModels(): Promise<void> {
  const selected = await selectedModel.getValue();
  const list = $('#models');
  for (const model of MODELS) {
    const label = document.createElement('label');
    label.className = 'model';
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = 'model';
    input.value = model.id;
    input.checked = model.id === selected || MODELS.length === 1;
    input.addEventListener('change', () => void selectedModel.setValue(model.id));
    const title = document.createElement('span');
    title.className = 'title';
    title.textContent = model.displayName;
    const size = document.createElement('span');
    size.className = 'size';
    size.textContent = formatSize(model.sizeBytes);
    const hint = document.createElement('span');
    hint.className = 'hint';
    hint.textContent = MODEL_HINTS[model.id] ? t(MODEL_HINTS[model.id]!) : '';
    label.append(input, title, size, hint);
    list.append(label);
  }
}

/** WebGPU usable here: an adapter with `shader-f16`, as the inference worker requires. */
async function probeWebGpu(): Promise<{ ok: boolean; reason?: string }> {
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<GPUAdapterLike | null> } }).gpu;
  if (!gpu) return { ok: false, reason: t('accelReasonNoWebgpu') };
  try {
    const adapter = await gpu.requestAdapter();
    if (!adapter) return { ok: false, reason: t('accelReasonNoAdapter') };
    if (!adapter.features.has('shader-f16')) return { ok: false, reason: t('accelReasonNoF16') };
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: String(error) };
  }
}

interface GPUAdapterLike {
  features: { has(name: string): boolean };
}

async function renderAcceleration(): Promise<void> {
  const cpu = await forceCpu.getValue();
  for (const input of document.querySelectorAll<HTMLInputElement>('input[name="accel"]')) {
    input.checked = input.value === (cpu ? 'cpu' : 'auto');
  }
  let onGpu: boolean;
  let reason: string | undefined;
  if (cpu) {
    onGpu = false;
    reason = t('accelReasonForced');
  } else {
    // What the last job actually ran on beats a probe from the popup.
    const last = await lastBackend.getValue();
    if (last) {
      onGpu = last.backend === 'webgpu';
      reason = last.fallbackReason;
    } else {
      const probe = await probeWebGpu();
      onGpu = probe.ok;
      reason = probe.reason;
    }
  }
  $('#accel-status').textContent = t(onGpu ? 'accelGpu' : 'accelCpu');
  $('#accel-reason').hidden = onGpu || !reason;
  $('#accel-reason').textContent = onGpu ? '' : (reason ?? '');
  $('#webgpu-help').hidden = onGpu || cpu;
}

async function renderPermission(): Promise<void> {
  if (!import.meta.env.FIREFOX) return;
  const origins = ['<all_urls>'];
  const granted = await browser.permissions.contains({ origins });
  $('#permission').hidden = granted;
  $('#grant').addEventListener('click', async () => {
    if (await browser.permissions.request({ origins })) $('#permission').hidden = true;
  });
}

async function activeTabId(): Promise<number | undefined> {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  return tab?.id;
}

function sendCommand(jobId: string, command: JobCommandMessage['command']): void {
  void browser.runtime
    .sendMessage({ type: JOB_COMMAND, jobId, command } satisfies JobCommandMessage)
    .then(refreshJobs);
}

let tabId: number | undefined;

async function refreshJobs(): Promise<void> {
  if (tabId === undefined) return;
  const jobs =
    ((await browser.runtime.sendMessage({ type: TAB_JOBS, tabId })) as JobView[] | undefined) ?? [];
  $('#jobs').hidden = jobs.length === 0;
  syncRows($('#jobs .rows'), jobs, t, {
    command: sendCommand,
    // The popup is a focused document, so it can write the clipboard itself (Chromium fallback).
    copy: (jobId) =>
      void copyFromHost(PNG_PORT_PREFIX + jobId).then((r) => r.ok && sendCommand(jobId, 'copied')),
  });
}

async function main(): Promise<void> {
  localize();
  for (const input of document.querySelectorAll<HTMLInputElement>('input[name="accel"]')) {
    input.addEventListener('change', async () => {
      await forceCpu.setValue(input.value === 'cpu');
      // The last job's backend reflects the old setting.
      await lastBackend.removeValue();
      await renderAcceleration();
    });
  }
  const askSave = $<HTMLInputElement>('#ask-save');
  askSave.checked = await askWhereToSave.getValue();
  askSave.addEventListener('change', () => void askWhereToSave.setValue(askSave.checked));
  // `?tab=` lets tests open the popup as a page for a given tab.
  const tabParam = new URLSearchParams(location.search).get('tab');
  tabId = tabParam ? Number(tabParam) : await activeTabId();
  await Promise.all([renderModels(), renderAcceleration(), renderPermission(), refreshJobs()]);
  // Keep the job rows current while the popup is open.
  setInterval(() => void refreshJobs(), 750);
  document.body.dataset.ready = 'true';
}

void main();
