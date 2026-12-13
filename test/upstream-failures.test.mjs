// #41: a stalled API ends with the network error (exit 7) after IO_TIMEOUT seconds instead of
// hanging, and a 200 whose JSON is not the documented shape is bad_response (exit 7) instead
// of "ok, 0 results". Node CLI and io.sh against local stub servers; no network.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const BIN = path.join(ROOT, 'bin', 'indianopinion.mjs');
const IOSH = path.join(ROOT, 'io.sh');
const HAVE_CURL = spawnSync('bash', ['-c', 'command -v curl']).status === 0;
const HAVE_JQ = spawnSync('bash', ['-c', 'command -v jq']).status === 0;

const BODIES = {
  shape: { items: null, weird: true },
  nulls: [{ id: null, title: null, date: null, url: null, summary: null }, {}],
  strs: ['a', 'b'],
  itemnulls: { items: [{ id: null, title: null }], next_cursor: null },
  good: { items: [{ id: 7, title: 'A brief', url: 'https://x.example/a/', published: '2026-12-01T00:00:00Z', section: 'India' }], next_cursor: null },
};
let server; let base; let home; const open = new Set();

before(async () => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'io-upstream-'));
  server = http.createServer((req, res) => {
    const mode = req.url.split('/')[1];
    if (mode === 'slow') { open.add(res); return; } // accept, never answer
    if (mode === 'trickle') { res.writeHead(200, { 'Content-Type': 'application/json' }); res.write('{"items":['); open.add(res); return; }
    const p = req.url.replace(/^\/[^/]+/, '').split('?')[0];
    let body = BODIES[mode];
    if (p.startsWith('/brief/')) body = mode === 'good' ? BODIES.good.items[0] : { weird: true };
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { for (const r of open) r.destroy(); server.closeAllConnections(); await new Promise((r) => server.close(r)); });

function run(args, mode, { bin = 'node', env = {} } = {}) {
  const [cmd, argv] = bin === 'node' ? [process.execPath, [BIN, ...args]] : ['bash', [IOSH, ...args]];
  const started = Date.now();
  return new Promise((resolve) => {
    // Its own process group, so a hung curl under io.sh is killed with it.
    const child = spawn(cmd, argv, { detached: true, env: { PATH: process.env.PATH, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), IO_API: `${base}/${mode}`, ...env } });
    let out = ''; let errs = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { errs += d; });
    child.stdin.end();
    const killer = setTimeout(() => { try { process.kill(-child.pid, 'SIGKILL'); } catch { /* gone */ } }, 12000);
    child.on('close', (code) => {
      clearTimeout(killer);
      let errJson = null;
      try { errJson = JSON.parse(errs.trim().split('\n').pop()); } catch { /* text */ }
      resolve({ code, out, err: errs, errJson, ms: Date.now() - started });
    });
  });
}

const bins = () => ['node', ...(HAVE_CURL ? ['bash'] : [])];

test('#41: a stalled API is a network error after IO_TIMEOUT, not a hang', async () => {
  for (const bin of bins()) {
    for (const mode of ['slow', 'trickle']) {
      const r = await run(['briefs', '--limit', '2', '--json'], mode, { bin, env: { IO_TIMEOUT: '1' } });
      assert.equal(r.code, 7, `${bin} ${mode}: exit ${r.code}, stderr ${r.err}`);
      assert.equal(r.out, '', `${bin} ${mode} printed a result`);
      assert.ok(r.ms < 10000, `${bin} ${mode} took ${r.ms} ms`);
      if (bin === 'node' || HAVE_JQ) {
        assert.equal(r.errJson && r.errJson.error, 'network', `${bin} ${mode}: ${r.err}`);
        assert.match(r.errJson.message, /within 1 s/);
      }
    }
  }
});

test('#41: a 200 that is not a list of briefs is bad_response, exit 7', async () => {
  for (const bin of ['node', ...(HAVE_CURL && HAVE_JQ ? ['bash'] : [])]) {
    for (const mode of ['shape', 'nulls', 'strs', 'itemnulls']) {
      const r = await run(['briefs', '--limit', '2', '--json'], mode, { bin });
      assert.equal(r.code, 7, `${bin} ${mode}: exit ${r.code}, stdout ${r.out}`);
      assert.equal(r.out, '', `${bin} ${mode} printed a result`);
      assert.equal(r.errJson && r.errJson.error, 'bad_response', `${bin} ${mode}: ${r.err}`);
      assert.match(r.errJson.message, /^\/briefs answered JSON that is not a list of briefs/);
    }
  }
});

test('#41: brief <id> with a body that is not a brief is bad_response, exit 7', async () => {
  for (const bin of ['node', ...(HAVE_CURL && HAVE_JQ ? ['bash'] : [])]) {
    const r = await run(['brief', '123', '--json'], 'shape', { bin });
    assert.equal(r.code, 7, `${bin}: exit ${r.code}, stdout ${r.out}`);
    assert.equal(r.out, '');
    assert.equal(r.errJson && r.errJson.error, 'bad_response', `${bin}: ${r.err}`);
    assert.match(r.errJson.message, /^\/brief\/123 answered JSON that is not a brief/);
  }
});

test('#41: well-formed answers still work, in both clients', async () => {
  for (const bin of ['node', ...(HAVE_CURL && HAVE_JQ ? ['bash'] : [])]) {
    const list = await run(['briefs', '--limit', '2', '--json'], 'good', { bin });
    assert.equal(list.code, 0, `${bin}: ${list.err}`);
    const data = JSON.parse(list.out);
    assert.equal(data.count, 1);
    assert.equal(data.items[0].post_id, 7);
    const one = await run(['brief', '7', '--json'], 'good', { bin });
    assert.equal(one.code, 0, `${bin}: ${one.err}`);
    assert.equal(JSON.parse(one.out).title, 'A brief');
  }
});
