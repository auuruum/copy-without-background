import { isActive, type JobCommand, type JobStage, type JobView } from '../jobs/types';

export type Translate = (key: string, substitutions?: string | string[]) => string;

const STAGE_KEYS: Record<Exclude<JobStage, 'error'>, string> = {
  queued: 'stageQueued',
  fetching: 'stageFetching',
  'loading-model': 'stageLoadingModel',
  'removing-background': 'stageRemovingBackground',
  'cleaning-edges': 'stageCleaningEdges',
  copying: 'stageCopying',
  saving: 'stageSaving',
  copied: 'stageCopied',
  saved: 'stageSaved',
  'copy-failed': 'stageCopyFailed',
};

export function stageText(job: JobView, t: Translate): string {
  return job.stage === 'error' ? (job.error ?? t('errorUnknown')) : t(STAGE_KEYS[job.stage]);
}

export interface RowHandlers {
  command(jobId: string, command: JobCommand): void;
  /** "Click to copy": runs inside the click handler, so the clipboard write has a user gesture. */
  copy(jobId: string): void;
}

function el<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, className: string) {
  const node = doc.createElement(tag);
  node.className = className;
  return node;
}

function createRow(doc: Document, id: string, t: Translate, handlers: RowHandlers): HTMLElement {
  const row = el(doc, 'div', 'row');
  row.dataset.id = id;
  const icon = el(doc, 'span', 'icon');
  icon.setAttribute('aria-hidden', 'true');
  const text = el(doc, 'div', 'text');
  const buttons = el(doc, 'div', 'buttons');
  const copy = el(doc, 'button', 'copy');
  copy.type = 'button';
  copy.textContent = t('buttonClickToCopy');
  copy.addEventListener('click', () => handlers.copy(id));
  const download = el(doc, 'button', 'download');
  download.type = 'button';
  download.textContent = t('buttonDownloadInstead');
  download.addEventListener('click', () => handlers.command(id, 'download'));
  buttons.append(copy, download);
  text.append(el(doc, 'div', 'name'), el(doc, 'div', 'stage'), el(doc, 'div', 'cpu'), buttons);
  const close = el(doc, 'button', 'close');
  close.type = 'button';
  close.textContent = '✕';
  close.addEventListener('click', () => handlers.command(id, 'close'));
  row.append(icon, text, close);
  row.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    handlers.command(id, 'close');
  });
  return row;
}

function updateRow(row: HTMLElement, job: JobView, t: Translate): void {
  const kind = isActive(job.stage) ? (job.stage === 'queued' ? 'queued' : 'running') : job.stage;
  row.dataset.stage = job.stage;
  row.dataset.kind = kind === 'copied' || kind === 'saved' ? 'done' : kind;
  const q = (selector: string) => row.querySelector<HTMLElement>(selector)!;
  q('.name').textContent = job.name;
  q('.name').title = job.name;
  q('.stage').textContent = stageText(job, t);
  const cpu = q('.cpu');
  cpu.hidden = job.cpuEstimateS === undefined;
  cpu.textContent = job.cpuEstimateS === undefined ? '' : t('cpuLine', String(job.cpuEstimateS));
  q('.buttons').hidden = job.stage !== 'copy-failed';
  const label = t(isActive(job.stage) ? 'buttonCancel' : 'buttonClose');
  q('.close').setAttribute('aria-label', label);
  q('.close').title = label;
}

/** Whether keyboard focus can stay on `node`: still in the list and not inside a hidden part. */
const canHoldFocus = (list: HTMLElement, node: Element) => list.contains(node) && !node.closest('[hidden]');

/**
 * Brings `list` in line with `jobs`, keeping existing rows (and their focus) in place. If the focused
 * button disappears (its row closed, or the button got hidden), focus moves to the close button of
 * the row now in the same place, so keyboard users don't land back at the top of the page.
 */
export function syncRows(list: HTMLElement, jobs: JobView[], t: Translate, handlers: RowHandlers): void {
  const focused = (list.getRootNode() as Document | ShadowRoot).activeElement;
  const focusedRow = focused && list.contains(focused) ? focused.closest<HTMLElement>('.row') : null;
  const focusedIndex = focusedRow ? Array.from(list.children).indexOf(focusedRow) : -1;
  syncRowElements(list, jobs, t, handlers);
  if (!focused || focusedIndex < 0 || canHoldFocus(list, focused)) return;
  const row = focusedRow!.isConnected
    ? focusedRow!
    : list.children[Math.min(focusedIndex, list.children.length - 1)];
  row?.querySelector<HTMLElement>('.close')?.focus();
}

function syncRowElements(list: HTMLElement, jobs: JobView[], t: Translate, handlers: RowHandlers): void {
  const doc = list.ownerDocument;
  const existing = new Map<string, HTMLElement>();
  for (const row of Array.from(list.children) as HTMLElement[]) existing.set(row.dataset.id!, row);
  const wanted = new Set(jobs.map((j) => j.id));
  for (const [id, row] of existing) if (!wanted.has(id)) row.remove();
  let previous: Element | null = null;
  for (const job of jobs) {
    const row = existing.get(job.id) ?? createRow(doc, job.id, t, handlers);
    updateRow(row, job, t);
    const expectedNext: Element | null = previous ? previous.nextElementSibling : list.firstElementChild;
    if (expectedNext !== row) {
      if (previous) previous.after(row);
      else list.prepend(row);
    }
    previous = row;
  }
}
