import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const ENV = { ...process.env, PAGES_DEPLOY: 'git', PAGES_NO_WAIT: '1', PAGES_URL: 'https://pages.example.com', PAGES_DAYS: '7',
  GIT_AUTHOR_NAME: 'test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'test', GIT_COMMITTER_EMAIL: 'test@example.com' };

function site() {
  const dir = mkdtempSync(join(tmpdir(), 'pages-'));
  for (const f of ['bin', 'lib', 'p', 'middleware.js', 'vercel.json', 'pages.json', '.gitignore']) cpSync(join(root, f), join(dir, f), { recursive: true });
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: dir });
  const run = (...args) => {
    const r = spawnSync('bash', [join(dir, 'bin/pages'), ...args], { cwd: dir, env: ENV, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  const pages = () => JSON.parse(readFileSync(join(dir, 'pages.json'), 'utf8')).pages;
  return { dir, run, pages };
}

function page(dir, name, body) {
  const f = join(dir, name);
  writeFileSync(f, `<!doctype html><html><head><title>${body}</title></head><body>${body}</body></html>`);
  return f;
}

test('deploy makes a secret link with an expiry; --replace keeps the URL; extend and remove work', () => {
  const { dir, run, pages } = site();
  const src = mkdtempSync(join(tmpdir(), 'src-'));
  const url = run('deploy', page(src, 'report.html', 'v1'), 'Sample report');
  const m = url.match(/^https:\/\/pages\.example\.com\/p\/(sample-report-[A-Za-z0-9]{12})\/$/);
  assert.ok(m, url);
  const id = m[1];
  const html = readFileSync(join(dir, 'p', id, 'index.html'), 'utf8');
  assert.match(html, /data-hos-shim/);
  assert.match(html, /v1/);
  const [p] = pages();
  assert.equal(p.title, 'Sample report');
  const days = (Date.parse(p.expires_at) - Date.now()) / 86400000;
  assert.ok(days > 6.9 && days <= 7, String(days));
  assert.match(readFileSync(join(dir, 'middleware.js'), 'utf8'), new RegExp(`const EXPIRES = \\{"${id}":\\d+\\};`));
  assert.match(readFileSync(join(dir, 'index.html'), 'utf8'), /Sample report/);
  assert.ok(!readFileSync(join(dir, 'gallery/index.html'), 'utf8').includes(id), 'private pages stay out of the gallery');

  assert.equal(run('deploy', page(src, 'report.html', 'v2'), '--replace', url), url);
  assert.match(readFileSync(join(dir, 'p', id, 'index.html'), 'utf8'), /v2/);
  assert.equal(pages().length, 1);
  assert.equal(pages()[0].expires_at, p.expires_at, '--replace keeps the expiry');

  assert.match(run('extend', url, '30'), /expires/);
  assert.ok((Date.parse(pages()[0].expires_at) - Date.now()) / 86400000 > 29);
  assert.match(run('list'), /Sample report {2}https:\/\/pages\.example\.com\/p\//);

  run('remove', id);
  assert.deepEqual(pages(), []);
  assert.equal(existsSync(join(dir, 'p', id)), false);
  const log = execFileSync('git', ['log', '--format=%s'], { cwd: dir, encoding: 'utf8' });
  assert.match(log, /pages: remove/);
  assert.match(log, /pages: add/);
});

test('--topic keeps one URL per topic, and --public / public on|off move a page in and out of the gallery', () => {
  const { dir, run, pages } = site();
  const src = mkdtempSync(join(tmpdir(), 'src-'));
  const a = run('deploy', page(src, 'status.html', 'Monday'), '--topic', 'weekly-status');
  const b = run('deploy', page(src, 'status.html', 'Tuesday'), '--topic', 'weekly-status');
  assert.equal(a, b);
  assert.equal(pages().length, 1);
  assert.equal(pages()[0].topic, 'weekly-status');
  assert.equal(pages()[0].title, 'weekly-status');
  const other = run('deploy', page(src, 'status.html', 'Other'), '--topic', 'another-topic');
  assert.notEqual(other, a);

  const pub = run('deploy', page(src, 'lesson.html', 'Lesson'), 'Sample lesson', '--public');
  const pubId = pub.split('/p/')[1].replace('/', '');
  const entry = pages().find((p) => p.id === pubId);
  assert.equal(entry.public, true);
  assert.equal(entry.expires_at, null);
  let gallery = readFileSync(join(dir, 'gallery/index.html'), 'utf8');
  assert.match(gallery, new RegExp(pubId));
  assert.ok(!gallery.includes(a.split('/p/')[1].replace('/', '')));

  run('public', pubId, 'off');
  gallery = readFileSync(join(dir, 'gallery/index.html'), 'utf8');
  assert.ok(!gallery.includes(pubId));
  assert.ok(pages().find((p) => p.id === pubId).expires_at, 'off gives the page an expiry again');
  run('public', a, 'on');
  assert.match(readFileSync(join(dir, 'gallery/index.html'), 'utf8'), /weekly-status/);
});

test('deploy refuses a page that carries pasted notes, and unknown ids fail', () => {
  const { run, dir } = site();
  const src = mkdtempSync(join(tmpdir(), 'src-'));
  mkdirSync(join(src, 'site'));
  writeFileSync(join(src, 'site', 'index.html'), '<p data-hos-note="N1">x</p>');
  const r = spawnSync('bash', [join(dir, 'bin/pages'), 'deploy', join(src, 'site')], { env: ENV, encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /refused/);
  const x = spawnSync('bash', [join(dir, 'bin/pages'), 'extend', 'nope-123'], { env: ENV, encoding: 'utf8' });
  assert.equal(x.status, 1);
  assert.match(x.stderr, /no page with id nope-123/);
  assert.equal(run('list'), '');
});

test('git mode refuses to run without PAGES_URL, so it never prints someone else\'s domain', () => {
  const { dir } = site();
  const env = { ...ENV };
  delete env.PAGES_URL;
  const r = spawnSync('bash', [join(dir, 'bin/pages'), 'list'], { env, encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /needs PAGES_URL/);
});

test('vercel mode with no PAGES_URL and no alias in the deploy output prints no guessed URL', () => {
  const { dir } = site();
  const bin = mkdtempSync(join(tmpdir(), 'bin-'));
  writeFileSync(join(bin, 'npx'), '#!/bin/sh\necho "Production: deployed"\n', { mode: 0o755 });
  const env = { ...ENV, PAGES_DEPLOY: 'vercel', PAGES_PROJECT: 'pages', PATH: `${bin}:${process.env.PATH}` };
  delete env.PAGES_URL;
  const src = mkdtempSync(join(tmpdir(), 'src-'));
  const r = spawnSync('bash', [join(dir, 'bin/pages'), 'deploy', page(src, 'a.html', 'A'), 'Sample'], { env, encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /site address is unknown/);
  assert.doesNotMatch(r.stdout + r.stderr, /vercel\.app/);
  const l = spawnSync('bash', [join(dir, 'bin/pages'), 'list'], { env, encoding: 'utf8' });
  assert.equal(l.status, 0, l.stderr);
  assert.match(l.stdout, / \/p\/sample-[A-Za-z0-9]{12}\/$/m);
  assert.doesNotMatch(l.stdout, /vercel\.app/);
});

test('vercel mode reads the site address from the deploy output', () => {
  for (const out of ['\\033[2K▲ Aliased         https://demo.example.com', '"productionUrl": "https://demo.example.com",']) {
    const { dir, pages } = site();
    const bin = mkdtempSync(join(tmpdir(), 'bin-'));
    writeFileSync(join(bin, 'npx'), `#!/bin/sh\nprintf '%b\\n' '${out}'\n`, { mode: 0o755 });
    const env = { ...ENV, PAGES_DEPLOY: 'vercel', PATH: `${bin}:${process.env.PATH}` };
    delete env.PAGES_URL;
    const src = mkdtempSync(join(tmpdir(), 'src-'));
    const r = spawnSync('bash', [join(dir, 'bin/pages'), 'deploy', page(src, 'a.html', 'A'), 'Sample'], { env, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout.trim(), /^https:\/\/demo\.example\.com\/p\/sample-[A-Za-z0-9]{12}\/$/);
    assert.equal(pages().length, 1);
    assert.equal(JSON.parse(readFileSync(join(dir, 'pages.json'), 'utf8')).domain, 'https://demo.example.com');
  }
});

test('a --topic deploy keeps an old topic page alive; options are checked', () => {
  const { dir, run, pages } = site();
  const src = mkdtempSync(join(tmpdir(), 'src-'));
  const url = run('deploy', page(src, 's.html', 'week 1'), '--topic', 'status');
  const id = url.split('/p/')[1].replace('/', '');
  const json = JSON.parse(readFileSync(join(dir, 'pages.json'), 'utf8'));
  json.pages[0].expires_at = '2020-01-01T00:00:00Z';
  writeFileSync(join(dir, 'pages.json'), JSON.stringify(json));
  assert.equal(run('deploy', page(src, 's.html', 'week 2'), '--topic', 'status'), url);
  assert.ok(Date.parse(pages()[0].expires_at) > Date.now() + 6 * 86400000, 'a topic update gives the link a fresh expiry');
  const bad = (...args) => spawnSync('bash', [join(dir, 'bin/pages'), ...args], { env: ENV, encoding: 'utf8' });
  let r = bad('deploy', join(src, 's.html'), '--publc');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /unknown option: --publc/);
  r = bad('deploy', join(src, 's.html'), '--topic', 'status', '--replace', id);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /not both/);
  run('public', `p/${id}/`, 'on');
  r = bad('extend', id);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /never expires/);
  assert.equal(pages().length, 1);
});

test('a folder deploy leaves out .git and node_modules; the first push to an empty remote works', () => {
  const { dir, run } = site();
  const remote = mkdtempSync(join(tmpdir(), 'remote-'));
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', remote]);
  execFileSync('git', ['remote', 'add', 'origin', remote], { cwd: dir });
  const src = mkdtempSync(join(tmpdir(), 'src-'));
  for (const d of ['.git', 'node_modules', 'img']) mkdirSync(join(src, d));
  writeFileSync(join(src, 'index.html'), '<p>folder page</p>');
  writeFileSync(join(src, '.git', 'HEAD'), 'x');
  writeFileSync(join(src, 'node_modules', 'big.js'), 'x');
  writeFileSync(join(src, 'img', 'a.svg'), '<svg/>');
  const url = run('deploy', src, 'Folder page');
  const id = url.split('/p/')[1].replace('/', '');
  assert.ok(existsSync(join(dir, 'p', id, 'img', 'a.svg')));
  assert.equal(existsSync(join(dir, 'p', id, '.git')), false);
  assert.equal(existsSync(join(dir, 'p', id, 'node_modules')), false);
  const pushed = execFileSync('git', ['--git-dir', remote, 'log', '--format=%s', 'main'], { encoding: 'utf8' });
  assert.match(pushed, /pages: add/);
});
