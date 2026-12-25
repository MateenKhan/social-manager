// Run with: node --test tools/guard.test.mjs
// Each case makes a small git folder of its own in the system's temporary
// place, puts a copy of the guard in it and runs that copy.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const made = [];
// Put together here, so this file itself holds nothing the guard stops.
const KEY_LINE = ['-----BEGIN', 'PRIVATE KEY-----'].join(' ');
const LISTED = 'quietharbour';

function folder(files = {}, { list = null, email = 'someone@users.noreply.github.com' } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'guard-'));
  made.push(root);
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });
  git('init', '--quiet');
  if (email) git('config', 'user.email', email);
  mkdirSync(join(root, 'tools'));
  copyFileSync(join(here, 'guard.mjs'), join(root, 'tools', 'guard.mjs'));
  for (const [path, text] of Object.entries({ 'readme.txt': 'Plain words.\n', ...files })) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  git('add', '.');
  if (list !== null) writeFileSync(join(root, '.git', 'guard-private.txt'), list);
  return root;
}

function guard(root, ...flags) {
  const run = spawnSync(process.execPath, ['tools/guard.mjs', ...flags], { cwd: root, encoding: 'utf8' });
  return { code: run.status, said: `${run.stdout}${run.stderr}` };
}

after(() => {
  for (const root of made) rmSync(root, { recursive: true, force: true });
});

test('without the flag, a missing private list stops everything', () => {
  const { code, said } = guard(folder());
  assert.equal(code, 1);
  assert.match(said, /private word list is missing/);
});

test('with the private list, a clean folder passes and a listed word stops it without being printed', () => {
  assert.equal(guard(folder({}, { list: `${LISTED}\n` })).code, 0);
  const { code, said } = guard(folder({ 'notes.txt': `Made for ${LISTED} last year.\n` }, { list: `${LISTED}\n` }));
  assert.equal(code, 1);
  assert.match(said, /notes\.txt:1 private name/);
  assert.ok(!said.toLowerCase().includes(LISTED));
});

test('--public checks the general patterns with no private list, and says the list was not used', () => {
  const clean = guard(folder(), '--public');
  assert.equal(clean.code, 0);
  assert.match(clean.said, /private word list was not used/i);
  const bad = guard(folder({ 'deploy/key.txt': `${KEY_LINE}\n` }), '--public');
  assert.equal(bad.code, 1);
  assert.match(bad.said, /deploy\/key\.txt:1 private key/);
  assert.match(bad.said, /private word list was not used/i);
  assert.equal(guard(folder({ '.env': 'A=1\n' }), '--public').code, 1);
});

test('--public never reads the private list, even where one is present', () => {
  const { code, said } = guard(folder({ 'notes.txt': `Made for ${LISTED} last year.\n` }, { list: `${LISTED}\n` }), '--public');
  assert.equal(code, 0);
  assert.match(said, /private word list was not used/i);
});

test('--public runs where git knows no commit email, as on a build server', () => {
  const root = folder({}, { email: null });
  const run = spawnSync(process.execPath, ['tools/guard.mjs', '--public'], { cwd: root, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_GLOBAL: join(root, 'none'), GIT_CONFIG_NOSYSTEM: '1' } });
  assert.equal(run.status, 0, `${run.stdout}${run.stderr}`);
});

test('a hook that uses --public is refused, with and without the flag', () => {
  const hook = { '.githooks/pre-commit': '#!/bin/sh\nexec node tools/guard.mjs --public\n' };
  for (const flags of [[], ['--public']]) {
    const { code, said } = guard(folder(hook, { list: `${LISTED}\n` }), ...flags);
    assert.equal(code, 1);
    assert.match(said, /\.githooks\/pre-commit.*--public/);
  }
  assert.equal(guard(folder({ '.githooks/pre-commit': '#!/bin/sh\nexec node tools/guard.mjs\n' }, { list: `${LISTED}\n` })).code, 0);
});

test('the hooks of this repository run the full guard', () => {
  const hooks = readdirSync(join(here, '..', '.githooks'));
  assert.ok(hooks.length > 0);
  for (const name of hooks) {
    const text = readFileSync(join(here, '..', '.githooks', name), 'utf8');
    assert.match(text, /node tools\/guard\.mjs/);
    assert.ok(!text.includes('--public'), `${name} uses --public`);
  }
});
