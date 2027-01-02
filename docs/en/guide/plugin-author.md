---
title: Write your first plugin
description: "The OaspressPlugin contract in full: five content hooks and three lifecycle hooks, a five-minute inline plugin, packaging as an npm package, four advanced patterns, and author notes"
---

# Write your first plugin

Plugins are oaspress's single extension contract: a plain object carrying an optional `name` and several optional hook functions, wired in through the site config's `plugins` array. The official diagram and math capabilities ([Diagrams & Math](/en/guide/diagrams-math)) are themselves four plugin packages. This page walks you through writing your own plugin from scratch: get it running inline first, then package and publish it, and finally go over four advanced hook patterns and author notes.

If you are unsure whether to use `markdown.config` or `plugins`, read "Choosing an extension mechanism" in the [configuration reference](/en/guide/configuration) first: lightweight cases that only touch markdown rendering belong in `markdown.config` (an in-config hook, site-managed); cross-hook capability composition (content + client scripts + head + assets) or anything you want to publish as an npm package goes through `plugins`.

## What is a plugin

`OaspressPlugin` is a TypeScript interface (`import type { OaspressPlugin } from 'oaspress'`) with every member optional — a plugin is just a plain object with an optional `name` and optional hook functions. The eight hooks come in two groups:

**Content-capability hooks (five):**

| Hook | Signature | What it does |
| --- | --- | --- |
| `markdownIt` | `(md: MarkdownIt) => void` | Extends markdown rendering: register markdown-it plugins, override render rules, mark `state.env`. Runs after the site's `markdown.config` |
| `clientScripts` | `string[]` | Client scripts merged into the site's client bundle (order-preserving, deduplicated), loaded before the site entry |
| `head` | `HeadTag[]` | Site-wide static head tags, injected on every page |
| `pageHead` | `(env) => HeadTag[] \| null` | Per-need head: called with the page's env; returning `null` / `undefined` / a non-array skips injection on that page |
| `publicAssets` | `{ from, to }[]` | Static asset directories: copied wholesale to the output root's `to` at build time, served by middleware at the same path in dev |

**Lifecycle hooks (three):**

| Hook | Signature | What it does |
| --- | --- | --- |
| `transformHead` | `(ctx) => HeadTag[] \| void` (async-capable) | Final per-page head adjustment, after `pageHead` and before page-level frontmatter `head` |
| `transformHtml` | `(html, ctx) => string \| void` (async-capable) | Per-page full-HTML rewrite; at build time it runs before writing files and dead-link checking |
| `buildEnd` | `(ctx) => void \| Promise<void>` | Runs once at the end of `oaspress build` only (after output is written and dead links pass), suited for producing RSS and other extra static files |

The minimal shape of a contract object needs only a name — this empty plugin can be pasted straight into the `plugins` array and run (direct proof that every member is optional):

```ts
import type { OaspressPlugin } from 'oaspress'

const noop: OaspressPlugin = { name: 'noop' }
```

Three execution semantics apply across all hooks:

- **Serial, in array order**: with `plugins: [a, b]`, a runs before b;
- **A thrown error fails the build**: the error message carries the plugin `name` and the original cause (missing `name` falls back to a `plugin-<index>` placeholder);
- **Hot reload in dev**: editing a plugin's function body takes effect on save (`buildEnd` only runs during build).

## Five-minute minimal plugin: an inline site object

A plugin does not have to be an npm package — start with an inline object in `oaspress.config.ts`. The example below adds an inline highlight mark to markdown: `==text==` renders as `<mark>text</mark>`. The complete code is ready to paste:

```ts
// oaspress.config.ts
import type { DocsConfig, OaspressPlugin } from 'oaspress'

// Inline highlight mark: ==text== → <mark>text</mark>
const highlight: OaspressPlugin = {
  name: 'highlight', // for error location
  markdownIt(md) {
    // Registered before emphasis: == participates in inline parsing before * / _
    md.inline.ruler.before('emphasis', 'oas_highlight', (state, silent) => {
      const start = state.pos
      const src = state.src
      if (src.charCodeAt(start) !== 0x3d || src.charCodeAt(start + 1) !== 0x3d) return false
      const end = src.indexOf('==', start + 2)
      if (end === -1 || end === start + 2) return false
      if (!silent) {
        const token = state.push('oas_highlight', '', 0)
        token.content = src.slice(start + 2, end)
      }
      state.pos = end + 2
      return true
    })
    // Render rule: escape the content with escapeHtml before wrapping in <mark>, preventing injection
    md.renderer.rules.oas_highlight = (tokens, idx) =>
      `<mark>${md.utils.escapeHtml(tokens[idx]!.content)}</mark>`
  },
}

export default {
  // ...rest of the site config
  plugins: [highlight],
} satisfies DocsConfig
```

Save the file, run `pnpm dev`, and write `==key point==` in a page to see the `<mark>` highlight. Behavior notes (all verified in practice):

- An unpaired `==` (e.g. `odd ==unmatched`) is kept as plain text — graceful degradation, nothing swallowed;
- `====` (empty content) is not treated as a mark;
- The marked content is passed through as a whole; other inline syntax inside is not parsed (`*B*` stays literal in `==A *B* C==`) — this example is deliberately minimal; for nested parsing inside the mark, implement it with markdown-it's delimiters mechanism instead;
- Content is escaped with `escapeHtml` before it reaches the HTML, so `==<script>…</script>==` renders as inert text;
- In dev, editing this function body hot-reloads on save.

## Packaging as an npm package

Once the inline version works, publish it as a package so other sites can adopt it in one line. Follow the directory layout of the official plugin packages:

```text
oaspress-plugin-highlight/
├── src/
│   ├── index.ts        # Entry: a factory function returning OaspressPlugin
│   └── client.ts       # Optional: client script (compiled by tsc into dist/client.js)
├── tsconfig.json
├── package.json
└── README.md
```

### package.json essentials

```json
{
  "name": "oaspress-plugin-highlight",
  "version": "0.1.0",
  "type": "module",
  "main": "./dist/index.js",
  "types": "./dist/types/index.d.ts",
  "exports": {
    ".": {
      "types": "./dist/types/index.d.ts",
      "default": "./dist/index.js"
    }
  },
  "files": ["dist", "README.md"],
  "scripts": {
    "build": "tsc",
    "typecheck": "tsc --noEmit"
  },
  "peerDependencies": {
    "oaspress": ">=0.1.0"
  },
  "devDependencies": {
    "@types/node": "^26.0.0",
    "markdown-it": "^15.0.0",
    "oaspress": "^0.1.0",
    "typescript": "~7.1.2"
  },
  "engines": { "node": "^22.18.0 || ^24.0.0 || >=26.0.0" },
  "license": "MIT",
  "keywords": ["oaspress", "oaspress-plugin", "highlight"]
}
```

- **The `name` prefix convention `oaspress-plugin-*`**: together with the `oaspress-plugin` keyword, searching npm for `oaspress-plugin` lists the ecosystem's plugins;
- **`oaspress` goes in `peerDependencies`**: the plugin runs inside the oaspress installed by the site, so declaring a compatible range is enough; also keep a copy in `devDependencies` (needed at development time for the `OaspressPlugin` types);
- **All three of `exports` / `main` / `types` present**: the site-side `import { highlight } from 'oaspress-plugin-highlight'` resolves through `exports`;
- **`files` ships only `dist` and the README**: `dist/types` is the product of tsc's `declarationDir`, published along with `dist`.

### The factory-function pattern

The entry point exports a **factory function** (returning the contract object) rather than the object directly — the same shape as the official `mermaid()` / `katex()`:

```ts
// src/index.ts
import type { OaspressPlugin } from 'oaspress'

export interface HighlightOptions {
  /** Render tag, defaults to mark */
  tag?: string
}

export function highlight(options: HighlightOptions = {}): OaspressPlugin {
  const tag = options.tag ?? 'mark'
  return {
    name: 'highlight',
    markdownIt(md) {
      // Inline rule and render rule as in the previous section, with the wrapping tag swapped for the variable
    },
  }
}

export default highlight
```

Why return the object instead of exporting it directly: ① options are supported — the same plugin can be wired up multiple times with different configurations; ② the return value is typed as `OaspressPlugin`, so hook signatures are checked against the contract at compile time; ③ the site-side experience matches the official plugins — always `plugins: [myPlugin()]`.

## Four advanced patterns

### clientScripts: on-demand client-side rendering

The full pattern of build-time SSR placeholders plus on-demand client rendering (how the official mermaid plugin works), in four steps:

1. `markdownIt` overrides the renderer to emit a **placeholder element** for the target content (with the source HTML-escaped inline — environments without JS show readable text: progressive enhancement, not a blank);
2. `clientScripts` merges in a **probe-style script**: it looks for placeholders on startup and exits with zero side effects when none are found;
3. The heavy dependency is split into a chunk via a dynamic `import()`, fetched only at first render;
4. Listen for the `dark` class on `<html>` and re-render when the theme switches.

```ts
// src/client.ts —— compiled by tsc into dist/client.js
const nodes = Array.from(document.querySelectorAll<HTMLElement>('div.heavy'))
if (nodes.length > 0) {
  // Dynamic import of the heavy dependency: split into its own chunk, fetched on first execution;
  // replace heavy-engine with your rendering dependency
  const engine = await import('heavy-engine')

  const renderAll = async (): Promise<void> => {
    for (const node of nodes) {
      const source = node.textContent ?? ''
      const { svg } = await engine.render(source)
      node.innerHTML = svg
      node.dataset.rendered = 'true'
    }
  }
  await renderAll()

  // Dark-theme following: the oaspress theme state lives on the html.dark class
  const isDark = (): boolean => document.documentElement.classList.contains('dark')
  let lastDark = isDark()
  new MutationObserver(() => {
    const dark = isDark()
    if (dark !== lastDark) {
      lastDark = dark
      void renderAll()
    }
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
}

// The empty export marks this file as an ES module: top-level await requires it (tsc); no effect on bundling
export {}
```

Registering in the entry (an absolute path anchored to the compiled output, independent of install location):

```ts
import { fileURLToPath } from 'node:url'
import type { OaspressPlugin } from 'oaspress'

const plugin: OaspressPlugin = {
  name: 'heavy',
  clientScripts: [fileURLToPath(new URL('./client.js', import.meta.url))],
}
```

Notes:

- Pages without placeholders: the script spins up and exits, with zero DOM / network side effects — this is how "zero requests on pages without diagrams" is achieved;
- Render failures degrade to keeping the placeholder source text plus a `console.warn`, never breaking the page;
- In the client bundle, plugin scripts are placed before the site entry — plugin capabilities are in place before the site boots;
- **SPA navigation**: in-site navigation swaps only the content area and never restarts client scripts — after every content swap the framework dispatches the `oaspress:navigate` event (`detail.route` is the new page's pathname; dev content hot-updates dispatch it too, the SSR first load does not). Client scripts should listen for it to re-scan and initialize new placeholders (idempotently skipping already-initialized ones); the official mermaid / chart plugins do exactly this — copy them and the SPA scenario is covered.

### pageHead(env): per-need head injection

The pattern of "only pages that use the capability load its style / script": a core rule in `markdownIt` marks `state.env`, and `pageHead` decides whether to inject based on the mark. The example below injects the stylesheet only on pages containing a `heavy` fence:

```ts
import type { OaspressPlugin } from 'oaspress'

const heavy: OaspressPlugin = {
  name: 'heavy',
  markdownIt(md) {
    // The core rule runs at the end of the chain: scan the top-level token tree and set the mark on a hit
    md.core.ruler.push('oas-heavy-presence', (state) => {
      const hasHeavy = state.tokens.some(
        (t) => t.type === 'fence' && t.info.trim() === 'heavy',
      )
      if (hasHeavy) state.env.oasHeavy = true
    })
  },
  pageHead(env) {
    // Only marked pages return tags; every other page returns null → zero injection
    return env.oasHeavy === true
      ? [['link', { rel: 'stylesheet', href: '/heavy/style.css' }]]
      : null
  },
  publicAssets: [{ from: './assets/heavy', to: 'heavy' }],
}
```

Notes:

- `env` is created by the framework per page, persists through the render and beyond — it carries "does this page contain the target content" between `markdownIt` and `pageHead`;
- Tokens produced during the inline phase hang off block tokens' `children`: when probing inline content (formulas, for instance), recurse into `children` (what the official katex plugin actually does);
- Return values go through the head whitelist; `null` / `undefined` / non-arrays are all treated as "do not inject on this page".

### publicAssets: supplying static assets

`{ from, to }` declares a static asset directory:

- **build**: the whole `from` directory is copied to the output root's `to` subpath (after the `public/` copy);
- **dev**: middleware serves the `from` directory directly at the same `to` path, no copying needed;
- **Conflicts fail loudly**: if a target file already exists (clashing with `public/` output or another plugin), the build fails rather than silently overwriting;
- **How to write `from`**: inline site objects use a path relative to `oaspress.config.ts` (e.g. `./assets/heavy`); npm packages anchor it to the compiled output — `fileURLToPath(new URL('./assets/heavy', import.meta.url))` — independent of install location.

Where do a package's assets come from? Dependency distributions often ship styles / fonts / wasm alongside; tsc only compiles TS and copies nothing — use a build script to pick them into your own `dist` (this is the official katex plugin's pattern: its build script picks `katex.min.css` + `fonts/` from the katex distribution into `dist/assets/katex/`):

```js
// scripts/copy-assets.mjs —— package.json's "build": "tsc && node scripts/copy-assets.mjs"
import { copyFileSync, mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(import.meta.url)
// Conditional resolution lands on the dependency's distribution entry; its directory is the distribution directory
const engineDist = path.dirname(require.resolve('heavy-engine'))

const target = path.join(packageRoot, 'dist', 'assets', 'heavy')
mkdirSync(target, { recursive: true })
copyFileSync(path.join(engineDist, 'heavy.css'), path.join(target, 'heavy.css'))
```

### markdownIt: passing options through

The factory's options are passed through to the underlying markdown-it plugin via `md.use(plugin, ...args)` — the standard way to wire an existing markdown-it plugin from the ecosystem:

```ts
import type { OaspressPlugin } from 'oaspress'
import someMdPlugin from 'some-md-plugin'

export interface MyPluginOptions {
  /** Options passed through to the underlying markdown-it plugin */
  throwOnError?: boolean
}

export function myPlugin(options: MyPluginOptions = {}): OaspressPlugin {
  return {
    name: 'my-plugin',
    markdownIt(md) {
      // Everything from md.use's second argument onward goes straight to the markdown-it plugin factory
      md.use(someMdPlugin, options)
    },
  }
}
```

**A note on unwrapping CJS dependencies**: some npm packages are TS-compiled CJS (an `exports.default = fn` shape) — a Node ESM `import` receives the whole exports object, the real function sits on `.default`, and calling `md.use(x)` directly fails with `x.apply is not a function`. Defensive unwrapping (use the value as-is when it is already a function):

```ts
const plugin =
  typeof imported === 'function'
    ? imported
    : ((imported as { default?: typeof imported }).default ?? imported)
```

The official katex plugin carries exactly this code (unwrapping `@vscode/markdown-it-katex`). Setting `moduleResolution` to `bundler` (see the next section) noticeably reduces this class of pitfall.

## Author notes

### TypeScript: prefer `moduleResolution: 'bundler'`

A recommended `tsconfig.json` for plugin packages:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "strict": true,
    "skipLibCheck": true,
    "declaration": true,
    "declarationDir": "dist/types",
    "outDir": "dist",
    "rootDir": "src"
  },
  "include": ["src"]
}
```

- Plugin output ultimately reaches the site through oaspress's Vite build; `bundler`'s resolution semantics match the bundler, which is the closest fit;
- `moduleResolution: 'NodeNext'` resolves with Node runtime semantics: when it meets a TS-compiled CJS dependency (an `exports.default = fn` shape), named imports degrade to `default` at runtime and need manual unwrapping (the katex pitfall from the previous section); `bundler`'s interop rules match actual bundler behavior, noticeably reducing this class of pitfall;
- `module: 'ESNext'` is the required companion for `bundler` (the bundler resolution strategy only composes with `ESNext` / `Preserve`).

### Dark-theme following convention

- The oaspress theme state lives on the `dark` class of `<html>`: `document.documentElement.classList.contains('dark')`;
- For any content whose rendering depends on the theme (diagram colors, formula colors, etc.), put the theme check in the client script: a `MutationObserver` on `<html>`'s `class` attribute, re-rendering on theme switches (the official mermaid plugin's approach);
- Static HTML produced at build time cannot know the theme — never hard-code theme-dependent colors during SSR.

### The svg accessibility alt convention

- Rendered svg carrying `role="img"` must have an accessible name: a `<title>` child or an `aria-label` attribute;
- The convention in this ecosystem: declare `alt="alternative text"` on the source line → written into the placeholder element as `data-alt` at build time → after client rendering, `data-alt` is injected into the svg `<title>`; missing alt falls back to a "diagram + content type" default text;
- The official mermaid plugin implements the whole chain (`alt="login flow"` on the fence line → `data-alt` → svg `<title>`); copy it as-is.

### Licensing: dependency licenses and NOTICE

Check your dependencies' licenses before publishing to npm:

- **MIT / Apache-2.0**: permissive; depend on them directly and keep the copyright and license notices in your distribution (ship a LICENSE file in `files`);
- **MPL-2.0**: file-level copyleft — only modified source files need their modified versions published; depending on it without touching its source leaves your own code untouched;
- **Dependencies carrying a NOTICE file** (common in Apache-2.0 projects): pass the NOTICE content along in your distribution;
- The official plugin packages use the dual license `MIT OR Apache-2.0` in their `license` field (an SPDX expression) — a usable reference; for closed-source distribution or commercial use, confirm compliance for your specific scenario.

## Where to read the official plugin sources

The four official plugin packages are complete references for the contract (under `packages/` in the monorepo; see the [GitHub repository](https://github.com/openappsys/oaspress)):

- **`packages/plugin-mermaid`**: `clientScripts` + a `markdownIt` fence-renderer override + `client.ts` (on-demand rendering, dark-theme following, svg `<title>` injection, failure degradation) — the full client-rendering implementation;
- **`packages/plugin-katex`**: a `markdownIt` third-party markdown-it plugin registration + an env-marking core rule + `pageHead` per-need injection + `publicAssets` asset supply + the `copy-assets` build script — the full build-time SSR implementation.
- **`packages/plugin-d2`**: a `markdownIt` fence plus build-time rendering through the d2 engine to SVG (light + dark pairs) with the MPL-2.0 NOTICE shipped alongside — the build-time-SSR-with-an-external-engine shape;
- **`packages/plugin-chart`**: a `markdownIt` fence-renderer override emitting the `<oas-chart>` custom element directly — the zero-client-code pure syntax-adapter shape (rendering is entirely the component library's job).

For the wired-up result, see [Diagrams & Math](/en/guide/diagrams-math) (the page itself is a living example of all four plugins); the authoritative contract semantics are in the [configuration reference](/en/guide/configuration) under "Plugins and lifecycle hooks".
