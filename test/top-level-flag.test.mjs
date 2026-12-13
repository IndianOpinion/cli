// #39: an unknown long flag with no command is a usage error like every other unknown input:
// the JSON error on stderr in JSON mode, a one-line message in text mode, nothing on stdout,
// exit 2. It used to print the human usage text on stdout. No network.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const BIN = path.join(ROOT, 'bin', 'indianopinion.mjs');
const run = (args) => spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8', env: { PATH: process.env.PATH, HOME: ROOT, IO_API: 'http://127.0.0.1:9' } });

test('#39: an unknown top-level long flag gives the JSON usage error on stderr, exit 2', () => {
  for (const args of [['--bogus'], ['--bogus', '1'], ['--bogus=1'], ['--json', '--bogus'], ['help', '--bogus']]) {
    const r = run(args);
    assert.equal(r.status, 2, `${args.join(' ')}: exit ${r.status}`);
    assert.equal(r.stdout, '', `${args.join(' ')} printed to stdout`);
    const err = JSON.parse(r.stderr.trim());
    assert.equal(err.ok, false);
    assert.equal(err.error, 'usage');
    assert.equal(err.flag, 'bogus');
    assert.match(err.message, /^Unknown flag --bogus\./);
  }
});

test('#39: --text gives a one-line message on stderr, exit 2', () => {
  const r = run(['--text', '--bogus']);
  assert.equal(r.status, 2);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /^indianopinion: Unknown flag --bogus\./);
});

test('#39: the paths that already worked are unchanged', () => {
  const none = run([]);
  assert.equal(none.status, 2, 'no arguments: usage text, exit 2 (#24)');
  assert.match(none.stdout, /^indianopinion \d+\.\d+\.\d+: /);
  assert.equal(run(['--help']).status, 0);
  assert.equal(run(['--bogus', '--help']).status, 0, '--help still wins');
  assert.equal(run(['--version']).status, 0);
  const short = run(['-x']);
  assert.equal(short.status, 2);
  assert.equal(JSON.parse(short.stderr.trim()).message, 'Unknown command "-x". Run indianopinion --help.');
});
