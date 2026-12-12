// Fails if a dependency's license isn't on the allowlist.
//   Production (shipped in the extension): permissive only.
//   Dev-only (build, lint, test tooling, never shipped): also MPL-2.0 and other non-copyleft licenses.
// SPDX expressions: `A OR B` passes if either side does, `A AND B` needs both, AND binds tighter
// than OR, and parentheses group.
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
  const tokens = expression.match(/\(|\)|[^\s()]+/g) ?? [];
  let i = 0;
  const or = (): boolean => {
    let ok = and();
    while (tokens[i] === 'OR') {
      i++;
      const right = and(); // always parse, to consume the tokens
      ok = ok || right;
    }
    return ok;
  };
  const and = (): boolean => {
    let ok = term();
    while (tokens[i] === 'AND') {
      i++;
      const right = term();
      ok = ok && right;
    }
    return ok;
  };
  const term = (): boolean => {
    const token = tokens[i++];
    if (token !== '(') return token !== undefined && allow.includes(token);
    const ok = or();
    i++; // ')'
    return ok;
  };
  const ok = or();
  return ok && i === tokens.length;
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
