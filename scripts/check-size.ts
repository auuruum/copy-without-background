// Fails if a built extension is over AMO's 200 MB per-file limit. Measures the unpacked build,
// which is an upper bound for the zip (the model barely compresses).
//   node scripts/check-size.ts .output/firefox-mv3 [.output/chrome-mv3 …]
import { readdirSync, statSync } from 'node:fs';
import path from 'node:path';

const LIMIT = 200 * 1024 * 1024;

function size(dir: string): number {
  return readdirSync(dir, { withFileTypes: true }).reduce((sum, entry) => {
    const p = path.join(dir, entry.name);
    return sum + (entry.isDirectory() ? size(p) : statSync(p).size);
  }, 0);
}

let ok = true;
for (const dir of process.argv.slice(2)) {
  const bytes = size(dir);
  const mb = (bytes / 1024 / 1024).toFixed(1);
  console.log(`${dir}: ${mb} MB (limit 200 MB)`);
  if (bytes > LIMIT) ok = false;
}
if (!ok) process.exit(1);
