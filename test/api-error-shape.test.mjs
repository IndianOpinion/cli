// #29: with jq, io.sh prints an error that came from the API in the CLI's shape,
// {ok: false, error, message, status, ...}, instead of the API's own body.
// The error bodies are the REST stub's (test/stub-rest.mjs): WordPress's {code, message,
// data: {status}} for /brief/{id} and rest_no_route, the agent API's {ok: false, error,
// message, ...} elsewhere, and an HTML 404 for a path outside the API. No network.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startStub, GOOD_TOKEN, EMAIL } from './stub-rest.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const BIN = path.join(ROOT, 'bin', 'indianopinion.mjs');
const IOSH = path.join(ROOT, 'io.sh');
const HAVE_CURL = spawnSync('bash', ['-c', 'command -v curl']).status === 0;
const HAVE_JQ = spawnSync('bash', ['-c', 'command -v jq']).status === 0;
let stub; let dark; let home;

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

before(async () => {
  stub = await startStub();
  dark = await startStub({ agentLive: false });
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'io-errshape-'));
});
after(async () => { await stub.close(); await dark.close(); });

test('#29: io.sh with jq prints the CLI error shape for a WordPress-style 404', { skip: !HAVE_CURL || !HAVE_JQ }, async () => {
  const sh = await run(['brief', '99999999999'], { bin: 'bash' });
  assert.equal(sh.code, 4);
  assert.equal(sh.out, '');
  assert.deepEqual(Object.keys(sh.errJson), ['ok', 'error', 'message', 'status']);
  assert.equal(sh.errJson.ok, false);
  assert.equal(sh.errJson.message, 'No such article.');
  assert.equal(sh.errJson.status, 404);
  const node = await run(['brief', '99999999999']);
  assert.equal(node.code, 4);
  assert.deepEqual(sh.errJson, node.errJson);
});

test('#29: io.sh and the CLI print the same error object for every kind of API error', { skip: !HAVE_CURL || !HAVE_JQ }, async () => {
  const cases = [
    { name: 'agent API 400 with attempts_left', args: ['login', 'verify', '--email', EMAIL, '--code', '000000'], exit: 6 },
    { name: 'agent API 400 with field', args: ['login', 'start', '--email', 'not-an-address@x'], exit: 6 },
    { name: '429 with retry_after and scope', args: ['login', 'start', '--email', 'slow@agents.example.org'], exit: 5 },
    { name: '409 ambiguous with options', args: ['topics', 'follow', 'metro'], exit: 8 },
    { name: '401 refused token', args: ['me'], env: { IO_TOKEN: 'ioa_000000000000_revokedrevokedrevoked' }, exit: 3 },
    { name: 'agent API 404', args: ['digest', '--date', '1999-01-01'], exit: 4 },
    { name: 'rest_no_route before the agent API is deployed', args: ['me'], env: { IO_API: '' }, dark: true, exit: 4 },
    { name: 'a body that is not JSON', args: ['brief', '1'], env: { IO_API: '' }, html: true, exit: 4 },
  ];
  for (const c of cases) {
    const env = { ...(c.env || {}) };
    if (c.dark) env.IO_API = dark.api;
    if (c.html) env.IO_API = `${stub.url}/not-the-api`;
    const node = await run(c.args, { env });
    const sh = await run(c.args, { env, bin: 'bash' });
    assert.equal(node.code, c.exit, `${c.name}: CLI exit ${node.code} ${node.err}`);
    assert.equal(sh.code, c.exit, `${c.name}: io.sh exit ${sh.code} ${sh.err}`);
    assert.equal(sh.errJson && sh.errJson.ok, false, `${c.name}: io.sh stderr ${sh.err}`);
    assert.deepEqual(sh.errJson, node.errJson, `${c.name}`);
  }
});

test('#29: without jq, io.sh still passes the API body through unchanged (as documented)', { skip: !HAVE_CURL }, async () => {
  const sh = await run(['brief', '99999999999'], { bin: 'bash', env: { IO_SH_NO_JQ: '1' } });
  assert.equal(sh.code, 4);
  assert.equal(sh.errJson.ok, undefined);
  assert.equal(sh.errJson.message, 'No such article.');
  assert.deepEqual(sh.errJson.data, { status: 404 });
});
