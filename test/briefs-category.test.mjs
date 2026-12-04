// #30: briefs --category with a category that matches nothing says so (warning and
// categories_seen) instead of looking like an empty day. Exit stays 0: the API keeps no
// category list. Node CLI and io.sh against the REST stub; the CLI also against the stub's
// older non-paging /briefs, where it filters locally. No network.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startStub, GOOD_TOKEN } from './stub-rest.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const BIN = path.join(ROOT, 'bin', 'indianopinion.mjs');
const IOSH = path.join(ROOT, 'io.sh');
const HAVE_CURL = spawnSync('bash', ['-c', 'command -v curl']).status === 0;
const HAVE_JQ = spawnSync('bash', ['-c', 'command -v jq']).status === 0;
let stub; let native; let home;

function run(args, { env = {}, bin = 'node' } = {}) {
  const [cmd, argv] = bin === 'node' ? [process.execPath, [BIN, ...args]] : ['bash', [IOSH, ...args]];
  return new Promise((resolve) => {
    const child = spawn(cmd, argv, { env: { PATH: process.env.PATH, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), IO_API: stub.api, IO_TOKEN: GOOD_TOKEN, ...env } });
    let out = ''; let errs = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { errs += d; });
    child.stdin.end();
    child.on('close', (code) => resolve({ code, out, err: errs }));
  });
}

before(async () => { stub = await startStub(); native = await startStub({ briefsNative: true }); home = fs.mkdtempSync(path.join(os.tmpdir(), 'io-category-')); });
after(async () => { await stub.close(); await native.close(); });

const bins = () => ['node', ...(HAVE_CURL && HAVE_JQ ? ['bash'] : [])];

test('#30: an unknown --category gives an empty answer with a warning and the categories seen, exit 0', async () => {
  for (const s of [() => native, () => stub]) {
    // The older non-paging /briefs ignores category; only the CLI filters locally there.
    for (const bin of s() === stub ? ['node'] : bins()) {
      const env = { IO_API: s().api };
      const r = await run(['briefs', '--category', 'nonexistentcat', '--limit', '2'], { bin, env });
      assert.equal(r.code, 0, `${bin}: ${r.err}`);
      const j = JSON.parse(r.out);
      assert.equal(j.count, 0);
      assert.deepEqual(j.items, []);
      assert.deepEqual(j.categories_seen, ['Business', 'India', 'Politics'], `${bin} ${s().api}`);
      assert.match(j.warning, /"nonexistentcat"/);
      assert.match(j.warning, /Business, India, Politics/);
    }
  }
});

test('#30: a known category, in any case, filters with no warning', async () => {
  for (const s of [() => native, () => stub]) {
    // The older non-paging /briefs ignores category; only the CLI filters locally there.
    for (const bin of s() === stub ? ['node'] : bins()) {
      const r = await run(['briefs', '--category', 'politics', '--limit', '5'], { bin, env: { IO_API: s().api } });
      assert.equal(r.code, 0, `${bin}: ${r.err}`);
      const j = JSON.parse(r.out);
      assert.equal(j.count, 2, `${bin} ${s().api}`);
      assert.ok(j.items.every((b) => b.category === 'Politics'));
      assert.equal(j.warning, undefined);
      assert.equal(j.categories_seen, undefined);
    }
  }
});

test('#30: a real category that is empty for the other filters gets no warning', async () => {
  for (const bin of bins()) {
    const r = await run(['briefs', '--category', 'Business', '--q', 'metro'], { bin, env: { IO_API: native.api } });
    assert.equal(r.code, 0, `${bin}: ${r.err}`);
    const j = JSON.parse(r.out);
    assert.equal(j.count, 0);
    assert.equal(j.warning, undefined, `${bin}`);
  }
});

test('#30: the text view prints the warning', async () => {
  const r = await run(['briefs', '--category', 'nonexistentcat', '--text'], { env: { IO_API: native.api } });
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /No briefs matched\.\nNo brief among the newest 5 has the category "nonexistentcat"/);
});
