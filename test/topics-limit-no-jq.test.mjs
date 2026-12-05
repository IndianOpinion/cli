// io.sh topics list --limit without jq: a usage error (exit 2) before the request, never a
// silently ignored limit. Node CLI and io.sh against the REST stub; no network.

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
let stub; let home; let noJqPath;

// A PATH with every command of the current one except jq: directories without jq are kept as they
// are, and a directory that holds jq is replaced by a scratch directory of links to everything else.
function pathWithoutJq() {
  const shadow = fs.mkdtempSync(path.join(os.tmpdir(), 'io-nojq-bin-'));
  const dirs = [];
  for (const dir of (process.env.PATH || '').split(path.delimiter).filter(Boolean)) {
    if (!fs.existsSync(path.join(dir, 'jq'))) { dirs.push(dir); continue; }
    let names = [];
    try { names = fs.readdirSync(dir); } catch { continue; }
    for (const name of names) {
      if (name === 'jq' || fs.existsSync(path.join(shadow, name))) continue;
      try { fs.symlinkSync(path.join(dir, name), path.join(shadow, name)); } catch { /* skip */ }
    }
    if (!dirs.includes(shadow)) dirs.push(shadow);
  }
  return dirs.join(path.delimiter);
}

function run(args, { env = {}, bin = 'node' } = {}) {
  const [cmd, argv] = bin === 'node' ? [process.execPath, [BIN, ...args]] : ['bash', [IOSH, ...args]];
  return new Promise((resolve) => {
    const child = spawn(cmd, argv, { env: { PATH: process.env.PATH, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), IO_API: stub.api, IO_TOKEN: GOOD_TOKEN, ...env } });
    let out = ''; let errs = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { errs += d; });
    child.stdin.end();
    child.on('close', (code) => {
      let json = null; let errJson = null;
      try { json = JSON.parse(out); } catch { /* text */ }
      try { errJson = JSON.parse(errs); } catch { /* text */ }
      resolve({ code, out, err: errs, json, errJson });
    });
  });
}

const topicsRequests = () => stub.requests.filter((x) => x.path.endsWith('/agent/topics')).length;

before(async () => {
  stub = await startStub();
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'io-topics-limit-'));
  noJqPath = pathWithoutJq();
});
after(async () => { await stub.close(); });

test('the stub has more suggestions than the limit under test', async () => {
  const r = await run(['topics', 'list']);
  assert.equal(r.code, 0, r.err);
  assert.ok(r.json.suggested.length >= 2);
  assert.equal((await run(['topics', 'list', '--limit', '1'])).json.suggested.length, 1, 'the CLI applies --limit');
});

test('io.sh topics list --limit with jq hidden from PATH: exit 2, needs jq, no request', { skip: !HAVE_CURL }, async () => {
  assert.notEqual(spawnSync('bash', ['-c', 'command -v jq'], { env: { PATH: noJqPath } }).status, 0, 'jq is hidden');
  for (const limit of ['1', '100', 'abc']) {
    const before2 = topicsRequests();
    const r = await run(['topics', 'list', '--limit', limit], { bin: 'bash', env: { PATH: noJqPath } });
    assert.equal(r.code, 2, `--limit ${limit}: ${r.out}${r.err}`);
    assert.equal(r.errJson.error, 'usage');
    assert.match(r.errJson.message, /topics list --limit needs jq/);
    assert.equal(r.out, '', 'nothing on stdout');
    assert.equal(topicsRequests(), before2, 'no request is made');
  }
});

test('io.sh topics list --limit with IO_SH_NO_JQ: the same usage error', { skip: !HAVE_CURL }, async () => {
  const r = await run(['topics', 'list', '--limit', '1'], { bin: 'bash', env: { IO_SH_NO_JQ: '1' } });
  assert.equal(r.code, 2);
  assert.match(r.errJson.message, /needs jq/);
  const bare = await run(['topics', '--limit', '1'], { bin: 'bash', env: { IO_SH_NO_JQ: '1' } });
  assert.equal(bare.code, 2, 'topics with no subcommand is topics list');
});

test('io.sh topics list without --limit and without jq still prints the API JSON', { skip: !HAVE_CURL }, async () => {
  const r = await run(['topics', 'list'], { bin: 'bash', env: { PATH: noJqPath } });
  assert.equal(r.code, 0, r.err);
  assert.ok(Array.isArray(r.json.suggested));
  assert.ok(Array.isArray(r.json.following));
});

test('io.sh topics list --limit with jq keeps the CLI behaviour', { skip: !(HAVE_CURL && HAVE_JQ) }, async () => {
  const sh = await run(['topics', 'list', '--limit', '1'], { bin: 'bash' });
  const cli = await run(['topics', 'list', '--limit', '1']);
  assert.equal(sh.code, 0, sh.err);
  assert.equal(sh.json.suggested.length, 1);
  assert.deepEqual(sh.json.suggested, cli.json.suggested);
});
