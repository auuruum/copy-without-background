// Signs the Firefox build on AMO (unlisted, self-distributed) and saves
// artifacts/copy-without-background-<version>.xpi. Run through `pnpm sign:firefox`, which builds
// the zips first and loads AMO_JWT_ISSUER / AMO_JWT_SECRET from .env.
import { spawnSync } from 'node:child_process';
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
const sources = `.output/${name}-${version}-sources.zip`;
if (!existsSync(sources)) {
  console.error(`Missing ${sources}: run \`pnpm zip:firefox\` first.`);
  process.exit(1);
}

const ARTIFACTS = 'artifacts';
mkdirSync(ARTIFACTS, { recursive: true });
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
    '--source-dir=.output/firefox-mv3',
    '--channel=unlisted',
    `--upload-source-code=${sources}`,
    `--amo-metadata=${metadata}`,
    `--artifacts-dir=${ARTIFACTS}`,
    '--approval-timeout=1800000',
  ],
  {
    stdio: 'inherit',
    shell: true,
    env: { ...process.env, WEB_EXT_API_KEY: AMO_JWT_ISSUER, WEB_EXT_API_SECRET: AMO_JWT_SECRET },
  },
);
if (result.status !== 0) process.exit(result.status ?? 1);

const signed = readdirSync(ARTIFACTS).find((f) => f.endsWith('.xpi') && !before.has(f));
if (!signed) {
  console.error('web-ext finished but no new .xpi appeared in artifacts/.');
  process.exit(1);
}
const target = `${ARTIFACTS}/${name}-${version}.xpi`;
renameSync(`${ARTIFACTS}/${signed}`, target);
console.log(`Signed: ${target}`);
