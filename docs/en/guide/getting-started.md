---
title: Getting started
description: Install oaspress, prepare the shell template and dependencies, write your first config, and run dev / build / preview
---

# Getting started

oaspress is a native, framework-agnostic documentation site framework: you write Markdown (or plain HTML pages) plus an `oaspress.config.ts`, and the build emits static HTML, CSS, and small native module scripts. The shell uses oas-ui Web Components, with **zero front-end framework runtime** and no Markdown parser or syntax highlighter shipped to the browser.

## Requirements

- **Node.js `>= 26`** (config files are bundled and executed via Vite `loadConfigFromFile`, no manual precompile step).
- **pnpm `>= 12`** (other package managers work too; examples in this repository use pnpm workspaces).

::: tip Standard TypeScript and local module imports supported
`oaspress.config.ts` is bundled by Vite's official config loader before execution, so type annotations, `import type`, `satisfies DocsConfig`, and local relative module imports all work. In `dev`, editing the config file or any local file it imports automatically reloads and refreshes the page.
:::

## Dependencies and versions

| Package | Purpose | Version notes |
| --- | --- | --- |
| `oaspress` | Framework package (npm name; the CLI command is still `oaspress`) | Currently `0.1.0`; exports `DocsConfig` types and programmatic APIs |
| `@oas-ui/ui` | Shell and page Web Components | The sidebar uses `oas-sidenav`, which needs a version containing it (first published in **`2.7.3`**) |
| `@oas-ui/theme` | Design token theme CSS (light / dark variables) | Matching generation (`dev` resolves theme CSS and optional skin layers from here) |
| `@oas-ui/icons` | Built-in icon registry (sidebar icons, top-bar icons) | Matching generation |
| `@oas-ui/i18n` | Locale sync for oas-ui built-in component strings | Required by the template's `assets/search.ts` (`@oas-ui/i18n/registry`) |
| `typescript` | Type checking (`tsc --noEmit`) | Peer `>= 5.6` (optional but recommended) |


## Option A: Start from the repository template (recommended today)

`oaspress` currently keeps the shell stylesheet and client bootstrap scripts as template files under `assets/` inside the content directory (the npm package provides the build, config, CLI, and server engine). **Copying the template's `assets/` is the fastest way to get a complete working shell** without writing shell interactions by hand.

Clone this repository (or copy the repository's `docs/` directory as your site directory). Layout:

```text
my-docs/
├── oaspress.config.ts      # Site config (default-exports DocsConfig)
├── package.json            # Dependencies and dev / build / preview scripts
├── tsconfig.json           # Type-checks config and assets/*.ts
├── public/                 # Static files (favicon, og:image, CNAME; copied verbatim)
│   ├── favicon.svg
│   └── og-image.png
├── index.md                # Home page (route /)
├── guide/                  # Guide pages (guide/xxx.md → /guide/xxx)
├── components/
│   └── demo.md             # /components/demo
├── custom-page.html        # Custom native HTML page (route /custom-page)
├── en/                     # Non-root locale directory (en/index.md → /en)
│   ├── index.md
│   └── guide/
└── assets/                 # Site client entry and shell assets (resolved from contentDir)
    ├── client.ts           # Client entry (fixed path assets/client.ts)
    ├── site.css            # Shell layout, typography, code blocks, token styling
    ├── router.ts           # SPA router, head/shell sync, page-swap events
    ├── search.ts           # Search palette, Pagefind loading, i18n string sync
    ├── demo-element.ts     # Optional: <oaspress-demo> element definition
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

## Option B: Add the npm package to an existing project

If your content already lives in another repository, install the package plus peer dependencies and copy the shell client assets into your content directory:

```bash
pnpm add -D oaspress typescript
pnpm add @oas-ui/ui @oas-ui/theme @oas-ui/icons @oas-ui/i18n
```

Then do three things:

1. **Create your content directory (`contentDir`)**: put `index.md` and guide subdirectories in it.
2. **Copy shell client assets to `contentDir/assets/`**: from this repository's `docs/assets/`, copy `client.ts`, `router.ts`, `search.ts`, and `site.css` (plus `demo-element.ts` if you want demo blocks) into `assets/` under your content directory. Make sure `@oas-ui/theme` resolves from the `package.json` location of the content directory (the dev server resolves theme CSS relative to it).
3. **Write `oaspress.config.ts` and pass `--config` if needed**: if the config sits at the project root while content lives in `docs/`, set `contentDir: 'docs'`. Both `contentDir` and `outDir` are resolved relative to the **directory containing the config file**, not the shell's working directory.

::: danger Do not omit `assets/client.ts` or `assets/site.css`
- The build always reads `<contentDir>/assets/client.ts` as Vite's client entry. Missing entry errors fail the Vite build (or report a missing client entry in the manifest).
- Keep the `@oas-ui/theme` and `./site.css` imports and the shell component imports from the template in `client.ts`. Markdown containers (`oas-alert`, `oas-collapsible`) also rely on components registered in `client.ts` — remove those imports and container tags render as un-upgraded custom elements.
- **Current boundary**: `oaspress` on npm does not yet bundle `site.css` / `client.ts` starter files; after `pnpm add` you still copy them from this repository's template. A built-in template or scaffold command will remove that manual step later.
:::

### Registering extra components for your content

At the top of `assets/client.ts`, import components by subpath to keep the client bundle small:

```ts
import '@oas-ui/icons/register'        // Built-in icons (sidebar icons, top-bar icons)
import '@oas-ui/ui/feedback/alert'     // ::: tip / warning containers
import '@oas-ui/ui/data/collapsible'   // ::: details container
import '@oas-ui/ui/basic/button'       // Buttons in content examples
import '@oas-ui/ui/form/input'         // Any other component your pages use
import '@oas-ui/theme'                 // Theme tokens
import './site.css'                    // Shell and typography styles
```

::: tip Barrel-import build guard
At build time, `assets/client.ts` and all page-level module scripts are checked for exact imports of `'@oas-ui/ui'` (the full entry string). Hits fail the build with a message asking for subpath imports. Only sites that intentionally register the entire library (such as a component library's own docs) should set `allowBarrelImport: true`.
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

The `oaspress` binary (linked into `node_modules/.bin/oaspress`) provides three subcommands:

```bash
oaspress dev     [--config <path>] [--port <n>] [--host <addr>]
oaspress build   [--config <path>]
oaspress preview [--config <path>] [--port <n>] [--host <addr>]
```

| Option | Commands | Default and behavior |
| --- | --- | --- |
| `--config <path>` | All three | Config file path; defaults to `oaspress.config.ts` in the current working directory |
| `--port <n>` | `dev` / `preview` | Integer `1`–`65535` (invalid ports throw); default `4180` for `dev`, `4181` for `preview` |
| `--host <addr>` | `dev` / `preview` | Default `'localhost'` (loopback only); **bare `--host` (no value, or followed by another `--option`) is equivalent to `--host 0.0.0.0`** |
| `--help` / `-h` | Global | Prints usage when passed as the first argument |

CLI `--port` and `--host` override the config `host` value. On a LAN or phone, use `host: '0.0.0.0'` or `--host` and make sure the OS firewall allows inbound TCP connections on that port (use documentation ranges like `192.0.2.10` when testing address examples).

## Files to routes

Content scanning collects only `.md` and `.html` files and skips `node_modules`, `.git`, `dist`, and `public`. A trailing `index` segment is stripped:

| File in content directory | Route | Built HTML file |
| --- | --- | --- |
| `index.md` | `/` | `<outDir>/index.html` |
| `guide/getting-started.md` | `/guide/getting-started` | `<outDir>/guide/getting-started/index.html` |
| `guide/index.md` | `/guide` | `<outDir>/guide/index.html` |
| `custom-page.html` | `/custom-page` | `<outDir>/custom-page/index.html` |
| `en/index.md` (with `locales.en`) | `/en` | `<outDir>/en/index.html` |
| `en/guide/getting-started.md` | `/en/guide/getting-started` | `<outDir>/en/guide/getting-started/index.html` |

In `sidebar` and `nav`, write the route from the middle column (no `.md` suffix). Locale prefixes are added automatically for non-root locales in config links.

## Next steps

- Read [Configuration reference](/en/guide/configuration) for every `DocsConfig` field, spacing, shell layouts, and locales.
- Read [Writing pages](/en/guide/authoring) for frontmatter, containers, code block syntax, component demos, and page scripts.
- Read [Build & deployment](/en/guide/deployment) for the output layout, SEO files, and static hosting recipes.
- Open the [component demo](/en/components/demo) for live highlighter, container, and oas-ui component examples.
