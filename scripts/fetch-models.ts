// Downloads the model files into .cache/models (verifying SHA-256) and copies the bundled ones
// into public/models so WXT packs them. Cached files with a matching hash are reused.
//   node scripts/fetch-models.ts            bundled models only
//   node scripts/fetch-models.ts --golden   also the fp32 reference model used by the golden test
import { createHash } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import { copyFile, mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';

interface Asset {
  file: string;
  sha256: string;
  url: string;
  bundled: boolean;
}

const RELEASE = 'https://github.com/auuruum/copy-without-background/releases/download/models-v1';
const ASSETS: Asset[] = [
  {
    file: 'isnet-general-use-fp16.onnx',
    sha256: '0c08662896b4564b4b51df2ce58628abed765993cbb452fc5dae073d4e8731c1',
    url: `${RELEASE}/isnet-general-use-fp16.onnx`,
    bundled: true,
  },
];
const GOLDEN_ASSETS: Asset[] = [
  {
    file: 'isnet-general-use.onnx',
    sha256: '60920e99c45464f2ba57bee2ad08c919a52bbf852739e96947fbb4358c0d964a',
    url: 'https://github.com/danielgatis/rembg/releases/download/v0.0.0/isnet-general-use.onnx',
    bundled: false,
  },
];
const CACHE = '.cache/models';
const PUBLIC = 'public/models';

async function sha256(path: string): Promise<string | undefined> {
  if (!existsSync(path)) return undefined;
  const hash = createHash('sha256');
  await pipeline(createReadStream(path), hash);
  return hash.digest('hex');
}

async function ensureCached(asset: Asset): Promise<string> {
  const path = `${CACHE}/${asset.file}`;
  if ((await sha256(path)) === asset.sha256) return path;
  console.log(`fetch-models: downloading ${asset.url}`);
  const res = await fetch(asset.url);
  if (!res.ok) throw new Error(`fetch-models: ${asset.url} → HTTP ${res.status}`);
  const part = `${path}.part`;
  await writeFile(part, new Uint8Array(await res.arrayBuffer()));
  const got = await sha256(part);
  if (got !== asset.sha256) {
    await rm(part);
    throw new Error(`fetch-models: SHA-256 mismatch for ${asset.file}: got ${got}, expected ${asset.sha256}`);
  }
  await rename(part, path);
  return path;
}

await mkdir(CACHE, { recursive: true });
await mkdir(PUBLIC, { recursive: true });
const assets = process.argv.includes('--golden') ? [...ASSETS, ...GOLDEN_ASSETS] : ASSETS;
for (const asset of assets) {
  const cached = await ensureCached(asset);
  if (!asset.bundled) continue;
  const dest = `${PUBLIC}/${asset.file}`;
  if ((await sha256(dest)) !== asset.sha256) await copyFile(cached, dest);
}
console.log(`fetch-models: ${assets.map((a) => a.file).join(', ')} OK`);
