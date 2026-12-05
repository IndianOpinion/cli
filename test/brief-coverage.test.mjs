// #27: brief --include coverage returns the per-outlet framing as "coverage", the name the
// README, the validation and the MCP get_brief tool use, instead of the REST name "stances".
// Node CLI and io.sh against the REST stub; no network.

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
    child.on('close', (code) => resolve({ code, out, err: errs }));
  });
}

before(async () => { stub = await startStub(); home = fs.mkdtempSync(path.join(os.tmpdir(), 'io-coverage-')); });
after(async () => { await stub.close(); });

const bins = () => ['node', ...(HAVE_CURL && HAVE_JQ ? ['bash'] : [])];

const want = (b) => b.stances.map((s) => ({ outlet: s.outlet, framing: s.stance, note: s.note || null }));

test('#27: --include coverage returns coverage (outlet, framing, note) and nothing under stances', async () => {
  const full = JSON.parse((await run(['brief', '99812'])).out);
  assert.ok(Array.isArray(full.stances) && full.stances.length === 3, 'the stub brief has three stances');
  for (const bin of bins()) {
    let r = await run(['brief', '99812', '--include', 'coverage'], { bin });
    assert.equal(r.code, 0, `${bin}: ${r.err}`);
    let b = JSON.parse(r.out);
    assert.deepEqual(b.coverage, want(full), `${bin} coverage`);
    for (const k of ['stances', 'brief', 'analysis', 'sources']) assert.equal(b[k], undefined, `${bin} --include coverage still has ${k}`);
    assert.equal(b.id, 99812);

    r = await run(['brief', '99812', '--include', 'brief,coverage,sources'], { bin });
    b = JSON.parse(r.out);
    assert.ok(b.brief && b.sources && b.coverage, `${bin} brief,coverage,sources`);
    assert.equal(b.stances, undefined);
    assert.equal(b.analysis, undefined);

    r = await run(['brief', '99812', '--include', 'brief'], { bin });
    b = JSON.parse(r.out);
    assert.equal(b.coverage, undefined, `${bin} --include brief has no coverage`);
    assert.equal(b.stances, undefined, `${bin} --include brief has no stances`);

    // Without --include, the REST payload is unchanged.
    r = await run(['brief', '99812'], { bin });
    assert.deepEqual(JSON.parse(r.out), full, `${bin} without --include`);
  }
});

test('#27: the text view lists the coverage with or without --include', async () => {
  for (const args of [['brief', '99812', '--text'], ['brief', '99812', '--text', '--include', 'coverage']]) {
    const r = await run(args);
    assert.equal(r.code, 0, r.err);
    assert.match(r.out, /- thehindu\.com: neutral-report \(Straight account\)/, args.join(' '));
  }
});
