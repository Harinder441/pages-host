// bin/pages rewrites the next line with { "<page id>": <expiry epoch ms>, ... } on every publish.
const EXPIRES = {};

const EXPIRED_HTML = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="dark"><title>Link expired</title></head>
<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#0f1115;color:#e6e6e6;font:18px/1.5 system-ui,sans-serif;text-align:center;padding:1rem">
<div><h1 style="font-size:1.4rem">This link has expired.</h1><p>Ask the person who sent it for a new link.</p></div></body></html>`;

function same(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function authorized(request) {
  const [scheme, encoded] = (request.headers.get('authorization') || '').split(' ');
  if (scheme !== 'Basic' || !encoded || !process.env.MASTER_PASSWORD) return false;
  try {
    return same(atob(encoded).split(':').slice(1).join(':'), process.env.MASTER_PASSWORD);
  } catch {
    return false;
  }
}

export default function middleware(request) {
  let path;
  try {
    path = decodeURIComponent(new URL(request.url).pathname).replace(/\/{2,}/g, '/');
  } catch {
    return new Response('Bad request', { status: 400 });
  }
  const page = path.match(/^\/p\/([^/]+)/);
  if (page) {
    const expires = EXPIRES[page[1]];
    if (expires !== undefined && Date.now() >= expires) {
      return new Response(EXPIRED_HTML, {
        status: 410,
        headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' },
      });
    }
    return;
  }
  if (path === '/gallery' || path === '/gallery/' || path === '/gallery/index.html') return;
  if (path !== '/' && path !== '/index.html') return new Response('Not found', { status: 404 });
  if (authorized(request)) return;
  return new Response('Password required', {
    status: 401,
    headers: { 'WWW-Authenticate': 'Basic realm="pages"' },
  });
}
