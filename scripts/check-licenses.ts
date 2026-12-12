// Fails if a dependency's license isn't on the allowlist.
//   Production (shipped in the extension): permissive only.
//   Dev-only (build, lint, test tooling, never shipped): also MPL-2.0 and other non-copyleft licenses.
// An `A OR B` expression passes if either side does; `A AND B` needs both.
import { execSync } from 'node:child_process';

const PERMISSIVE = ['MIT', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', 'ISC', '0BSD'];
const DEV_EXTRA = [
  'MPL-2.0',
  'CC0-1.0',
  'CC-BY-4.0',
  'BlueOak-1.0.0',
  'Python-2.0',
  'Zlib',
  'Unlicense',
  'BSD',
];

type Report = Record<string, { name: string; versions: string[] }[]>;

function list(prod: boolean): Report {
  const cmd = `pnpm licenses list --json${prod ? ' --prod' : ''}`;
  return JSON.parse(execSync(cmd, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })) as Report;
}

function allowed(expression: string, allow: string[]): boolean {
  const expr = expression.replace(/[()]/g, '').trim();
  if (expr.includes(' OR ')) return expr.split(' OR ').some((part) => allowed(part, allow));
  if (expr.includes(' AND ')) return expr.split(' AND ').every((part) => allowed(part, allow));
  return allow.includes(expr);
}

function check(report: Report, allow: string[], label: string): string[] {
  return Object.entries(report)
    .filter(([license]) => !allowed(license, allow))
    .flatMap(([license, pkgs]) =>
      pkgs.map((p) => `${label}: ${p.name}@${p.versions.join(',')} (${license})`),
    );
}

const failures = [
  ...check(list(true), PERMISSIVE, 'prod'),
  ...check(list(false), [...PERMISSIVE, ...DEV_EXTRA], 'dev'),
];
if (failures.length) {
  console.error(`Disallowed licenses:\n${failures.join('\n')}`);
  process.exit(1);
}
console.log('Licenses OK');
