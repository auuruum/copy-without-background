// Submits the Firefox build to AMO as a listed version, with the sources zip, the reviewer notes
// and the store listing (store/amo-listing.json). Only the release workflow runs it, on the tag
// `v<version>`, after `pnpm zip:firefox`.
//
// AMO distributes listed versions and their updates itself, so this doesn't wait for review or
// download the signed file. AMO accepts each version number only once: a version that's already
// there (an earlier run, or web-ext dropping the connection after the upload) isn't uploaded again.
import { spawnSync } from 'node:child_process';
import { createHmac, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const { AMO_JWT_ISSUER, AMO_JWT_SECRET } = process.env;
if (!AMO_JWT_ISSUER || !AMO_JWT_SECRET) {
  console.error('Set AMO_JWT_ISSUER and AMO_JWT_SECRET (in .env locally, as secrets in CI).');
  process.exit(1);
}

const { name, version } = JSON.parse(readFileSync('package.json', 'utf8')) as {
  name: string;
  version: string;
};
// AMO takes each version once and keeps no hash of the unsigned upload, so a rerun can't tell
// whether the version already there came from this tag. One submitter per version avoids that.
if (process.env.GITHUB_ACTIONS !== 'true' || process.env.GITHUB_REF !== `refs/tags/v${version}`) {
  console.error(`Only the release workflow submits to AMO, on the tag v${version}: push the tag instead.`);
  process.exit(1);
}
const SOURCE_DIR = '.output/firefox-mv3';
const sources = `.output/${name}-${version}-sources.zip`;
if (!existsSync(sources)) {
  console.error(`Missing ${sources}: run \`pnpm zip:firefox\` first.`);
  process.exit(1);
}
const manifest = JSON.parse(readFileSync(`${SOURCE_DIR}/manifest.json`, 'utf8')) as {
  browser_specific_settings: { gecko: { id: string; update_url?: string } };
};
const addonId = manifest.browser_specific_settings.gecko.id;
if (manifest.browser_specific_settings.gecko.update_url) {
  console.error('AMO rejects listed versions with gecko.update_url: remove it from wxt.config.ts.');
  process.exit(1);
}

const ARTIFACTS = 'artifacts';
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
  channel: string;
  file?: { status: string };
  /** The sources zip's download URL, or null when none is attached. */
  source: string | null;
}

/** This version on AMO, or undefined when it was never uploaded. Retries network and 5xx errors. */
async function amoVersion(): Promise<AmoVersion | undefined> {
  const url = `https://addons.mozilla.org/api/v5/addons/addon/${encodeURIComponent(addonId)}/versions/v${version}/`;
  for (let attempt = 1; ; attempt++) {
    let status: number | undefined;
    let body = '';
    try {
      const response = await fetch(url, { headers: { Authorization: authorization() } });
      status = response.status;
      body = await response.text();
    } catch (error) {
      // No response, or the body stopped halfway: retry either way.
      if (attempt === 5) throw error;
      console.warn(`AMO lookup failed (${String((error as Error).cause ?? error)}), retrying...`);
      await sleep(attempt * 5000);
      continue;
    }
    if (status === 404) return undefined;
    if (status >= 200 && status < 300) return JSON.parse(body) as AmoVersion;
    if (status < 500 || attempt === 5) throw new Error(`AMO version lookup: HTTP ${status}`);
    console.warn(`AMO lookup failed (HTTP ${status}), retrying...`);
    await sleep(attempt * 5000);
  }
}

/**
 * Throws unless the version on AMO is one this release can stand behind: listed, not disabled,
 * and with the sources zip attached for the reviewers.
 */
function checkSubmitted(v: AmoVersion): void {
  const developerHub = `https://addons.mozilla.org/developers/addon/${addonId}/versions`;
  if (v.channel !== 'listed') {
    throw new Error(
      `${version} is on AMO as ${v.channel}, and AMO takes each version only once. Bump the version.`,
    );
  }
  if (v.file?.status === 'disabled') throw new Error(`AMO disabled ${version}: see ${developerHub}.`);
  if (!v.source) {
    throw new Error(
      `${version} is on AMO without the sources zip: attach ${sources} in ${developerHub}, then rerun.`,
    );
  }
}

/** Uploads through `web-ext sign` without waiting for review. Returns whether it succeeded. */
function webExtSign(): boolean {
  const listing = JSON.parse(readFileSync('store/amo-listing.json', 'utf8')) as {
    version?: Record<string, unknown>;
  };
  const metadata = `${ARTIFACTS}/amo-metadata.json`;
  writeFileSync(
    metadata,
    JSON.stringify({
      ...listing,
      version: { ...listing.version, approval_notes: readFileSync('docs/AMO_REVIEWER_NOTES.md', 'utf8') },
    }),
  );
  // The credentials go through the environment (WEB_EXT_*), not the command line.
  const result = spawnSync(
    'node_modules/.bin/web-ext',
    [
      'sign',
      `--source-dir=${SOURCE_DIR}`,
      '--channel=listed',
      `--upload-source-code=${sources}`,
      `--amo-metadata=${metadata}`,
      `--artifacts-dir=${ARTIFACTS}`,
      '--approval-timeout=0',
    ],
    {
      stdio: 'inherit',
      env: { ...process.env, WEB_EXT_API_KEY: AMO_JWT_ISSUER, WEB_EXT_API_SECRET: AMO_JWT_SECRET },
    },
  );
  return result.status === 0;
}

mkdirSync(ARTIFACTS, { recursive: true });
try {
  let submitted = await amoVersion();
  if (submitted) {
    console.log(`${version} is already on AMO: checking it instead of uploading.`);
  } else {
    const ok = webExtSign();
    submitted = await amoVersion();
    if (!submitted) throw new Error(`web-ext sign failed before ${version} reached AMO.`);
    if (!ok) console.warn(`web-ext sign failed after uploading ${version}: checking the upload.`);
  }
  // The origin of a version already on AMO is unknown: with the guard above, only an earlier run of
  // this tag's workflow can have uploaded it. Before the guard, local uploads were unlisted (which
  // checkSubmitted rejects), and the only listed version, 0.1.2, came from its tag workflow. If in
  // doubt, compare the version's file in the Developer Hub with this build, or bump the version.
  checkSubmitted(submitted);
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}
console.log(
  `Submitted ${version} to AMO for review: https://addons.mozilla.org/developers/addon/${addonId}/versions`,
);
