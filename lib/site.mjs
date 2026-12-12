#!/usr/bin/env node
// bin/pages: `render <dir>` writes middleware.js (expiry map), index.html (the list) and gallery/index.html from <dir>/pages.json.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const ms = (iso) => (iso ? Date.parse(iso) : NaN);
const newest = (a, b) => String(b.updated || b.created).localeCompare(String(a.updated || a.created));

export function expiryMap(pages) {
  return Object.fromEntries(pages.filter((p) => !Number.isNaN(ms(p.expires_at))).map((p) => [p.id, ms(p.expires_at)]));
}

export function writeMiddleware(src, pages) {
  const line = /^const EXPIRES = .*;$/m;
  if (!line.test(src)) throw new Error('middleware.js: no "const EXPIRES = …;" line');
  return src.replace(line, () => `const EXPIRES = ${JSON.stringify(expiryMap(pages))};`);
}

export const expired = (p, now = Date.now()) => !Number.isNaN(ms(p.expires_at)) && now >= ms(p.expires_at);

export function galleryPages(pages, now = Date.now()) {
  return pages.filter((p) => p.public === true && !expired(p, now)).sort(newest);
}

const HEAD = (title) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><style>
:root{color-scheme:dark;--bg:#0f1115;--s1:#151922;--bd:#2a3142;--tx:#e8eaf0;--tx2:#b4bccd;--mu:#7f889c;--ac:#7dcfff;--ok:#9ece6a;--amb:#e0af68;--bad:#f7768e;--pur:#bb9af7}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--tx);font:15px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif}
a{color:inherit;text-decoration:none}.wrap{max-width:980px;margin:0 auto;padding:36px 20px 60px}
h1{font-size:26px;margin:0 0 4px}.sub{color:var(--tx2);margin:0 0 22px;font-size:14px}
.row{display:flex;gap:12px;align-items:center;justify-content:space-between;background:var(--s1);border:1px solid var(--bd);border-radius:12px;padding:11px 14px;margin-bottom:8px}
.row:hover,.card:hover{border-color:var(--ac)}.t{font-weight:600;min-width:0;overflow-wrap:anywhere}.m{color:var(--mu);font-size:12.5px}
.b{font-size:11px;font-weight:700;border-radius:99px;padding:1px 8px;margin-left:6px;white-space:nowrap;vertical-align:1px}
.pub{background:rgb(158 206 106 / .18);color:var(--ok)}.top{background:rgb(187 154 247 / .2);color:var(--pur)}
.soon{color:var(--amb)}.gone{color:var(--bad)}.ok{color:var(--tx2)}.r{text-align:right;white-space:nowrap;font-size:13px}
.grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}
.card{display:block;background:var(--s1);border:1px solid var(--bd);border-radius:14px;overflow:hidden}
.pv{height:84px;background:linear-gradient(135deg,#1b2233,#0b0d11);border-bottom:1px solid var(--bd);display:grid;place-items:center;color:var(--mu);font-size:12px;letter-spacing:.1em;text-transform:uppercase}
.card .in{padding:12px 14px 14px}.card b{display:block;font-size:16px;margin-bottom:4px;overflow-wrap:anywhere}.card p{margin:0;color:var(--tx2);font-size:13px}
.empty{color:var(--mu);border:1px dashed var(--bd);border-radius:12px;padding:22px;text-align:center}
@media (max-width:820px){.grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (max-width:560px){.wrap{padding:22px 14px 40px}.grid{grid-template-columns:minmax(0,1fr)}.row{flex-direction:column;align-items:flex-start}.r{text-align:left}}
</style></head><body><main class="wrap">`;

const LABEL = (exp, now) => {
  if (Number.isNaN(exp)) return ['no expiry', 'ok'];
  const days = (exp - now) / 86400000;
  if (days <= 0) return ['expired · 410', 'gone'];
  if (days < 1) return ['expires today', 'soon'];
  const d = Math.round(days);
  return [`expires in ${d} day${d === 1 ? '' : 's'}`, d <= 2 ? 'soon' : 'ok'];
};
const RELABEL = `<script>const L=${LABEL.toString()};document.querySelectorAll('[data-exp]').forEach((e)=>{const [t,c]=L(Date.parse(e.dataset.exp),Date.now());e.textContent=t;e.className='r '+c})</script>`;

function expiryCell(p, now) {
  const exp = ms(p.expires_at);
  if (Number.isNaN(exp)) return '<span class="r ok">no expiry</span>';
  const [, cls] = LABEL(exp, now);
  return `<span class="r ${cls}" data-exp="${esc(p.expires_at)}" title="${esc(p.expires_at)}">expires ${esc(new Date(exp).toISOString().slice(0, 16).replace('T', ' '))} UTC</span>`;
}

export function renderIndex(pages, now = Date.now()) {
  const rows = [...pages].sort(newest).map((p) => {
    return `<a class="row" href="/p/${encodeURIComponent(p.id)}/"><span class="t">${esc(p.title)}${p.topic ? `<span class="b top">topic · ${esc(p.topic)}</span>` : ''}${p.public === true ? '<span class="b pub">public</span>' : ''}<br><span class="m">${esc(p.updated || p.created)} · ${esc(p.source)}</span></span>${expiryCell(p, now)}</a>`;
  });
  return `${HEAD('Pages')}<h1>Pages</h1><p class="sub">${pages.length} page${pages.length === 1 ? '' : 's'} · ${galleryPages(pages, now).length} in the public gallery · each link works on its own; only this list is locked.</p>
${rows.join('\n') || '<div class="empty">No pages yet. Run <code>bin/pages deploy page.html</code>.</div>'}
</main>${RELABEL}</body></html>
`;
}

export function renderGallery(pages, now = Date.now()) {
  const list = galleryPages(pages, now);
  const cards = list.map((p) => `<a class="card" href="/p/${encodeURIComponent(p.id)}/"><div class="pv">▦ page</div><div class="in"><b>${esc(p.title)}</b><p>${esc(p.updated || p.created)}</p></div></a>`);
  return `${HEAD('Gallery')}<h1>Gallery</h1><p class="sub">Pages the owner chose to share publicly.</p>
${list.length ? `<div class="grid">${cards.join('\n')}</div>` : '<div class="empty">Nothing here yet.</div>'}
</main></body></html>
`;
}

export function render(dir, now = Date.now()) {
  const { pages } = JSON.parse(readFileSync(join(dir, 'pages.json'), 'utf8'));
  writeFileSync(join(dir, 'middleware.js'), writeMiddleware(readFileSync(join(dir, 'middleware.js'), 'utf8'), pages));
  writeFileSync(join(dir, 'index.html'), renderIndex(pages, now));
  mkdirSync(join(dir, 'gallery'), { recursive: true });
  writeFileSync(join(dir, 'gallery', 'index.html'), renderGallery(pages, now));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [cmd, dir] = process.argv.slice(2);
  if (cmd !== 'render' || !dir) {
    console.error('usage: site.mjs render <dir>');
    process.exit(2);
  }
  render(dir);
}
