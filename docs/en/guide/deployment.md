---
title: Build & deployment
description: Output structure of oaspress build, SEO and llms files, local preview checks, and GitHub Pages / Nginx hosting
---

# Build & deployment

`oaspress build` runs on your machine or in CI and produces a purely static directory (`outDir`, default `dist`). There is no Node server runtime requirement in production — host it on any static web server, object storage bucket, or Pages platform.

## Build and preview commands

```bash
# Run in the directory containing oaspress.config.ts, or pass --config
oaspress build
oaspress preview --port 4181
```

From this repository's root (monorepo):

```bash
pnpm build      # Builds packages/oaspress (tsc), then the example site into docs/dist
pnpm preview    # oaspress preview --port 4181
```

What `build` does in order:

1. Resolves `contentDir` (default `.`) and `outDir` (default `dist`) to absolute paths relative to the **config file's directory**.
2. Scans `.md` and `.html` content files and collects fenced code languages for a single preloaded Shiki highlighter.
3. Runs the `'@oas-ui/ui'` barrel-import guard on the client entry and page scripts (unless `allowBarrelImport: true`), then bundles client and page scripts with Vite (`base: './'`) into hashed asset filenames.
4. Renders every page into the layout and writes directory-style `index.html` files plus a root `404.html`.
5. Writes SEO/discovery files (`robots.txt`, optional `sitemap.xml`, optional `llms*` and `.md` mirrors), then builds the Pagefind search index (a failure aborts the build).

::: warning `outDir` is emptied before building
Vite is configured with `emptyOutDir: true` for `build`. Only point `outDir` (for example `docs/dist`) at dedicated build output directories. Hand-authored static files belong in `contentDir/public/`.
:::

## Output layout

For the example site (config at `docs/oaspress.config.ts`, default `outDir`):

```text
docs/dist/
├── index.html                     # Home (route /)
├── 404.html                       # 404 page (noindex; excluded from sitemap & search)
├── guide/
│   ├── getting-started/index.html # /guide/getting-started
│   └── ...                        # Other guide routes as <route>/index.html
├── custom-page/index.html         # /custom-page
├── en/                            # Non-root locale prefix directories
│   └── index.html
├── assets/                        # Hashed JS / CSS bundles from Vite
│   └── client-<hash>.js
├── pagefind/                      # Pagefind index & runtime (when search !== false)
├── 500.html                       # Rendered from 500.md (when provided; static-hosting fallback)
├── rss.xml                        # Blog RSS 2.0 feed (when blog.rss is enabled and siteUrl is set)
├── favicon.svg                    # Copied from public/
├── og-image.jpg
├── robots.txt                     # Always generated
├── sitemap.xml                    # Generated only when siteUrl is set
├── llms.txt                       # When llms !== false
├── llms-full.txt                  # When llms !== false (Markdown pages only)
└── guide/*.md                     # Per-page Markdown mirrors (frontmatter stripped)
```

Files in `public/` (inside `contentDir`) are copied verbatim into `outDir` before pages and generated files are written (generated files win on name collisions such as `sitemap.xml` or `llms.txt`). `.md` and `.html` files inside `public/` are never scanned as content pages, and you must not put an `index.html` in `public/` because it would overwrite the generated home page.

`public/` works directly in `dev` as well: requests with an extension such as `/xxx.svg` are read straight from `public/` and returned by the dev server (the page-route middleware does not intercept asset requests); during `preview` the artifacts already live inside `outDir`, so they are naturally reachable. The favicon and the brand logo also live here, written into every page via the `favicon` / `logo` options (field details in the [Configuration reference](/en/guide/configuration)).

### Deploying multi-version directories (`versions`)

With `versions` configured, every local archived version is built and emitted
together with the current version in a single pass: `/v0.1/...` and
`/en/v0.1/...` in the output are ordinary static directories
(`dist/v0-1/guide/a/index.html`) that any static server can serve with no extra
configuration; `sitemap.xml` and the canonical URLs of version pages carry the
versioned path automatically. Version content comes from local directories or
external links — the framework does not auto-build from git branches (see
"Configuration reference → Multi-version docs `versions`").

## SEO and llms discovery settings

### Absolute URL output with `siteUrl`

Setting `siteUrl` (for example `https://oaspress.dev`, trailing slashes stripped):

- Adds `<link rel="canonical" href="...">` and `og:url` to every page `<head>`;
- Writes `sitemap.xml` covering all `.md` and `.html` pages (never 404; the root route is `{siteUrl}/`);
- Appends `Sitemap: {siteUrl}/sitemap.xml` to `robots.txt` after `User-agent: *` and `Allow: /`;
- Uses absolute URLs in `llms.txt`; on multi-locale sites with `siteUrl` set, also emits `hreflang` alternate links (each locale points at the others, with `x-default` pointing at the default language).

Without `siteUrl`, `robots.txt`, `llms.txt`, and `.md` mirrors are still generated, while canonical, `og:url`, and `sitemap.xml` are omitted and llms links fall back to site-relative routes.

### Head metadata and JSON-LD

Generated at build time per page (and synced by the SPA router on client navigation):

- `<title>` and `meta description` (`description` fallback: frontmatter → locale → site);
- Open Graph (`og:type=website`, `og:site_name`, `og:title`, `og:description`, `og:url`, optional `og:image`);
- Twitter card (`summary` without `ogImage`, `summary_large_image` with `ogImage`);
- `<meta name="generator" content="oaspress">`;
- JSON-LD (`application/ld+json`): `WebSite` + `WebPage` (`author` when configured), plus `BreadcrumbList` when the page has a breadcrumb trail in sidebar/nav (omitted on locale home pages). JSON escapes `<`/`>`/`&` and U+2028/U+2029 as `\uXXXX` to prevent `</script>` from closing the script tag early;
- With `llms` enabled, `<link rel="alternate" type="text/markdown" href="...">` pointing to the page's `.md` mirror.

### `llms` option (for LLM consumption)

`llms` defaults to enabled. Setting `llms: false` disables `llms.txt`, `llms-full.txt`, per-page `.md` mirrors, and the `text/markdown` alternate links. An object overrides the header title and description:

```ts
llms: {
  title: 'My Product Docs',
  description: 'Complete developer documentation',
}
```

- `llms.txt` lists `- [title](url): description` grouped by `sidebar`, split by locale sections on multi-locale sites; pages outside `sidebar` go into an "other" group (`ui.otherGroup`).
- `llms-full.txt` concatenates Markdown page bodies (frontmatter removed). `.html` custom pages have no Markdown source and are excluded.
- Per-page `.md` mirrors are written by **source-relative file path** (route `/components` from `components/index.md` → mirror `/components/index.md`), matching the head alternate link.

### Search index

`search` defaults to `true`: after all files are written, Pagefind's Node API indexes `outDir` into `outDir/pagefind/`. Browsers load the index lazily when the search palette opens, so it never enters the main client bundle. `search: false` skips indexing and hides the search entry.

## Static hosting requirements

- **Serve over HTTP**: built asset references use page-relative URLs or base-prefixed root-absolute URLs, while internal page links use site-absolute paths (`/guide/...`, or `/<base>/guide/...` when `base` is set). Double-clicking HTML over `file://` shows static text, but browsers block module scripts and SPA navigation due to CORS.
- **Domain root and sub-path hosting both work**: deploying at `https://oaspress.dev/` needs no prefix handling; hosting under `https://example.com/oaspress/` takes `base: '/oaspress/'` (see "Deploying to a sub-path (`base`)" below) so every internal link and SEO output gets the prefix automatically.
- **Serve `404.html` with status 404**: unknown routes should return `404.html` with HTTP status `404` (built into `oaspress preview` and standard Nginx configs); `dev` returns the same structured 404 page for unknown routes too.

### Option 1: Built-in preview server

```bash
oaspress preview --port 4181 --host localhost
```

`preview` serves `outDir` directly: directory paths resolve to their `index.html`; missing page requests (no extension or `.html`) return `404.html` with HTTP `404` (missing static assets get plain-text 404).

### Option 2: Nginx

Use `outDir` as the server root:

```nginx
server {
    listen 80;
    server_name oaspress.dev;
    root /var/www/oaspress/dist;
    index index.html;

    location / {
        try_files $uri $uri/ =404;
    }

    error_page 404 /404.html;
    location = /404.html {
        internal;
    }
}
```

`$uri/` matches directories and `index index.html` resolves `<route>/index.html`; unknown paths hit `error_page 404` and return `404.html` with status 404.

### Option 3: GitHub Pages

1. **Build and publish `outDir`**: run `pnpm build` in GitHub Actions (or locally) and publish `outDir` (the example site outputs `docs/dist`) to GitHub Pages.
2. **Bind the custom domain `oaspress.dev`**: create `CNAME` inside `contentDir/public/` containing the bare domain on one line — it is copied into the root of the build output:

   ```text
   oaspress.dev
   ```

   Path mapping: `docs/public/CNAME` → `docs/dist/CNAME` after build.

   This repository already ships `docs/public/CNAME` (containing `oaspress.dev`), which is
   published with every Pages build; the other domain, `oaspress.com` (and
   `www.oaspress.com`), can be pointed at `https://oaspress.dev` with a 301 redirect rule
   configured at your DNS provider / Cloudflare (HTTPS redirects preserved).
3. **DNS and HTTPS**: point `oaspress.dev` A/AAAA records (or ALIAS/ANAME per GitHub's docs) to GitHub Pages at your registrar, then enable HTTPS in repository Pages settings. `.dev` domains require HTTPS.
4. **Verify**: check `/`, a nested guide route, `/en/guide/getting-started`, and a non-existent URL to confirm the custom 404 page renders with status 404.

## GitHub Actions deployment & release pipelines

The repository ships two release pipelines (`.github/workflows/`) that work out of the box:

### GitHub Pages deployment (`deploy-pages.yml`)

- **Triggers**: automatic on push to `main`; `workflow_dispatch` for manual runs.
- **Prerequisite**: repository Settings → Pages → Source must be set to **GitHub Actions** (otherwise the deploy step cannot land).
- **Custom domain**: set Custom domain to `oaspress.dev` under Settings → Pages (when Source is GitHub Actions, the Pages Custom domain setting is authoritative; `docs/public/CNAME` in this repository also contains `oaspress.dev` and ships in the artifact).
- **Main domain & default root path**: `docs/oaspress.config.ts` defaults to `siteUrl` `https://oaspress.dev` with `base` unset (root-path deployment), so no repository Variables are needed for the primary domain.
- **Sub-path deployment (only without a custom domain)**: for a default GitHub Pages project URL `https://<user>.github.io/<repo>/`, set repository Variables `OASPRESS_BASE` (e.g. `/oaspress/`) and `OASPRESS_SITE_URL` (origin root, e.g. `https://<user>.github.io`), or pass them via inputs on a manual run. Precedence: **manual inputs > repository Variables > config file defaults** (default `siteUrl` with no `base`).

### npm release (`release.yml`)

- **Auth & permissions**: the workflow declares `contents: read` + `id-token: write` (required for OIDC) and publishes with `npm` CLI inside the package directory on Node 24 (upgraded to `npm@latest` so npm >= 11.15.0 is available for `npm stage publish`).
- **Three manual modes (`workflow_dispatch` input `mode`)**:
  - `dry-run` (default): runs `npm pack --dry-run` only — no registry write (current package version is `0.1.3`);
  - `stage`: runs `npm stage publish` into Staged Packages (Secret `NPM_TOKEN` = granular access token **without** bypass 2FA, Packages read/write, or OIDC with stage permission). A maintainer reviews it under personal **Account Settings → Staged Packages** on npmjs.com and approves with 2FA. On the very first stage of a new package, the registry automatically publishes a public `0.0.0-stage` placeholder to reserve the package name; the `0.1.0` contents go public only after approval;
  - `oidc`: publishes directly via OIDC Trusted Publisher with `npm publish --access public` (tokenless, automatic provenance). Prerequisites: the package already exists on npm and its Settings → Trusted Publisher lists this GitHub repo (`openappsys/oaspress`) and workflow filename `release.yml` with `npm publish` allowed; a newly configured Trusted Publisher must complete its first successful publish within **2 days** to verify binding.
- **Tag release**: pushing a `v*` tag (e.g. `v0.1.0`) follows the same OIDC tokenless publish path as `oidc`.
- **Version consistency check**: the tag with the `v` prefix stripped must equal `packages/oaspress/package.json` `version`, otherwise the release is blocked.
- **Pre-publish gates**: package build, `typecheck`, Vitest unit tests, and the example site build (including dead-link checks) run automatically.

See the root `CHANGELOG.md` for the full delivery list of the first `0.1.0` release.

## Deploying to a sub-path (`base`)

**The primary domain is `oaspress.dev`, served at the root path** (`base` unset,
`siteUrl` = `https://oaspress.dev` — e.g. homepage `https://oaspress.dev/` and guide canonical
`https://oaspress.dev/guide/getting-started`).

Only when **not using a custom domain and mounting under a domain sub-path** (most
typically a default GitHub Pages project URL `https://<user>.github.io/<repo>/`, or a
subdirectory on your own server) do you configure `base`:

```ts
export default {
  // GitHub Pages project URL fallback without a custom domain (remove base for primary domain oaspress.dev)
  // siteUrl carries protocol + domain root only; the path prefix lives in base
  siteUrl: 'https://<user>.github.io',
  base: '/oaspress/',
  // ...
} satisfies DocsConfig
```

- **Flat artifacts**: `build` output stays flat inside `outDir`
  (`dist/index.html`, `dist/guide/a/index.html` — no extra base directory inside
  the artifacts). Publish the **whole output directory** to the gh-pages branch /
  Actions artifact and the site maps to
  `https://<user>.github.io/oaspress/` with no double nesting.
- **Every outbound URL is prefixed automatically**: top-bar / sidebar / pager /
  breadcrumb links, client scripts and CSS, the search index entry, canonical /
  og:url / sitemap / robots / llms / markdown mirror alternates all carry the
  `/oaspress/` prefix (canonical =
  `https://<user>.github.io/oaspress/guide/a`); SPA navigation, language and
  version switching, search jumps, and lazy-loaded components all work closed-loop
  under the sub-path.
- **Local verification**: `oaspress preview` and `oaspress dev` both honor
  `base` — `/` and `/oaspress` (no trailing slash) 302 to `/oaspress/`, and page
  requests outside the base are redirected back; build once and open
  `http://localhost:4181/oaspress/` to verify.
- **Markdown body links**: root-absolute in-site links and image `src` in
  markdown bodies get the base automatically from the build-time render rules —
  write them the usual root-path way; external links, protocol-relative `//`,
  relative paths, and `#hash` anchors pass through unchanged. Custom `.html`
  pages are emitted as-is — write relative paths or prefix in-site references
  yourself.
- **Custom domain**: a custom domain serves from the root, so leave `base` unset
  (see the CNAME steps above).

## Server-side live deployment (`serve`)

Beyond static hosting, oaspress ships a production-grade live deployment server (long-running Node process):

```bash
oaspress serve [--config <path>] [--port <n>] [--host <addr>] [--log-format <pretty|json>]   # default port 4182
```

- **Full build at startup**: the exact same pipeline as `oaspress build` (client assets / Pagefind index / llms / sitemap / 404 / 500 all land on disk), then artifacts are served statically (supports the `config.base` sub-path, same semantics as preview);
- **Live content updates**: watches the content directory recursively (including `versions` local-version directories); changes are debounced 200ms and rebuilt in full (site-wide, seconds) — no manual rebuild/re-upload. Each rebuild goes into an isolated staging directory and the service root is **swapped atomically** on success; a failed refresh keeps serving the previous generation (old stagings are deleted only after their in-flight streams finish, so slow clients are never truncated);
- **Failures never interrupt service**: rebuild-time errors (e.g. a temporary dead link) keep the previous artifacts serving; the error is printed to the terminal;
- **Config changes need a restart**: edit `oaspress.config.ts`, then restart the process (only `dev` hot-reloads config);
- **Caching & compression semantics**: HTML is always served `Cache-Control: no-cache`; hashed `/assets/*` get long-lived immutable caching, `/pagefind/*` short caching; br/gzip precompressed sidecars are built in (negotiated and served per `Accept-Encoding`) — for heavy traffic a CDN / reverse proxy in front is still recommended;
- **Graceful shutdown built in**: SIGINT / SIGTERM → wait for in-flight refreshes, close idle connections, clean up staging.

### Observability & operations (v0.1.3)

- **`/healthz` health check**: `GET /healthz` (HEAD supported; never moves under `base`) returns 200 JSON — `{ ok, name, version, uptimeSec, generation, lastRefresh: { ok, at, durationMs?, error? } }`. Alive means 200 (K8s liveness works out of the box); a failed content refresh still returns 200 (the server keeps serving the previous generation) — judge readiness by the `lastRefresh` field;
- **Structured logging**: `--log-format json` (or the `OASPRESS_LOG_FORMAT` env var) emits single-line JSON (`{ time, level, msg, ... }`; per-request access logs carry `method / path / status / durationMs`) ready for Loki / ClickHouse; the default `pretty` format is a human-readable single line; stdout is the pure-JSON contract channel while startup-time config normalization warnings and other diagnostics go to stderr (structured-logging convention, kept out of the log stream);
- **Custom 500 page**: place a `500.md` (title + body) at the content root and `serve` returns it on render failures (the build also writes `500.html` as the static-hosting fallback); without one, the built-in self-contained error page is served;
- **Testing**: the serve core (real build pipeline + recursive watching + socket) is covered by Windows CI unit tests, and full-site serve e2e (`tests/e2e/serve.spec.ts` + `serve-observability.spec.ts`) runs in the standard Playwright suite.

Typical use: an intranet knowledge base whose content updates frequently without a CI release flow — `CMD ["oaspress", "serve", "--host", "0.0.0.0"]` in Docker is a docs service where edits go live on their own. Static hosting remains the zero-ops first choice; the two forms coexist (edit live with serve, then finalize and distribute via build).

## Dev vs build/preview differences

| Aspect | `oaspress dev` | `oaspress build` + `preview` |
| --- | --- | --- |
| Page HTML | Rendered on demand per request | Pre-rendered static `index.html` files |
| Client scripts | Served by Vite dev server as the `virtual:oaspress-client` entry module (built-in runtime, or site-provided `assets/client.ts`) | Content-hashed static JS files (split per component; dynamically imported chunks load on first use) |
| First-frame CSS | `/docs.css` composed in order (`@oas-ui/theme` tokens → optional `fallback`/`skins`/`glass` layers → built-in baseline styles → optional `assets/site.css`) | Stylesheet extracted by Vite from the entry module's CSS imports (same order) |
| Content hot reload | `.md` / `.html` edits swap content, TOC, pager, and SEO **in place, preserving scroll position** | Static preview of fixed build output |
| Site stylesheet edits | `assets/site.css` changes trigger a full page reload | Takes effect after rebuild |
| Search | Lightweight background index at startup, debounced rebuild on edits ("preparing" message until ready) | Official Pagefind index built at build time |
| `llms` / `sitemap` / `.md` mirrors | Generated dynamically per request | Written as static files in `outDir` |
| `plugins` lifecycle hooks | `transformHead` / `transformHtml` apply live per page; **`buildEnd` never fires** | `transformHead` / `transformHtml` run per page at build time (`transformHtml` before files are written and before the dead-link check); `buildEnd` runs once after the dead-link check passes |

How config and highlighting updates apply in `dev`:

- **Config edits apply automatically (in-process close + recreate)**: editing `oaspress.config.ts` (or a local file it imports) is reloaded via `loadConfigFromFile`; on success the old server closes and a fresh server is created with the new config. Sidebar, `nav`, layout, spacing, `contentDir`, and `host` all apply without manually restarting the process (CLI `--host` wins; if a changed `host` makes the current browser URL unreachable, open the new URL printed in the terminal). Highlight languages are also rebuilt for the new server.
- **Broken config never crashes or reloads dev**: if reloading fails, the running server and open page are left untouched and a terminal warning is printed; fixing and saving recovers automatically.
- **No config setting needs a manual process restart in dev**: every config field applies via the close-and-recreate cycle (`preview` serves fixed build output and requires a rebuild + preview restart after config changes).
- **New highlight languages in content files also apply without a restart**: before pushing a content hot reload, dev detects fence languages newly introduced by the changed files, loads them dynamically (`loadLanguage`), and only then pushes the update — pages render highlighted immediately (languages that previously fell back to plain text get colorized right away). Languages outside Shiki's bundled list keep the plain-text fallback without errors. Dev hot-reload code (`import.meta.hot`) is statically eliminated from production bundles.

### Content hot reload behavior details

In `dev`, markdown / custom HTML content changes do **not** trigger a full page reload. The mechanics:

- The dev watcher coalesces content changes (120ms) and pushes them to the browser via the `oaspress:content-changed` Vite HMR custom event (listened for with `import.meta.hot`, dev-only; the code is statically eliminated from build output);
- The client re-fetches the current route (with a cache-bust query string) and swaps the content area / TOC / pager / shell strings **in place** — no scrolling, no focus moves, no history writes; the reading position is fully preserved. Inline scripts and page-level module scripts in the content re-run as usual (in-page counters and similar state reset);
- If the current route no longer exists (file deleted) or the fetch fails → falls back to a full page reload;
- Site stylesheet (`assets/site.css`) changes still trigger a full page reload;
- TOC / sidebar active state / title / head SEO metadata are synced along with the hot update (reusing the same replacement logic as SPA navigation).

## LAN access (`host` / `--host`)

`dev` and `preview` listen on the local loopback only by default (a safe default): both bind the literal `'127.0.0.1'` by default (`dev` and `preview` share the same behavior; an explicit `'localhost'` is normalized to `'127.0.0.1'` as well — the bind address never depends on how the OS resolves `localhost`, removing the uncertainty of environments that resolve `localhost` to the IPv6 loopback `::1`; the URL printed in the terminal still shows `localhost`, and browsers fall back across loopback addresses automatically). Other machines or phones using your machine's LAN IP (e.g. `http://<your-LAN-IP>:4180/`) cannot connect — because that address is not within the listening range, not a firewall or routing problem (see the table below).

Two ways to enable (CLI wins over config):

```bash
# Option 1: config file (oaspress.config.ts)
export default {
  // ...
  host: '0.0.0.0', // listen on all interfaces, LAN-reachable; remove this line for loopback-only default
}

# Option 2: CLI (temporary override)
oaspress dev --port 4180 --host 0.0.0.0
oaspress dev --port 4180 --host          # bare --host equals 0.0.0.0
oaspress preview --port 4181 --host 0.0.0.0
```

- `'0.0.0.0'` (or `'::'`) is a wildcard listen: `dev` additionally prints Vite's Local + Network address list (including `Network: http://<your-LAN-IP>:4180/`), and `preview` prints your machine's LAN IPv4 address as a hint; you can also bind a specific IP (e.g. `'127.0.0.1'`) to that interface only.
- **Changing `host` in dev rebuilds the listener**: editing `host` in the config file in dev automatically closes the old server and recreates it on the new bind address (an explicit CLI `--host` always wins); if the changed bind address makes the original browser URL unreachable, open the latest address printed in the terminal. `preview` requires a restart after config changes, and config affecting the build also requires a fresh `build` first.
- **A listen failure keeps the old server**: if a hot reload writes a `host` that cannot be listened on (e.g. a mistyped address), dev rolls back to the previous working config and keeps serving (the terminal prints a rollback warning); after you fix and save, hot reload picks it up automatically. At startup, an occupied port or an invalid `host` produces a friendly error message with remediation hints and a non-zero exit code.
- When other machines cannot connect, besides confirming `host` is opened, check the **OS firewall** allows inbound connections on the corresponding port (e.g. 4180 / 4181).
- Loopback-only by default: with no `host` and no `--host`, both `dev` and `preview` bind `'127.0.0.1'` (an explicit `'localhost'` is normalized to `'127.0.0.1'` as well).

Bind address vs reachable addresses (explicit values):

| Bind address (`host`) | `http://localhost:<p>/` | `http://127.0.0.1:<p>/` | `http://<your-LAN-IP>:<p>/` |
| --- | --- | --- | --- |
| Default (normalized `'127.0.0.1'`, same for dev / preview) | Reachable (browsers fall back across loopback resolutions) | Reachable | Unreachable |
| Explicit `'localhost'` (normalized to `'127.0.0.1'`) | Reachable | Reachable | Unreachable |
| `'127.0.0.1'` | Depends on how `localhost` resolves (unreachable when it resolves to `::1`) | Reachable | Unreachable |
| `'0.0.0.0'` / `'::'` | Reachable | Reachable | Reachable |

## Pre-launch checklist

1. `siteUrl` points to your real production domain (this example site uses `https://oaspress.dev`).
2. Every link in `nav` and each locale's `sidebar` targets a page that actually exists (no cross-locale dead links).
3. **Build-time dead-link check** (on by default) scans all rendered `<a href>` after the build output is written; a dead link fails the `build` with a per-link list of source page, href, and reason — running `oaspress build` in CI catches broken links before they ship. Multi-language sites should give each locale a sidebar whose links all exist; use `ignoreDeadLinks` for precise exemptions when truly needed (avoid `true`, which skips the check entirely).
4. Run a fresh `build` and check home, nested guide pages, translated pages, custom pages, and an unknown route with `preview`.
5. Switch theme through light / dark / auto and switch languages to verify routing and sidebar active states.
6. Confirm `/sitemap.xml`, `/robots.txt`, `/llms.txt`, and a page's `.md` mirror respond correctly.
7. In this repository's template, run `pnpm test:a11y` to scan the built pages in a real browser against WCAG 2.x A/AA.
