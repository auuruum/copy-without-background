// Signs the Firefox build on AMO (unlisted, self-distributed) and saves
// artifacts/copy-without-background-<version>.xpi. Run through `pnpm sign:firefox`, which builds
// the zips first and loads AMO_JWT_ISSUER / AMO_JWT_SECRET from .env.
//
// `web-ext sign` gives up on the first failed status check while it waits for approval, and AMO
// accepts each version only once, so a dropped connection used to leave an uploaded version that
// a rerun couldn't sign. When the version is already on AMO (after a web-ext failure, or on a
// rerun), this script waits for the signature itself, retrying network errors, and downloads it.
import { spawnSync } from 'node:child_process';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';

const { AMO_JWT_ISSUER, AMO_JWT_SECRET } = process.env;
if (!AMO_JWT_ISSUER || !AMO_JWT_SECRET) {
  console.error('Set AMO_JWT_ISSUER and AMO_JWT_SECRET (in .env locally, as secrets in CI).');
  process.exit(1);
}

const { name, version } = JSON.parse(readFileSync('package.json', 'utf8')) as {
  name: string;
  version: string;
};
const SOURCE_DIR = '.output/firefox-mv3';
const sources = `.output/${name}-${version}-sources.zip`;
if (!existsSync(sources)) {
  console.error(`Missing ${sources}: run \`pnpm zip:firefox\` first.`);
  process.exit(1);
}
const addonId = (
  JSON.parse(readFileSync(`${SOURCE_DIR}/manifest.json`, 'utf8')) as {
    browser_specific_settings: { gecko: { id: string } };
  }
).browser_specific_settings.gecko.id;

const ARTIFACTS = 'artifacts';
const target = `${ARTIFACTS}/${name}-${version}.xpi`;
const APPROVAL_TIMEOUT_MS = 60 * 60_000;
const POLL_INTERVAL_MS = 30_000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const encode = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');

/** A fresh AMO API token: each one is valid for 60 s and can't be reused. */
function authorization(): string {
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ iss: AMO_JWT_ISSUER, jti: randomUUID(), iat: now, exp: now + 60 })}`;
  const signature = createHmac('sha256', AMO_JWT_SECRET!).update(unsigned).digest('base64url');
  return `JWT ${unsigned}.${signature}`;
}

interface AmoVersion {
  file?: { status: string; url: string; hash: string };
}

/** This version on AMO, or undefined when it was never uploaded. Throws on network or server errors. */
async function amoVersion(): Promise<AmoVersion | undefined> {
  const url = `https://addons.mozilla.org/api/v5/addons/addon/${encodeURIComponent(addonId)}/versions/v${version}/`;
  const response = await fetch(url, { headers: { Authorization: authorization() } });
  if (response.status === 404) return undefined;
  if (!response.ok) throw new Error(`AMO version lookup: HTTP ${response.status}`);
  return (await response.json()) as AmoVersion;
}

/** Waits until AMO signs the version, then downloads and checks the signed file. */
async function downloadWhenSigned(): Promise<void> {
  const deadline = Date.now() + APPROVAL_TIMEOUT_MS;
  for (;;) {
    let file: AmoVersion['file'];
    try {
      file = (await amoVersion())?.file;
    } catch (error) {
      console.warn(`Status check failed, retrying: ${(error as Error).cause ?? (error as Error).message}`);
    }
    if (file?.status === 'disabled') throw new Error(`AMO rejected ${version}.`);
    if (file?.status === 'public') {
      const response = await fetch(file.url, { headers: { Authorization: authorization() } });
      if (!response.ok) throw new Error(`Downloading the signed .xpi: HTTP ${response.status}`);
      const data = Buffer.from(await response.arrayBuffer());
      const hash = `sha256:${createHash('sha256').update(data).digest('hex')}`;
      if (hash !== file.hash) throw new Error(`Signed .xpi hash ${hash} doesn't match AMO's ${file.hash}.`);
      writeFileSync(target, data);
      return;
    }
    if (Date.now() > deadline) throw new Error(`AMO hasn't signed ${version} within an hour.`);
    console.log(`Waiting for AMO to sign ${version} (${file?.status ?? 'status unknown'})...`);
    await sleep(POLL_INTERVAL_MS);
  }
}

/** Uploads through `web-ext sign`. Returns whether it produced the signed .xpi. */
function webExtSign(): boolean {
  const metadata = `${ARTIFACTS}/amo-metadata.json`;
  writeFileSync(
    metadata,
    JSON.stringify({ version: { approval_notes: readFileSync('docs/AMO_REVIEWER_NOTES.md', 'utf8') } }),
  );
  const before = new Set(readdirSync(ARTIFACTS));
  // The credentials go through the environment (WEB_EXT_*), not the command line.
  const result = spawnSync(
    'node_modules/.bin/web-ext',
    [
      'sign',
      `--source-dir=${SOURCE_DIR}`,
      '--channel=unlisted',
      `--upload-source-code=${sources}`,
      `--amo-metadata=${metadata}`,
      `--artifacts-dir=${ARTIFACTS}`,
      `--approval-timeout=${APPROVAL_TIMEOUT_MS}`,
    ],
    {
      stdio: 'inherit',
      env: { ...process.env, WEB_EXT_API_KEY: AMO_JWT_ISSUER, WEB_EXT_API_SECRET: AMO_JWT_SECRET },
    },
  );
  const signed = readdirSync(ARTIFACTS).find((f) => f.endsWith('.xpi') && !before.has(f));
  if (result.status !== 0 || !signed) return false;
  renameSync(`${ARTIFACTS}/${signed}`, target);
  return true;
}

mkdirSync(ARTIFACTS, { recursive: true });
try {
  if (await amoVersion()) {
    console.log(`${version} is already on AMO: skipping the upload.`);
    await downloadWhenSigned();
  } else if (!webExtSign()) {
    if (!(await amoVersion())) {
      console.error(`web-ext sign failed before ${version} reached AMO.`);
      process.exit(1);
    }
    console.log(`web-ext sign failed after uploading ${version}: waiting for the signature here.`);
    await downloadWhenSigned();
  }
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}
console.log(`Signed: ${target}`);
