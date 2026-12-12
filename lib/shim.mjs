#!/usr/bin/env node
// deploy.sh: `check <file|dir>` refuses pages carrying pasted hos notes; `inject <dir>` adds the inert window.hos shim to every page.
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const MARK = 'data-hos-shim';
const PRIVATE = [
  ['a pasted hos notes bundle', /\[hos\][^\n<]{0,60}sent notes on/i],
  ['a data-hos-note attribute', /\bdata-hos-note\b/i],
];

export function privateHits(html) {
  return PRIVATE.filter(([, re]) => re.test(html)).map(([what]) => what);
}

export function inject(html, shim) {
  if (html.includes(MARK)) return html;
  const tag = `<script ${MARK}>${shim}</script>`;
  const head = /<head(?:\s[^>]*)?>/i.exec(html);
  if (head) return html.slice(0, head.index + head[0].length) + tag + html.slice(head.index + head[0].length);
  const doctype = /^\s*<!doctype[^>]*>/i.exec(html);
  return doctype ? doctype[0] + tag + html.slice(doctype[0].length) : tag + html;
}

function pages(path) {
  if (!statSync(path).isDirectory()) return [path];
  return readdirSync(path, { recursive: true }).filter((f) => /\.html?$/i.test(f)).map((f) => join(path, f));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [cmd, path] = process.argv.slice(2);
  if (!path || !['check', 'inject'].includes(cmd)) {
    console.error('usage: shim.mjs check <file|dir> | inject <dir>');
    process.exit(2);
  }
  if (cmd === 'check') {
    const hits = pages(path).flatMap((file) => privateHits(readFileSync(file, 'utf8')).map((what) => `${file}: ${what}`));
    if (hits.length) {
      console.error(`refused: private hos notes would go out with this deploy\n${hits.join('\n')}`);
      process.exit(1);
    }
  } else {
    const shim = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'hos-shim.js'), 'utf8').trim();
    for (const file of pages(path)) writeFileSync(file, inject(readFileSync(file, 'utf8'), shim));
  }
}
