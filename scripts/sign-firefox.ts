// Signs the Firefox build on AMO (unlisted, self-distributed) and saves
// artifacts/copy-without-background-<version>.xpi. Run through `pnpm sign:firefox`, which builds
// the zips first and loads AMO_JWT_ISSUER / AMO_JWT_SECRET from .env.
//
// `web-ext sign` gives up on the first failed status check while it waits for approval, and AMO
// accepts each version only once, so a dropped connection used to leave an uploaded version that
// a rerun couldn't sign. When the version is already on AMO (after a web-ext failure, or on a
// rerun), this script waits for the signature itself, retrying network and server errors, downloads
// it, and checks that it holds this build.
import { spawnSync } from 'node:child_process';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { isDeepStrictEqual } from 'node:util';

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

/** A failure worth retrying: no response at all, or a server error. */
class TransientError extends Error {}

/**
 * GETs an authenticated AMO URL and reads the whole body. Throws `TransientError` when the
 * connection fails (while sending or while reading the body) and on 5xx responses.
 */
async function amoGet(url: string): Promise<{ status: number; body: Buffer }> {
  let status: number;
  let body: Buffer;
  try {
    const response = await fetch(url, { headers: { Authorization: authorization() } });
    status = response.status;
    body = Buffer.from(await response.arrayBuffer());
  } catch (error) {
    throw new TransientError(String((error as Error).cause ?? error));
  }
  if (status >= 500) throw new TransientError(`HTTP ${status}`);
  return { status, body };
}

/**
 * This version on AMO, or undefined when it was never uploaded. Throws `TransientError` on network
 * and 5xx errors, and a plain `Error` on other HTTP errors (bad credentials, for example).
 */
async function amoVersion(): Promise<AmoVersion | undefined> {
  const { status, body } = await amoGet(
    `https://addons.mozilla.org/api/v5/addons/addon/${encodeURIComponent(addonId)}/versions/v${version}/`,
  );
  if (status === 404) return undefined;
  if (status < 200 || status >= 300) throw new Error(`AMO version lookup: HTTP ${status}`);
  return JSON.parse(body.toString()) as AmoVersion;
}

/** `amoVersion`, retrying transient errors a few times. */
async function amoVersionRetrying(): Promise<AmoVersion | undefined> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await amoVersion();
    } catch (error) {
      if (!(error instanceof TransientError) || attempt === 5) throw error;
      console.warn(`AMO lookup failed, retrying: ${error.message}`);
      await sleep(attempt * 5000);
    }
  }
}

/** The files under `root`, relative to it and sorted, without the signature in META-INF. */
function listFiles(root: string): string[] {
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => `${e.parentPath}/${e.name}`.slice(root.length + 1))
    .filter((f) => !f.startsWith('META-INF/'))
    .toSorted();
}

/**
 * Throws unless the signed .xpi holds exactly the files of this build: on a rerun, the version on
 * AMO could have been uploaded from other code. AMO rewrites manifest.json, so that one is compared
 * as JSON; META-INF holds the signature.
 */
function checkMatchesBuild(xpi: Buffer): void {
  const tmp = mkdtempSync(`${tmpdir()}/signed-xpi-`);
  const dir = `${tmp}/files`;
  try {
    writeFileSync(`${tmp}/signed.xpi`, xpi);
    const unzip = spawnSync('unzip', ['-q', `${tmp}/signed.xpi`, '-d', dir], { stdio: 'inherit' });
    if (unzip.status !== 0) throw new Error(`Couldn't unzip the signed .xpi.`);
    const signedFiles = listFiles(dir);
    const builtFiles = listFiles(SOURCE_DIR);
    const differs =
      !isDeepStrictEqual(signedFiles, builtFiles) ||
      signedFiles.some((f) => {
        const [a, b] = [readFileSync(`${dir}/${f}`), readFileSync(`${SOURCE_DIR}/${f}`)];
        return f === 'manifest.json'
          ? !isDeepStrictEqual(JSON.parse(a.toString()), JSON.parse(b.toString()))
          : !a.equals(b);
      });
    if (differs) {
      throw new Error(
        `The ${version} signed on AMO doesn't match this build: it was uploaded from other code. Bump the version.`,
      );
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

/** Downloads a signed file and checks it against AMO's hash and this build. */
async function downloadSigned(file: NonNullable<AmoVersion['file']>): Promise<Buffer> {
  const { status, body } = await amoGet(file.url);
  if (status < 200 || status >= 300) throw new Error(`Downloading the signed .xpi: HTTP ${status}`);
  const hash = `sha256:${createHash('sha256').update(body).digest('hex')}`;
  if (hash !== file.hash) throw new Error(`Signed .xpi hash ${hash} doesn't match AMO's ${file.hash}.`);
  checkMatchesBuild(body);
  return body;
}

/**
 * Waits until AMO signs the version, then downloads it to `target` once it passes the checks.
 * Network and 5xx errors are retried until the deadline; anything else fails at once.
 */
async function downloadWhenSigned(): Promise<void> {
  const deadline = Date.now() + APPROVAL_TIMEOUT_MS;
  for (;;) {
    try {
      const file = (await amoVersion())?.file;
      if (file?.status === 'disabled') throw new Error(`AMO rejected ${version}.`);
      if (file?.status === 'public') {
        writeFileSync(target, await downloadSigned(file));
        return;
      }
      console.log(`Waiting for AMO to sign ${version} (${file?.status ?? 'no file yet'})...`);
    } catch (error) {
      if (!(error instanceof TransientError)) throw error;
      console.warn(`AMO request failed, retrying: ${error.message}`);
    }
    if (Date.now() > deadline) throw new Error(`AMO hasn't signed ${version} within an hour.`);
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
  if (await amoVersionRetrying()) {
    console.log(`${version} is already on AMO: skipping the upload.`);
    await downloadWhenSigned();
  } else if (!webExtSign()) {
    if (!(await amoVersionRetrying())) {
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
