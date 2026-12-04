// #28: a usage error from a validator stops the command with exit 2 before any request, in
// io.sh as in the CLI. io.sh used to call its validators inside $(...), where exit ends only
// the subshell, so it printed the error, ran the query anyway and exited 0.
// Node CLI and io.sh against the REST stub; no network. test/io-sh.bats covers the same
// cases for io.sh alone with a fake curl.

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
let stub; let home;

function run(args, { env = {}, bin = 'node' } = {}) {
  const [cmd, argv] = bin === 'node' ? [process.execPath, [BIN, ...args]] : ['bash', [IOSH, ...args]];
  return new Promise((resolve) => {
    const child = spawn(cmd, argv, { env: { PATH: process.env.PATH, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), IO_API: stub.api, IO_TOKEN: GOOD_TOKEN, ...env } });
    let out = ''; let errs = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { errs += d; });
    child.stdin.end();
    child.on('close', (code) => {
      let errJson = null;
      try { errJson = JSON.parse(errs.trim().split('\n').pop()); } catch { /* text */ }
      resolve({ code, out, err: errs, errJson });
    });
  });
}

before(async () => { stub = await startStub(); home = fs.mkdtempSync(path.join(os.tmpdir(), 'io-usage-')); });
after(async () => { await stub.close(); });

const bins = () => ['node', ...(HAVE_CURL && HAVE_JQ ? ['bash'] : [])];

test('#28: an invalid --limit is exit 2 with no request, for every command that takes it', async () => {
  const cases = [
    ['briefs', '--limit', '999'], ['briefs', '--limit', 'abc'], ['briefs', '--limit', '0'],
    ['digest', '--limit', '0'], ['topics', 'list', '--limit', '101'], ['breaking', 'recent', '--limit', 'x'],
  ];
  for (const bin of bins()) {
    for (const args of cases) {
      const before = stub.requests.length;
      const r = await run(args, { bin });
      assert.equal(r.code, 2, `${bin} ${args.join(' ')}: exit ${r.code}, stdout ${r.out}`);
      assert.equal(r.out, '', `${bin} ${args.join(' ')} printed a result`);
      assert.equal(r.errJson && r.errJson.error, 'usage', `${bin} ${args.join(' ')}: ${r.err}`);
      assert.match(r.errJson.message, /--limit must be a whole number from 1 to 100/);
      assert.equal(stub.requests.length, before, `${bin} ${args.join(' ')} sent a request`);
    }
  }
});

test('#28: prefs set --digest or --nudges with a bad value is exit 2 with no PATCH', async () => {
  for (const bin of bins()) {
    for (const flag of ['--digest', '--nudges']) {
      const before = stub.requests.length;
      const r = await run(['prefs', 'set', flag, 'maybe'], { bin });
      assert.equal(r.code, 2, `${bin} ${flag} maybe: exit ${r.code}`);
      assert.match(r.errJson.message, /takes on or off/);
      assert.equal(stub.requests.length, before, `${bin} ${flag} maybe sent a request`);
    }
  }
});

test('#28: valid values still work', async () => {
  for (const bin of bins()) {
    let r = await run(['briefs', '--limit', '2'], { bin });
    assert.equal(r.code, 0, `${bin} briefs --limit 2: ${r.err}`);
    assert.equal(JSON.parse(r.out).count, 2);
    r = await run(['breaking', 'recent', '--limit', '1'], { bin });
    assert.equal(r.code, 0, `${bin} breaking recent --limit 1: ${r.err}`);
    assert.equal(JSON.parse(r.out).events.length, 1);
    r = await run(['prefs', 'set', '--digest', 'off', '--nudges', 'on'], { bin });
    assert.equal(r.code, 0, `${bin} prefs set: ${r.err}`);
    const sent = JSON.parse(stub.requests[stub.requests.length - 1].body);
    assert.deepEqual(sent, { digest: { on: false }, nudges: true });
  }
});
