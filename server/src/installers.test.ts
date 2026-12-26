// How the installers pick the newest release: their own shell functions, with GitHub's reply made up.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '../..');

/** Runs `call` in bash with the named functions taken from an installer. */
function run(script: string, functions: string[], call: string, env: Record<string, string> = {}): string {
  const source = fs.readFileSync(path.join(ROOT, script), 'utf8');
  const taken = functions.map((name) => {
    const found = new RegExp(`^${name}\\(\\) \\{\\n[\\s\\S]*?^\\}`, 'm').exec(source);
    if (!found) throw new Error(`${script} has no ${name}`);
    return found[0];
  });
  const text = ['set -euo pipefail', 'curl() { printf "%s" "$REPLY_JSON"; }', 'fail() { echo "$1" >&2; exit 1; }', ...taken, call].join('\n');
  return execFileSync('/bin/bash', ['-c', text], { env: { PATH: process.env.PATH!, REPO: 'owner/app', ...env }, encoding: 'utf8' }).trim();
}

describe.each(['install.sh', 'install-docker.sh'])('%s', (script) => {
  const newest = (tags: string[], indent?: number) =>
    run(script, ['latest_release'], 'latest_release owner/app', { REPLY_JSON: JSON.stringify(tags.map((name) => ({ name, commit: { sha: 'abc' } })), null, indent) });

  it.each([
    ['on one line', undefined],
    ['on many lines', 2],
  ])('picks the newest release when GitHub replies %s', (_how, indent) => {
    expect(newest(['v1.10.99', 'v1.10.98', 'v1.10.9', 'v1.10.1', 'v1.10.0'], indent)).toBe('v1.10.99');
    expect(newest(['v1.10.99', 'v1.10.100', 'v1.10.10', 'v1.9.9', 'caddy-2.11.8-cloudflare-0.2.4'], indent)).toBe('v1.10.100');
    expect(newest(['v1.9.9', 'v2.0.0', 'v1.11.0'], indent)).toBe('v2.0.0');
    expect(newest(['caddy-2.11.8-cloudflare-0.2.4'], indent)).toBe('main');
  });
});

it('install-docker.sh compares versions by number', () => {
  const older = (a: string, b: string) => run('install-docker.sh', ['older_version'], `if older_version ${a} ${b}; then echo older; else echo no; fi`);
  expect(older('1.10.0', '1.10.99')).toBe('older');
  expect(older('1.10.99', '1.10.100')).toBe('older');
  expect(older('1.10.99', '1.10.99')).toBe('no');
  expect(older('1.11.0', '1.10.99')).toBe('no');
});
