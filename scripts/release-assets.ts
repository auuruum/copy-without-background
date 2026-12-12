// Writes the GitHub Release body (artifacts/release-notes.md) and, when a signed .xpi exists,
// the Firefox update manifest (artifacts/updates.json) that `update_url` points at.
//   node scripts/release-assets.ts
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const REPO = 'https://github.com/auuruum/copy-without-background';
const ID = 'copy-without-background@auuruum.github.io';
const MIN_FIREFOX = '140.0';

const { name, version } = JSON.parse(readFileSync('package.json', 'utf8')) as {
  name: string;
  version: string;
};
const tag = `v${version}`;
const download = `${REPO}/releases/download/${tag}`;
const xpi = `${name}-${version}.xpi`;
const chromeZip = `${name}-${version}-chrome.zip`;
const hasXpi = existsSync(`artifacts/${xpi}`);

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

const firefox = hasXpi
  ? `1. Open this page in Firefox ${MIN_FIREFOX.split('.')[0]} or newer and click **[${xpi}](${download}/${xpi})**.
2. Firefox asks whether to add **Copy Without Background**: click **Add**.

Firefox installs updates on its own.`
  : `The signed \`.xpi\` for this version isn't available yet. To try it now, install it temporarily (it's removed when Firefox restarts):

1. Download **${name}-${version}-firefox.zip** below.
2. Open \`about:debugging#/runtime/this-firefox\` → **Load Temporary Add-on…** → pick the zip.`;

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
${hasXpi ? `| \`${xpi}\` | Firefox, signed by Mozilla: click to install |\n` : ''}| \`${chromeZip}\` | Chrome and other Chromium browsers: unzip and Load unpacked |
| \`${name}-${version}-firefox.zip\` | Firefox, unsigned (temporary install / reviewers) |
| \`${name}-${version}-sources.zip\` | Source code used to build this release |
${hasXpi ? '| `updates.json` | Firefox update manifest (used automatically) |\n' : ''}`;

mkdirSync('artifacts', { recursive: true });
writeFileSync('artifacts/release-notes.md', notes);
console.log('Wrote artifacts/release-notes.md');

if (hasXpi) {
  const hash = createHash('sha256')
    .update(readFileSync(`artifacts/${xpi}`))
    .digest('hex');
  const updates = {
    addons: {
      [ID]: {
        updates: [
          {
            version,
            update_link: `${download}/${xpi}`,
            update_hash: `sha256:${hash}`,
            applications: { gecko: { strict_min_version: MIN_FIREFOX } },
          },
        ],
      },
    },
  };
  writeFileSync('artifacts/updates.json', `${JSON.stringify(updates, null, 2)}\n`);
  console.log('Wrote artifacts/updates.json');
}
