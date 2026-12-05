// briefs with --until not later than --since: refused with exit 6 and a message that names both
// values, before any request, in the CLI and in io.sh (the CLI side of IndianOpinion/mcp#20).
// Node CLI and io.sh against the REST stub; no network.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startStub } from './stub-rest.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const BIN = path.join(ROOT, 'bin', 'indianopinion.mjs');
const IOSH = path.join(ROOT, 'io.sh');
const HAVE_CURL = spawnSync('bash', ['-c', 'command -v curl']).status === 0;
let old; let native; let home;

function run(args, { env = {}, bin = 'node', stub = old } = {}) {
  const [cmd, argv] = bin === 'node' ? [process.execPath, [BIN, ...args]] : ['bash', [IOSH, ...args]];
  return new Promise((resolve) => {
    const child = spawn(cmd, argv, { env: { PATH: process.env.PATH, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), IO_API: stub.api, ...env } });
    let out = ''; let errs = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { errs += d; });
    child.stdin.end();
    child.on('close', (code) => {
      let json = null; let errJson = null;
      try { json = JSON.parse(out); } catch { /* text */ }
      try { errJson = JSON.parse(errs.trim().split('\n').pop()); } catch { /* text */ }
      resolve({ code, out, err: errs, json, errJson });
    });
  });
}

before(async () => {
  old = await startStub();
  native = await startStub({ briefsNative: true });
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'io-window-'));
});
after(async () => { await old.close(); await native.close(); });

const bins = () => ['node', ...(HAVE_CURL ? ['bash'] : [])];
const briefsCalls = (s) => s.requests.filter((q) => q.path.endsWith('/briefs')).length;
const message = (since, until) => `--until must be later than --since; you sent --since "${since}" and --until "${until}". Swap them or widen the window.`;

// [since, until]: an earlier until, an equal pair, an offset that makes until earlier, an offset
// without a colon, dates without a time, and a fraction of a second.
const IMPOSSIBLE = [
  ['2026-11-10T00:00:00Z', '2026-11-09T00:00:00Z'],
  ['2026-11-10T00:00:00Z', '2026-11-10T00:00:00Z'],
  ['2026-11-10T05:30:00+05:30', '2026-11-09T23:00:00Z'],
  ['2026-11-10T00:00:00Z', '2026-11-10T05:00:00+0530'],
  ['2026-11-10', '2026-11-09'],
  ['2026-11-10', '2026-11-10'],
  ['2026-11-10T00:00:00.500Z', '2026-11-10T00:00:00.25Z'],
];

test('an until not later than since is refused before any request, with the same error in both', async () => {
  for (const bin of bins()) {
    for (const stub of [old, native]) {
      for (const [since, until] of IMPOSSIBLE) {
        const before2 = briefsCalls(stub);
        const r = await run(['briefs', '--since', since, '--until', until], { bin, stub });
        assert.equal(r.code, 6, `${bin} ${since} .. ${until}: ${r.out}${r.err}`);
        assert.equal(r.out, '', 'nothing on stdout');
        assert.equal(r.errJson.ok, false);
        assert.equal(r.errJson.error, 'invalid_field');
        assert.equal(r.errJson.message, message(since, until));
        assert.equal(briefsCalls(stub), before2, 'no request for an impossible window');
      }
    }
  }
});

test('io.sh refuses it without jq too', { skip: !HAVE_CURL }, async () => {
  const r = await run(['briefs', '--since', '2026-11-10', '--until', '2026-11-09'], { bin: 'bash', env: { IO_SH_NO_JQ: '1' } });
  assert.equal(r.code, 6);
  assert.equal(r.errJson.message, message('2026-11-10', '2026-11-09'));
});

test('a real window still goes to the API, and a malformed time keeps its own message', async () => {
  // [since, until] pairs that are in order, including where the text order and the instant order differ.
  const OK = [
    ['2026-10-01T00:00:00Z', '2026-10-03T00:00:00Z'],
    ['2026-11-10T05:30:00+05:30', '2026-11-10T00:00:01Z'],
    ['2026-11-10T00:00:00.25Z', '2026-11-10T00:00:00.500Z'],
    ['2026-11-09', '2026-11-10'],
  ];
  for (const bin of bins()) {
    for (const [since, until] of OK) {
      const before2 = briefsCalls(native);
      const r = await run(['briefs', '--since', since, '--until', until], { bin, stub: native });
      assert.equal(r.code, 0, `${bin} ${since} .. ${until}: ${r.err}`);
      assert.equal(briefsCalls(native), before2 + 1);
    }
    let r = await run(['briefs', '--since', 'yesterday', '--until', '2026-10-03T00:00:00Z'], { bin, stub: native });
    assert.equal(r.code, 6);
    assert.match(r.errJson.message, /^--since must be an ISO 8601 time/);
    r = await run(['briefs', '--until', '2026-10-03T00:00:00Z'], { bin, stub: native });
    assert.equal(r.code, 0, 'until alone is fine');
    r = await run(['briefs', '--since', '2026-10-03T00:00:00Z'], { bin, stub: native });
    assert.equal(r.code, 0, 'since alone is fine');
  }
});
