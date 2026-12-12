import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import vm from 'node:vm';
import { inject, privateHits } from '../lib/shim.mjs';

const here = join(dirname(fileURLToPath(import.meta.url)), '..', 'lib');
const SHIM = readFileSync(join(here, 'hos-shim.js'), 'utf8');
const plain = (x) => JSON.parse(JSON.stringify(x));

function browser({ storage } = {}) {
  const calls = [];
  const deny = (name) => () => { calls.push(name); throw new Error(`${name} is not allowed`); };
  const window = { location: { pathname: '/p/x/' }, console };
  Object.defineProperty(window, 'localStorage', { get: () => { if (!storage) throw new Error('SecurityError'); return storage; } });
  for (const name of ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'Image']) window[name] = deny(name);
  window.navigator = { sendBeacon: deny('sendBeacon') };
  window.parent = { postMessage: deny('postMessage') };
  window.window = window;
  vm.createContext(window);
  vm.runInContext(SHIM, window);
  return { window, hos: window.hos, calls };
}

function fakeStorage() {
  const s = {};
  Object.defineProperties(s, {
    getItem: { value: (k) => (k in s ? s[k] : null) },
    setItem: { value: (k, v) => { s[k] = String(v); } },
    removeItem: { value: (k) => { delete s[k]; } },
  });
  return s;
}

test('the shim gives every window.hos call a safe answer with no network and no shell', async () => {
  const { hos, window, calls } = browser();
  assert.equal(hos.mode, 'shim');
  assert.deepEqual(plain(hos.meta), { topic: null, chat: null, follow: null, file: '' });
  await hos.storage.set('visits', 2);
  assert.equal(await hos.storage.get('visits'), 2);
  assert.deepEqual(plain(await hos.storage.list()), ['visits']);
  await hos.storage.delete('visits');
  assert.equal(await hos.storage.get('visits'), undefined);
  await assert.rejects(hos.storage.set('big', 'x'.repeat(70_000)), /64 KB/);
  assert.deepEqual(plain(await hos.feedback.list()), []);
  assert.deepEqual(plain(await hos.comments.list()), []);
  hos.feedback.open();
  hos.comments.open('N1');
  hos.submit();
  hos.size();
  hos.report({ step: 2 });
  assert.deepEqual(plain(window.hosCanvas.state), { step: 2 });
  const asked = hos.ask('D1', { q: 'Which?', options: ['a', 'b'] });
  hos.answer('D1', 'b');
  assert.equal((await asked).value, 'b');
  assert.equal((await hos.ask('D1')).value, 'b');
  assert.deepEqual(plain(await hos.storage.list()), []);
  assert.deepEqual(calls, []);
  for (const banned of ['fetch', 'XMLHttpRequest', 'sendBeacon', 'WebSocket', 'EventSource', 'postMessage', 'new Image']) assert.ok(!SHIM.includes(banned), banned);
});

test('the shim keeps values in the visitor’s own localStorage when it works, and never replaces a real hos', () => {
  const storage = fakeStorage();
  const { hos } = browser({ storage });
  return hos.storage.set('k', { a: 1 }).then(() => {
    assert.equal(storage['hos:/p/x/:k'], '{"a":1}');
    const window = { hos: { mode: 'hos' }, location: { pathname: '/' } };
    window.window = window;
    vm.createContext(window);
    vm.runInContext(SHIM, window);
    assert.equal(window.hos.mode, 'hos');
  });
});

test('inject puts the shim right after <head> once; check refuses pages with pasted notes', () => {
  const html = '<!doctype html><html><head><title>t</title></head><body><header>x</header></body></html>';
  const once = inject(html, 'SHIM');
  assert.equal(once, '<!doctype html><html><head><script data-hos-shim>SHIM</script><title>t</title></head><body><header>x</header></body></html>');
  assert.equal(inject(once, 'SHIM'), once);
  assert.equal(inject('<!DOCTYPE html><p>hi</p>', 'S'), '<!DOCTYPE html><script data-hos-shim>S</script><p>hi</p>');
  assert.deepEqual(privateHits(html), []);
  assert.deepEqual(privateHits('<pre>[hos] The user sent notes on work/x.html</pre>'), ['a pasted hos notes bundle']);
  assert.deepEqual(privateHits('<mark data-hos-note="N1">x</mark>'), ['a data-hos-note attribute']);
});

test('the CLI injects into every page of a folder and refuses a folder that carries notes', () => {
  const dir = mkdtempSync(join(tmpdir(), 'shim-'));
  mkdirSync(join(dir, 'sub'));
  writeFileSync(join(dir, 'index.html'), '<html><head></head><body>a</body></html>');
  writeFileSync(join(dir, 'sub/two.htm'), '<p>b</p>');
  writeFileSync(join(dir, 'app.js'), 'x');
  execFileSync('node', [join(here, 'shim.mjs'), 'check', dir]);
  execFileSync('node', [join(here, 'shim.mjs'), 'inject', dir]);
  assert.match(readFileSync(join(dir, 'index.html'), 'utf8'), /^<html><head><script data-hos-shim>\(\(\) => \{/);
  assert.match(readFileSync(join(dir, 'sub/two.htm'), 'utf8'), /^<script data-hos-shim>/);
  assert.equal(readFileSync(join(dir, 'app.js'), 'utf8'), 'x');
  writeFileSync(join(dir, 'sub/notes.html'), '<p data-hos-note="N2">x</p>');
  const refused = spawnSync('node', [join(here, 'shim.mjs'), 'check', dir], { encoding: 'utf8' });
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /notes\.html: a data-hos-note attribute/);
});
