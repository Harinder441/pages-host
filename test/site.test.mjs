import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import test from 'node:test';
import { expired, expiryMap, galleryPages, renderGallery, renderIndex, writeMiddleware } from '../lib/site.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const NOW = Date.parse('2026-12-12T12:00:00Z');
const PAGES = [
  { id: 'old-public-aaaa', title: 'Old public', created: '2026-12-01 10:00', public: true, expires_at: null },
  { id: 'new-public-bbbb', title: 'New <public>', created: '2026-12-10 10:00', public: true, expires_at: null },
  { id: 'secret-cccc', title: 'Secret report', created: '2026-12-11 10:00', expires_at: '2026-12-18T10:00:00Z' },
  { id: 'gone-dddd', title: 'Gone', created: '2026-12-01 10:00', expires_at: '2026-12-08T10:00:00Z' },
  { id: 'public-but-expired-eeee', title: 'Expired public', created: '2026-12-02 10:00', public: true, expires_at: '2026-12-09T10:00:00Z' },
  { id: 'string-flag-ffff', title: 'Not really public', created: '2026-12-03 10:00', public: 'yes', expires_at: null },
];

async function middlewareFor(pages, env = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'mw-'));
  const file = join(dir, 'middleware.mjs');
  writeFileSync(file, writeMiddleware(readFileSync(join(root, 'middleware.js'), 'utf8'), pages));
  Object.assign(process.env, env);
  return (await import(pathToFileURL(file).href)).default;
}
const get = async (mw, path, headers = {}) => mw(new Request(`https://pages.example.com${path}`, { headers }));
const basic = (pw) => ({ authorization: `Basic ${btoa(`any:${pw}`)}` });

test('the gallery lists only pages marked public (true) that have not expired, newest first', () => {
  assert.deepEqual(galleryPages(PAGES, NOW).map((p) => p.id), ['new-public-bbbb', 'old-public-aaaa']);
  const html = renderGallery(PAGES, NOW);
  assert.match(html, /href="\/p\/new-public-bbbb\/"/);
  assert.match(html, /New &lt;public&gt;/);
  for (const hidden of ['secret-cccc', 'gone-dddd', 'public-but-expired-eeee', 'string-flag-ffff']) assert.ok(!html.includes(hidden), hidden);
  assert.match(renderGallery([], NOW), /Nothing here yet/);
  assert.match(html, /color-scheme:dark/);
});

test('expiry: the map holds only pages with a date; expired() is true from that moment on', () => {
  assert.deepEqual(expiryMap(PAGES), {
    'secret-cccc': Date.parse('2026-12-18T10:00:00Z'),
    'gone-dddd': Date.parse('2026-12-08T10:00:00Z'),
    'public-but-expired-eeee': Date.parse('2026-12-09T10:00:00Z'),
  });
  assert.equal(expired(PAGES[2], NOW), false);
  assert.equal(expired(PAGES[2], Date.parse('2026-12-18T10:00:00Z')), true);
  assert.equal(expired(PAGES[0], NOW), false);
  assert.throws(() => writeMiddleware('export default () => {}', PAGES), /no "const EXPIRES/);
});

test('middleware: an expired page returns 410 without the page; a live, public or unknown page passes through', async () => {
  const mw = await middlewareFor(PAGES);
  const gone = await get(mw, '/p/gone-dddd/');
  assert.equal(gone.status, 410);
  assert.equal(gone.headers.get('cache-control'), 'no-store');
  assert.match(await gone.text(), /This link has expired/);
  assert.equal((await get(mw, '/p/gone-dddd/index.html')).status, 410);
  assert.equal((await get(mw, '/p/%67one-dddd/')).status, 410, 'URL-encoded ids are decoded first');
  assert.equal(await get(mw, '/p/secret-cccc/'), undefined);
  assert.equal(await get(mw, '/p/old-public-aaaa/'), undefined);
  assert.equal(await get(mw, '/p/never-made/'), undefined);
});

test('middleware: the list needs the master password; the gallery does not; everything else is 404', async () => {
  const mw = await middlewareFor(PAGES, { MASTER_PASSWORD: 'correct horse' });
  assert.equal((await get(mw, '/')).status, 401);
  assert.equal((await get(mw, '/index.html', basic('wrong'))).status, 401);
  assert.equal((await get(mw, '/', basic('correct horse'))), undefined);
  for (const p of ['/gallery', '/gallery/', '/gallery/index.html']) assert.equal(await get(mw, p), undefined, p);
  for (const p of ['/pages.json', '/README.md', '/bin/pages', '/gallery/../pages.json', '//index.html.bak', '/%2e%2e/pages.json']) {
    const r = await get(mw, p);
    assert.equal(r?.status, 404, p);
  }
  assert.equal((await get(mw, '/%E0%A4%A')).status, 400);
  assert.equal((await get(mw, '/', { authorization: `basic ${btoa('any:correct horse')}` })), undefined, 'scheme is case-insensitive');
  assert.equal((await get(mw, '/', { authorization: 'Bearer correct horse' })).status, 401);
  delete process.env.MASTER_PASSWORD;
  const locked = await middlewareFor(PAGES);
  assert.equal((await get(locked, '/', basic(''))).status, 401, 'no MASTER_PASSWORD set = the list stays locked');
});

test('middleware: encoded slashes or dot segments cannot reach an expired page', async () => {
  const mw = await middlewareFor(PAGES);
  for (const p of ['/p/x%2f..%2fgone-dddd/index.html', '/p/x%2F..%2Fgone-dddd/', '/p/gone-dddd%5c', '/p/.%2fgone-dddd/']) {
    assert.equal((await get(mw, p))?.status, 400, p);
  }
});

test('middleware: a non-ASCII master password works', async () => {
  const pw = 'pässwörd ✓';
  const mw = await middlewareFor(PAGES, { MASTER_PASSWORD: pw });
  const bytes = new TextEncoder().encode(`me:${pw}`);
  const header = { authorization: `Basic ${btoa(String.fromCharCode(...bytes))}` };
  assert.equal(await get(mw, '/', header), undefined);
  delete process.env.MASTER_PASSWORD;
});

test('the list shows every page with its expiry and badges, newest first', () => {
  const html = renderIndex([...PAGES, { id: 't-1', title: 'Weekly status', topic: 'status', created: '2026-12-12 09:00', expires_at: '2026-12-13T09:00:00Z' }], NOW);
  assert.ok(html.indexOf('Weekly status') < html.indexOf('Secret report'));
  assert.match(html, /topic · status/);
  assert.match(html, /class="r gone" data-exp="2026-12-08T10:00:00Z"[^>]*>expires 2026-12-08 10:00 UTC/);
  assert.match(html, /class="r ok" data-exp="2026-12-18T10:00:00Z"/);
  assert.match(html, /no expiry/);
  assert.match(html, /<script>const L=/, 'relative labels are computed when the list is opened');
  assert.equal((html.match(/class="b pub"/g) || []).length, 3);
});
