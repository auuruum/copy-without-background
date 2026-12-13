// Writes the GitHub Release body (artifacts/release-notes.md).
//   node scripts/release-assets.ts
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const REPO = 'https://github.com/auuruum/copy-without-background';
const AMO = 'https://addons.mozilla.org/firefox/addon/copy-without-background/';
const MIN_FIREFOX = '140';

const { name, version } = JSON.parse(readFileSync('package.json', 'utf8')) as {
  name: string;
  version: string;
};
const tag = `v${version}`;
const download = `${REPO}/releases/download/${tag}`;
const chromeZip = `${name}-${version}-chrome.zip`;

/** The `## [version]` section of CHANGELOG.md, without its heading. */
function changelogSection(): string {
  const lines = readFileSync('CHANGELOG.md', 'utf8').split('\n');
  const start = lines.findIndex((l) => l.startsWith(`## [${version}]`));
  if (start < 0) throw new Error(`CHANGELOG.md has no "## [${version}]" section`);
  const end = lines.findIndex((l, i) => i > start && l.startsWith('## '));
  return lines
    .slice(start + 1, end < 0 ? undefined : end)
    .filter((l) => !/^\[.*\]: /.test(l))
    .join('\n')
    .trim();
}

const firefox = `Install it from **[Firefox Add-ons](${AMO})** (Firefox ${MIN_FIREFOX} or newer). Firefox installs updates on its own. A new version shows up there once Mozilla has reviewed it.`;

const notes = `Right-click any image on a web page to **copy** or **download** it with the background removed. Everything runs on your device: no uploads, no account, no tracking.

<img src="https://raw.githubusercontent.com/auuruum/copy-without-background/${tag}/docs/screenshots/toast-light.png" alt="The in-page progress toast" width="420">

## Install

### Firefox

${firefox}

### Chrome, Helium, Brave, Edge and other Chromium browsers

Chromium browsers only install extensions from their store, so this one is loaded as an unpacked folder:

1. Download **[${chromeZip}](${download}/${chromeZip})** and unzip it into a folder you'll keep. The browser loads the extension from there, so don't delete it.
2. Open \`chrome://extensions\` (Edge: \`edge://extensions\`, Brave: \`brave://extensions\`).
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and select the unzipped folder (the one that contains \`manifest.json\`).

To update later, unzip the new version into the same folder and click ↻ (reload) on the extension's card.

### Use it

Right-click an image → **Remove background** → **Copy without background** or **Download without background**.

### Faster with your GPU

The extension uses your graphics card through WebGPU when the browser allows it (about 0.3 s per image), and falls back to the CPU otherwise (2–8 s per image). WebGPU is on by default in Chrome on Windows, macOS and ChromeOS, and in Firefox on Windows. On Linux you usually have to turn it on. The extension's toolbar popup shows which one is in use and how to enable WebGPU.

## What's new

${changelogSection()}

## Files

| File | What it is |
| --- | --- |
| \`${chromeZip}\` | Chrome and other Chromium browsers: unzip and Load unpacked |
| \`${name}-${version}-firefox.zip\` | Firefox, unsigned (temporary install / reviewers) |
| \`${name}-${version}-sources.zip\` | Source code used to build this release |
`;

mkdirSync('artifacts', { recursive: true });
writeFileSync('artifacts/release-notes.md', notes);
console.log('Wrote artifacts/release-notes.md');
