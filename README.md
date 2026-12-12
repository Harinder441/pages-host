# pages-host

Put an HTML file online behind a secret link, on your own Vercel project.

- **One link per page.** `bin/pages deploy report.html` prints `https://<you>.vercel.app/p/report-k3Q9xT2mLp8a/`. Anyone with that link can open that page, and nothing else.
- **A locked list.** `/` lists every page, behind one master password.
- **Links expire.** After 7 days a link returns `410 This link has expired`. `extend` brings it back at the same URL.
- **Same URL, new content.** `--replace <id>` swaps the page. `--topic <name>` does this for you: one URL per topic, always the latest version.
- **An opt-in gallery.** Pages you mark public are listed at `/gallery/`. Everything else stays link-only.

Built for HTML that agents write (reports, explainers, lessons) and that you want to open on a phone or send to one person.

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FHarinder441%2Fpages-host&project-name=pages&repository-name=pages&env=MASTER_PASSWORD&envDescription=Password%20for%20the%20page%20list%20at%20%2F)

## Set up

You need Node 20+, `git`, `jq`, `curl`, `openssl` and `rsync`, plus a Vercel account (Hobby is enough).

**Option A: Deploy button.** Click the button above. Keep the repository **private** (every page you publish is stored in it), and set `MASTER_PASSWORD`. Then clone your new repo and tell the CLI that Vercel deploys on every push:

```
git clone https://github.com/<you>/pages && cd pages
echo PAGES_DEPLOY=git > pages.env
bin/pages deploy examples/hello.html "Hello"
```

**Option B: CLI only.** Clone this repo and make it yours (pages are only pushed if you add a remote; make that remote private):

```
git clone https://github.com/Harinder441/pages-host my-pages && cd my-pages
git remote remove origin
npx vercel login                 # or export VERCEL_TOKEN=…
echo PAGES_PROJECT=my-pages > pages.env
bin/pages setup                  # links/creates the Vercel project and asks for the master password
bin/pages deploy examples/hello.html "Hello"
```

## Commands

| Command | Does |
|---|---|
| `bin/pages deploy <file.html\|dir> ["Title"]` | New page with a fresh secret link. A file becomes the page's `index.html`; a folder is copied as-is and needs `index.html`. |
| `… --replace <id\|url>` | New content, same URL, same expiry. |
| `… --topic <name>` | The first deploy for a topic makes its page; later ones replace it. |
| `… --public` | Lists the page in `/gallery/`. Public pages don't expire. |
| `bin/pages public <id\|url> on\|off` | Add a page to the gallery or take it out (off gives it a fresh 7-day expiry). |
| `bin/pages list` | Every page: date, expiry, public, topic, URL. |
| `bin/pages extend <id\|url> [days]` | Same URL, expires `days` (default 7) from now. |
| `bin/pages remove <id\|url>` | Deletes the page; its URL returns 404. |
| `bin/pages setup` | Once, in CLI-only mode: link the Vercel project and set the master password. |

## Settings

From the environment, or from `pages.env` in the repo root (git-ignored; copy `pages.env.example`). All optional.

| Name | Default | What for |
|---|---|---|
| `PAGES_PROJECT` | `pages` | Vercel project name; links are `https://<project>.vercel.app/…` |
| `PAGES_DEPLOY` | `vercel` | `vercel`: the CLI deploys. `git`: the CLI only pushes; for projects made with the Deploy button. |
| `PAGES_URL` | | Your own domain, if you added one. Only used to print links. |
| `PAGES_DAYS` | `7` | Days until a new link expires. |
| `VERCEL_TOKEN` | | Instead of `vercel login`, e.g. on a server. |
| `PAGES_MASTER_PASSWORD` | | Lets `setup` run without a prompt. Never stored in the repo. |

## How it works

The repo is the site. A deploy copies the page to `p/<id>/`, records it in `pages.json`, then rebuilds `index.html`
(the list), `gallery/index.html` and the expiry map inside `middleware.js`. It commits, pushes, and in `vercel` mode
runs `vercel deploy --prod` from a copy without `.git`.

`middleware.js` runs at Vercel's edge on every request:

| Request | Answer |
|---|---|
| `/p/<id>/…` past its expiry | 410, the page is never sent |
| `/p/<id>/…` otherwise | the page |
| `/gallery/` | the gallery, no password |
| `/` | the list, after the master password (HTTP Basic, any username) |
| anything else (`/pages.json`, `/README.md`, …) | 404 |

The path is URL-decoded before these checks. Every response carries `X-Robots-Tag: noindex` and `Referrer-Policy: no-referrer`.

Every deployed page also gets a small inline script that answers `window.hos` calls locally (page storage in the visitor's own browser, nothing over the network), so pages written for the hos agent workspace keep working outside it. A page that carries pasted reviewer notes (`data-hos-note`) is refused.

## Threat model, in plain words

**What a link protects.** The 12-character code is random (about 71 bits). Nobody can guess it or list it; search engines are told not to index pages; clicking a link out of a page doesn't leak the page URL.

**What it doesn't.**
- **The link is the key.** Anyone you send it to can forward it. Chat apps that preview links fetch the page too. If a page must reach only one person, this is the wrong tool.
- **Your repo holds every page.** Keep it private. `remove` deletes a page from the site, not from git history.
- **Expiry hides, it doesn't delete.** An expired page's files are still in the deployment; the edge just refuses to serve them. Use `remove` for anything sensitive.
- **Old deployments.** Each Vercel deploy also has its own URL that serves that deploy's files. Keep Vercel's Deployment Protection on (Standard, the default) so those URLs need your Vercel login.
- **The list is one password.** Basic Auth over HTTPS, no lockout. Use a long random password.
- **Vercel sees everything.** Pages are plain files on Vercel. Don't publish secrets, keys, or data about other people you wouldn't hand to your host.
- **The gallery is public.** Anything marked public can be read by anyone, forever, until you turn it off.

## Tests

```
npm test
```

Runs the middleware (expiry, password, gallery, 404s), the gallery filter, the shim, and the CLI end to end against a temp repo (no network).

## Licence

MIT. See `LICENSE`.
