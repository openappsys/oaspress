---
title: Getting started
description: Install oaspress, prepare the shell template and dependencies, write your first config, and run dev / build / preview
---

# Getting started

oaspress is a native, framework-agnostic content site framework for documentation, blogs, and API references: you write Markdown (or plain HTML pages) plus an `oaspress.config.ts`, and the build emits static HTML, CSS, and small native module scripts. The shell uses oas-ui Web Components, with **zero front-end framework runtime** and no Markdown parser or syntax highlighter shipped to the browser.

## Requirements

- **Node.js `^22.18.0 || ^24.0.0 || >=26.0.0`** (Node 22 / 24 LTS lines and 26+ are supported; config files are bundled and executed via Vite `loadConfigFromFile`, no manual precompile step).
- **pnpm `>= 12`** (other package managers work too; examples in this repository use pnpm workspaces).

::: tip Standard TypeScript and local module imports supported
`oaspress.config.ts` is bundled by Vite's official config loader before execution, so type annotations, `import type`, `satisfies DocsConfig`, and local relative module imports all work. In `dev`, editing the config file or any local file it imports automatically reloads and refreshes the page.
:::

## Dependencies and versions

| Package | Purpose | Version notes |
| --- | --- | --- |
| `oaspress` | Framework package (npm name; the CLI command is still `oaspress`) | Currently `0.1.3`; exports `DocsConfig` types and programmatic APIs |
| `@oas-ui/ui` | Shell and page Web Components | The sidebar uses `oas-sidenav`, which needs a version containing it (first published in **`2.7.3`**) |
| `@oas-ui/theme` | Design token theme CSS (light / dark variables) | Matching generation (`dev` resolves theme CSS and optional skin layers from here) |
| `@oas-ui/icons` | Built-in icon registry (sidebar icons, top-bar icons) | Matching generation |
| `@oas-ui/i18n` | Locale sync for oas-ui built-in component strings | Used by the framework client runtime for search palette and built-in component string language sync |
| `typescript` | Type checking (`tsc --noEmit`) | Peer `>= 5.6` (optional but recommended) |


## Option A: Scaffold with `init` (recommended)

The framework CLI ships a non-interactive scaffold that generates a complete site skeleton with zero client files (the client runtime and baseline styles ship inside `oaspress`; the generated site contains no `assets/client.ts` / `assets/site.css`):

```bash
pnpm dlx oaspress init my-docs --title My Docs
cd my-docs
pnpm install
pnpm dev        # http://localhost:4180
```

Alternatively install the CLI globally and use the bare `oaspress` command throughout:

```bash
pnpm i -g oaspress
oaspress init my-docs --title "My Docs"
cd my-docs
pnpm install
pnpm dev        # http://localhost:4180
```

- `dir` defaults to the current directory; `--title` defaults to the target directory name;
- `--force` is required to overwrite existing same-named target files (without it, all target paths are checked up front and any conflict aborts the run before writing anything);
- generated dependency versions derive from the framework package's own version and `peerDependencies`;
- to customize styling, add an `assets/site.css` plain-CSS override (see the package README).

## Option B: Start from the repository template

You can also copy this repository's `docs/` directory as your site directory (the npm package provides the build, config, CLI, and server engine; the shell client runtime and baseline styles ship inside the package, so the site side copies no client files).

Clone this repository (or copy the repository's `docs/` directory as your site directory). Layout:

```text
my-docs/
├── oaspress.config.ts      # Site config (default-exports DocsConfig)
├── package.json            # Dependencies and dev / build / preview scripts
├── tsconfig.json           # Type-checks config and assets/*.ts
├── public/                 # Static files (favicon, og:image, CNAME; copied verbatim)
│   ├── favicon.svg
│   └── og-image.jpg
├── index.md                # Home page (route /)
├── guide/                  # Guide pages (guide/xxx.md → /guide/xxx)
├── custom-page.html        # Custom native HTML page (route /custom-page)
├── en/                     # Non-root locale directory (en/index.md → /en)
│   ├── index.md
│   └── guide/
└── assets/                 # Optional: site-level client files (resolved from contentDir)
    ├── site.css            # Optional: style overrides (loaded after the built-in baseline)
    ├── client.ts           # Optional: advanced custom client entry (default uses the built-in runtime)
    └── scripts/            # Optional: page-level module scripts referenced by src
```

Minimal `package.json` scripts:

```json
{
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "oaspress dev",
    "build": "oaspress build",
    "preview": "oaspress preview",
    "typecheck": "tsc --noEmit"
  }
}
```

Inside this repository, run:

```bash
pnpm install
pnpm build      # Builds packages/oaspress and the example site into docs/dist
pnpm dev        # Dev server at http://localhost:4180
pnpm preview    # Preview built output at http://localhost:4181
```

## Option C: Add the npm package to an existing project

If your content already lives in another repository, just install the package plus peer dependencies — the client runtime and baseline styles ship inside `oaspress`, so writing `.md` / `.html` files under `contentDir` is enough:

```bash
pnpm add -D oaspress typescript
pnpm add @oas-ui/ui @oas-ui/theme @oas-ui/icons @oas-ui/i18n
```

Then do two things:

1. **Create your content directory (`contentDir`)**: put `index.md` and guide subdirectories in it. The framework automatically loads its built-in client runtime (on-demand component registration, SPA router, search, theme switching) and baseline styles. Make sure `@oas-ui/theme` resolves from the `package.json` location of the content directory (the dev server resolves theme CSS relative to it).
2. **Write `oaspress.config.ts` and pass `--config` if needed**: if the config sits at the project root while content lives in `docs/`, set `contentDir: 'docs'`. Both `contentDir` and `outDir` are resolved relative to the **directory containing the config file**, not the shell's working directory.

::: tip Optional overrides and custom entry
- **Style overrides**: put an optional `assets/site.css` — it loads after the built-in baseline styles, plain CSS overrides (custom properties / selector overrides), no framework files to copy.
- **Advanced custom client entry**: put an optional `assets/client.ts` — it takes over client JS bootstrap and can compose with the built-in bootstrap (baseline styles and `assets/site.css` are still loaded automatically):

  ```ts
  import { bootDocsClient } from 'oaspress/client'

  await bootDocsClient()
  // Register your own extensions here (custom elements, event listeners, …)
  ```

  When this file exists, the framework stops calling `bootDocsClient()` implicitly (baseline styles are still provided via `/docs.css` and the build stylesheet, so the page never renders unstyled).
:::

### On-demand loading of content components

The built-in client runtime loads content components **on demand based on what the DOM actually contains** (`oas-alert` / `oas-collapsible` / `oas-tabs` / `oas-code` / `oas-button` / `oas-dropdown` / `oas-select` and more), and does the same when SPA navigation lands on a new page — just write `<oas-*>` tags in your content, no manual registration list to maintain. Shell first-paint essentials (`oas-app-bar` / `oas-sidenav` / `oas-anchor` / `oas-breadcrumb`) load statically with the runtime for a jitter-free first frame.

::: tip Barrel-import build guard
At build time, a site-provided `assets/client.ts` (when present) and all page-level module scripts are checked for exact imports of `'@oas-ui/ui'` (the full entry string). Hits fail the build with a message asking for subpath imports. Only sites that intentionally register the entire library (such as a component library's own docs) should set `allowBarrelImport: true`.
:::

## Minimal configuration

`oaspress.config.ts` must default-export an object containing a `sidebar` array:

```ts
import type { DocsConfig } from 'oaspress'

export default {
  title: 'My Docs',
  description: 'Documentation built with oaspress',
  lang: 'en',
  siteUrl: 'https://oaspress.dev',
  nav: [
    { text: 'Home', link: '/' },
    { text: 'Getting started', link: '/guide/getting-started' },
  ],
  sidebar: [
    {
      text: 'Guide',
      items: [
        { text: 'Introduction', link: '/' },
        { text: 'Getting started', link: '/guide/getting-started' },
      ],
    },
  ],
  footer: {
    text: 'Built with oaspress',
    links: [{ text: 'Getting started', link: '/guide/getting-started' }],
  },
} satisfies DocsConfig
```

## CLI reference

The `oaspress` binary (linked into `node_modules/.bin/oaspress`) provides four subcommands:

```bash
oaspress dev     [--config <path>] [--port <n>] [--host <addr>]
oaspress build   [--config <path>]
oaspress serve   [--config <path>] [--port <n>] [--host <addr>] [--log-format <pretty|json>]
oaspress preview [--config <path>] [--port <n>] [--host <addr>]
```

| Option | Commands | Default and behavior |
| --- | --- | --- |
| `--config <path>` | All four | Config file path; defaults to `oaspress.config.ts` in the current working directory |
| `--port <n>` | `dev` / `serve` / `preview` | Integer `1`–`65535` (invalid ports throw); default `4180` for `dev`, `4182` for `serve`, `4181` for `preview` |
| `--host <addr>` | `dev` / `serve` / `preview` | Bind address, binds `127.0.0.1` by default (same semantics for `dev` / `serve` / `preview`; an explicit `'localhost'` is normalized to `127.0.0.1`); **bare `--host` (no value, or followed by another `--option`) is equivalent to `--host 0.0.0.0`** |
| `--log-format <pretty\|json>` | `serve` only | Log format: `json` emits single-line structured JSON (every stdout line parses — ready for Loki / ClickHouse); the `OASPRESS_LOG_FORMAT` env var works the same way |
| `--help` / `-h` | Global | Prints usage when passed as the first argument |
| `--version` / `-v` | Global | Prints the package version (e.g. `0.1.3`) and exits; like `--help`, passed as the first argument |

Unknown commands and unknown options fail fast with a non-zero exit code (listing the available commands/options plus a `--help` hint) instead of being silently ignored — `oaspress foobar` and `oaspress dev --nope` both exit immediately; `build` does not accept `--port` / `--host`.

CLI `--port` and `--host` override the config `host` value, and `build` does not use ports. On a LAN or phone, use `host: '0.0.0.0'` or `--host` and make sure the OS firewall allows inbound TCP connections on that port (use documentation ranges like `192.0.2.10` when testing address examples).

## Files to routes

Content scanning collects only `.md` and `.html` files and skips `node_modules`, `.git`, `dist`, and `public`, plus underscore-prefixed and dot directories (internal drafts stay out of pages / sitemap / llms / search entirely). A trailing `index` segment is stripped:

| File in content directory | Route | Built HTML file |
| --- | --- | --- |
| `index.md` | `/` | `<outDir>/index.html` |
| `guide/getting-started.md` | `/guide/getting-started` | `<outDir>/guide/getting-started/index.html` |
| `guide/index.md` | `/guide` | `<outDir>/guide/index.html` |
| `custom-page.html` | `/custom-page` | `<outDir>/custom-page/index.html` |
| `en/index.md` (with `locales.en`) | `/en` | `<outDir>/en/index.html` |
| `en/guide/getting-started.md` | `/en/guide/getting-started` | `<outDir>/en/guide/getting-started/index.html` |

In `sidebar` and `nav`, write the route from the middle column (no `.md` suffix). Locale prefixes are added automatically for non-root locales in config links.

## Development and testing in this repository (contributor view)

The following is for contributors changing the framework's code inside this repository; readers who only build sites with oaspress can skip this section.

Three test layers:

- **`pnpm test:unit`**: Vitest pure-function unit tests (`tests/unit/`, Node environment, millisecond-scale) covering config normalization / frontmatter and the markdown pipeline / SEO output / slugs and locale strings / multi-version routing / plugin hooks / dead-link scanning / scaffolding, and more;
- **`pnpm test:e2e`**: Playwright Test (configured at the repository root `playwright.config.ts`): the `webServer` automatically "builds the example site + starts preview", the `tests/e2e/*.spec.ts` suites run with suite-level parallelism, and CI retries failures once; run a single suite with `pnpm test:e2e -- tests/e2e/<name>`;
- **`pnpm test:firefox`**: cross-browser smoke sampling on Firefox (about 19 assertions covering shell enhancement / SPA navigation / search highlighting / theme switching / the mobile drawer / a clean console, and more). Requires `playwright install firefox` on your machine first; it is not part of the default `test` — it runs via this command and a dedicated CI job.

The main `test:*` subcommands map one-to-one onto specs under `tests/e2e/` and can run standalone: `test:hot` (dev hot reload), `test:config-reload` (config hot reload), `test:markdown` (markdown extension syntax), `test:page-meta` (page metadata), `test:dead-links` (dead links), `test:i18n` (multi-locale), `test:plugins` (lifecycle plugins), `test:versions` (multi-version), `test:pack` (npm pack install smoke), `test:node-compat` (Node compatibility), `test:perf` (performance budget), `test:image` (image preview), `test:host` (host binding), `test:a11y` (the accessibility gate, see [Accessibility](/en/guide/accessibility)), and more.

CI (`.github/workflows/ci.yml`) has 4 jobs:

| Job | Environment | Content |
| --- | --- | --- |
| `verify` | Ubuntu · Node 26.x | Full pass (build + typecheck + unit + the full Playwright e2e suite, including the axe accessibility gate) |
| `windows-verify` | Windows Server · Node 24.x | Same full pass as `verify` (end-to-end Windows platform coverage) |
| `firefox-smoke` | Ubuntu · Node 24.x | Firefox cross-browser smoke sampling (`pnpm test:firefox`) |
| `node-compat` | Ubuntu · Node 22.18 / 24.21 | Node LTS line compatibility smoke (no browser dependency) |

Repository layout (`packages/oaspress/` is the framework package, npm name `oaspress`):

```text
packages/oaspress/
  src/cli.ts         CLI entry (dev / build / serve / preview)
  src/config.ts      Loads oaspress.config.ts (bundled and executed via Vite loadConfigFromFile)
  src/markdown.ts    markdown-it + container plugins + heading anchors + Shiki build-time highlighting
  src/toc.ts         Heading slugs and deduplication
  src/layout.ts      HTML template (shell components + JSON attribute props)
  src/ssg.ts         Scan content → render → Vite client assets → write dist
  src/dev.ts         Vite dev server + markdown route middleware
  src/preview.ts     Built-in static preview server
  src/serve.ts       Production live deployment server (full build at startup + watch + atomic swap)
  src/client/        In-package client runtime, distributed via the exports subpath oaspress/client
  src/styles/base.css In-package baseline styles, distributed as ./styles.css after build
docs/                Self-hosted example site and framework guide site (this directory)
```


## Next steps

- Read [Configuration reference](/en/guide/configuration) for every `DocsConfig` field, spacing, shell layouts, and locales.
- Read [Writing pages](/en/guide/authoring) for frontmatter, containers, code block syntax, and page scripts.
- Read [Build & deployment](/en/guide/deployment) for the output layout, SEO files, and static hosting recipes.
- Read [i18n & RTL](/en/guide/i18n) and [Site search](/en/guide/search) for multi-locale routing, UI strings, and full-text search.
- Read [Non-goals & roadmap](/en/guide/roadmap) for current non-goals, known limitations, and upcoming directions.
- Open the [custom page](/en/custom-page) to see a native HTML page and page-level module scripts in action.
