import { test as base, chromium, type BrowserContext, type Worker } from '@playwright/test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const extensionPath = path.resolve('.output/chrome-mv3');

export const test = base.extend<{
  profileDir: string;
  context: BrowserContext;
  serviceWorker: Worker;
  downloadDir: string;
}>({
  // oxlint-disable-next-line no-empty-pattern -- Playwright requires a destructuring pattern here
  downloadDir: async ({}, use) => {
    await use(mkdtempSync(path.join(tmpdir(), 'cwb-downloads-')));
  },
  // oxlint-disable-next-line no-empty-pattern -- Playwright requires a destructuring pattern here
  profileDir: async ({}, use) => {
    await use(mkdtempSync(path.join(tmpdir(), 'cwb-profile-')));
  },
  context: async ({ downloadDir, profileDir: profile }, use) => {
    mkdirSync(path.join(profile, 'Default'));
    writeFileSync(
      path.join(profile, 'Default', 'Preferences'),
      JSON.stringify({ download: { default_directory: downloadDir, prompt_for_download: false } }),
    );
    const context = await chromium.launchPersistentContext(profile, {
      channel: 'chromium',
      args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`],
    });
    // Playwright intercepts downloads and renames them to GUIDs, ignoring the extension's
    // `filename`. Restore Chromium's own behavior so the real names and uniquifying are tested.
    const page = context.pages()[0] ?? (await context.newPage());
    await (await context.newCDPSession(page)).send('Browser.setDownloadBehavior', { behavior: 'default' });
    await use(context);
    await context.close();
  },
  serviceWorker: async ({ context }, use) => {
    const sw = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    await use(sw);
  },
});

export const expect = test.expect;
