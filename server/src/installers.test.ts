// How the installers pick the newest release: their own shell functions, with GitHub's reply made up.
// And update-docker.sh from start to finish, with stand-ins for docker and curl.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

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

describe('update-docker.sh', () => {
  let home: string;
  let dir: string;
  const write = (file: string, text: string, mode = 0o644) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text, { mode });
  };
  const versionFile = (version: string) => `export const APP_VERSION = '${version}';\n`;
  const installed = () => fs.readFileSync(path.join(dir, 'shared/src/index.ts'), 'utf8');
  /** What docker was asked to do, one call a line. */
  const calls = () => (fs.existsSync(path.join(home, 'docker.log')) ? fs.readFileSync(path.join(home, 'docker.log'), 'utf8') : '');

  beforeEach(() => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'crafty-update-'));
    dir = path.join(home, 'crafty-accounting');
    write(path.join(dir, '.env'), '# Written by install-docker.sh.\nSITE_ADDRESS=localhost\nHTTPS_PORT=443\nCRAFTY_DIR=x\n');
    write(path.join(dir, 'docker-compose.yml'), 'services: {}\n');
    write(path.join(dir, 'shared/src/index.ts'), versionFile('1.10.101'));
    fs.copyFileSync(path.join(ROOT, 'update-docker.sh'), path.join(dir, 'update-docker.sh'));

    // The new version, as GitHub would send it.
    const release = path.join(home, 'release/app');
    write(path.join(release, 'shared/src/index.ts'), versionFile('1.10.200'));
    for (const name of ['install-docker.sh', 'update-docker.sh']) fs.copyFileSync(path.join(ROOT, name), path.join(release, name));
    write(path.join(release, 'docker-compose.yml'), 'services: {}\n');
    execFileSync('tar', ['-czf', path.join(home, 'release.tar.gz'), '-C', path.join(home, 'release'), 'app']);

    write(
      path.join(home, 'bin/docker'),
      `#!/bin/bash
echo "$*" >> "$HOME/docker.log"
case "$*" in "compose exec"*) [ "$FAKE_RUNNING" = yes ] || exit 1 ;; esac
case "$*" in
  "image inspect"*) [ "$FAKE_BUILT" = yes ] ;;
  "compose ps"*) [ "$FAKE_RUNNING" = yes ] && echo abc123 || true ;;
  *"node -p"*) echo "$FAKE_VERSION" ;;
  *"test -f server/dist/backupNow.js"*) [ "$FAKE_BACKUP" = missing ] && echo no || echo yes ;;
  *"node server/dist/backupNow.js"*) [ "$FAKE_BACKUP" = ok ] || { echo "The backup folder can't be written to" >&2; exit 1; }; echo auto.zip ;;
  *) true ;;
esac
`,
      0o755,
    );
    write(
      path.join(home, 'bin/curl'),
      `#!/bin/bash
out=""; url=""
while [ $# -gt 0 ]; do
  case "$1" in -o) out="$2"; shift ;; https:*) url="$1" ;; esac
  shift
done
case "$url" in
  */install-docker.sh) [ -z "$FAKE_OFFLINE" ] || exit 6; cp "$ROOT/install-docker.sh" "$out" ;;
  */tags*) printf '[{"name":"v1.10.200"},{"name":"v1.10.101"},{"name":"v1.10.0"}]' ;;
  */archive/v1.10.200.tar.gz) cat "$HOME/release.tar.gz" ;;
  *) true ;;
esac
`,
      0o755,
    );
  });
  afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

  function update(env: Record<string, string> = {}) {
    const r = spawnSync('/bin/bash', [path.join(dir, 'update-docker.sh')], {
      env: { PATH: `${path.join(home, 'bin')}:${process.env.PATH}`, HOME: home, ROOT, FAKE_BUILT: 'yes', FAKE_RUNNING: 'yes', FAKE_VERSION: '1.10.101', FAKE_BACKUP: 'ok', FAKE_OFFLINE: '', ...env },
      encoding: 'utf8',
    });
    return { code: r.status, out: r.stdout + r.stderr };
  }

  it('saves a backup, then installs the newest version', () => {
    const r = update();
    expect(r.out).toContain('Saved auto.zip in ./backups.');
    expect(r.out).toContain('Crafty Accounting is running.');
    expect(r.code).toBe(0);
    expect(installed()).toContain('1.10.200');
    const log = calls();
    expect(log.indexOf('node server/dist/backupNow.js')).toBeGreaterThan(-1);
    expect(log.indexOf('node server/dist/backupNow.js')).toBeLessThan(log.indexOf('compose build'));
  });

  it('changes nothing when the newest version is running, but does when only its source is there', () => {
    const r = update({ FAKE_VERSION: '1.10.200' });
    expect(r).toMatchObject({ code: 0, out: expect.stringContaining('You already have the newest version (1.10.200)') });
    expect(calls()).not.toMatch(/backupNow|compose build/);

    // An earlier update whose build failed: the folder is newer than what's running.
    fs.writeFileSync(path.join(dir, 'shared/src/index.ts'), versionFile('1.10.200'));
    expect(update().code).toBe(0);
    expect(calls()).toContain('compose build');
  });

  it('stops before changing anything if the backup fails, unless told to skip it', () => {
    const r = update({ FAKE_BACKUP: 'fail' });
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/can't be written to[\s\S]*couldn't save a backup, so nothing was changed.*CRAFTY_SKIP_BACKUP=1/);
    expect(installed()).toContain('1.10.101');
    expect(calls()).not.toContain('compose build');

    expect(update({ FAKE_BACKUP: 'fail', CRAFTY_SKIP_BACKUP: '1' }).code).toBe(0);
    expect(installed()).toContain('1.10.200');
  });

  it('backs up with a container of its own when the app is stopped, and carries on from a version that cannot', () => {
    expect(update({ FAKE_RUNNING: 'no' }).out).toContain('Saved auto.zip');
    expect(calls()).toMatch(/compose run --rm --no-deps -T crafty-accounting node server\/dist\/backupNow\.js/);

    fs.writeFileSync(path.join(dir, 'shared/src/index.ts'), versionFile('1.10.101'));
    const old = update({ FAKE_BACKUP: 'missing' });
    expect(old).toMatchObject({ code: 0, out: expect.stringContaining("can't save one from here") });
    expect(installed()).toContain('1.10.200');
  });

  it('never makes a new install, and changes nothing offline', () => {
    const empty = path.join(home, 'elsewhere');
    expect(update({ CRAFTY_DIR: empty })).toMatchObject({ code: 1, out: expect.stringContaining(`there's no Docker install in ${empty} to update`) });
    expect(fs.existsSync(empty)).toBe(false);
    expect(update({ FAKE_OFFLINE: '1' })).toMatchObject({ code: 1, out: expect.stringContaining('Nothing was changed') });
    expect(calls()).toBe('');
  });
});
