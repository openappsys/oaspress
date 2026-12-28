---
title: Writing pages
description: Frontmatter, internal links, containers, code groups, footnotes, alerts, task lists, Shiki code block syntax, component demo blocks, and custom HTML pages
---

# Writing pages

Both `.md` and `.html` files under `contentDir` become site pages. Markdown files go through the build-time Markdown pipeline and get the full shell; `.html` files are custom pages whose markup is placed directly into the content area.

## Frontmatter

Frontmatter at the very top of the file is parsed as **standard YAML** (strings, numbers, booleans, arrays and nested objects all work; most fields such as titles are written as single-line strings, while structured fields like `head` / `hero` / `features` use YAML nesting). Unknown keys are ignored; mistyped fields follow per-field fallback rules and never fail the build:

```md
---
title: Getting started
description: Installation and first site
---
```

Fallback chains when omitted:

- Page title: `frontmatter.title` → plain text of the first `# H1` in the body → route path.
- Page description: `frontmatter.description` → active `locales.*.description` → `config.description` → empty string.

Besides `title` / `description`, the full set of page-level meta fields is supported (see [Configuration reference](/en/guide/configuration), "Page frontmatter"):

- `titleTemplate`: title template (page level wins over config level; `false` shows the page title only, `%s` is replaced with the page title);
- `head`: extra head tags for this page (scripts run only on the first direct visit and are never re-injected across SPA navigations);
- `prev` / `next`: pager overrides (`false` hides a direction, a string changes the link, an object overrides per field);
- `outline`: TOC control (`false` hides it, a number or `[min, max]` collects levels);
- `sidebar: false` / `footer: false`: hide the sidebar / footer on this page (restored automatically on SPA navigation);
- `layout: 'home'` + `hero` + `features`: landing layout (the hero title is the page's only `<h1>`; no need to write another top-level heading in the body).

## Markdown and internal links

Markdown is rendered by `markdown-it` with `html: true` (raw HTML allowed in content) and `linkify: true` (bare URLs become links) by default, plus default GFM tables and strikethrough; both flags can be overridden via `markdown.options` and the pipeline extended via the `markdown.config` hook (see the [configuration reference](/en/guide/configuration), "Markdown pipeline extension").

- **Headings & TOC**: h2 / h3 get an id and are collected into the right-hand "On this page" outline, with an appended `#` permalink; h1 is the page heading and does not appear in the right outline.
- **Markdown tables**: wrapped in a scrollable `div.docs-table-scroll` container (`tabindex="0"` with a focus ring). Wide tables scroll horizontally inside the container without widening the page, and keyboard users can Tab into the container and scroll with arrow keys.
- **Body links**: `[Configuration](/guide/configuration)` in Chinese pages, or `[Configuration](/en/guide/configuration)` in English pages, navigates via the SPA router.
  - Routes do not end in `.md` (`guide/configuration.md` is `/guide/configuration`).
  - **Body links are not locale-prefixed automatically**: inside English Markdown files, include `/en/...` explicitly so links stay in English.
  - To force a full browser load instead of SPA navigation for a specific link, add `data-no-router` to the HTML `<a>` tag (supported by the template router).
- **Content image preview**: plain Markdown images (`![alt](/image.png)`, files under `public/`)
  automatically get click-to-zoom preview (an `oas-image` fullscreen overlay with zoom /
  rotate / flip / download, closed by Esc or clicking the mask); body `<img>` tags on custom
  HTML pages work the same way, no configuration needed. Progressive enhancement details:
  the built HTML keeps a native `<img>` (visible without JavaScript, no blank first frame)
  and the client loads the component on demand and swaps it in place — the component never
  enters the first-frame static dependency graph, so pages without images download zero
  extra JS. **Images wrapped in links** (`[![alt](img)](link)`) keep their link behavior
  without preview, images inside **demo blocks** keep the demo's own interactions, and the
  home page hero image is not taken over either.

## Content containers

Eight built-in `:::` containers (7 callout/collapsible + code groups) are implemented as a standard markdown-it block container plugin and map to oas-ui custom elements (the client runtime loads and upgrades them on demand based on what the DOM contains — no manual registration needed):

| Container syntax | Rendered element | Appearance / behavior |
| --- | --- | --- |
| `::: tip Title` | `oas-alert type="info"` | Info callout (info color family) |
| `::: info Title` | `oas-alert type="info"` | Same `info` callout as `tip` |
| `::: success Title` | `oas-alert type="success"` | Success callout |
| `::: warning Title` | `oas-alert type="warning"` | Warning callout |
| `::: danger Title` | `oas-alert type="error"` | Danger / error callout |
| `::: error Title` | `oas-alert type="error"` | Same `error` callout as `danger` |
| `::: details Title` | `oas-collapsible` | Collapsible panel, **initially open** (`default-open`), click header to collapse; omit `Title` to omit `header` |
| `::: code-group` | `oas-tabs` | Code group: fenced blocks inside the container become switchable code panels (see "Code groups" below) |

::: tip Live example
Containers accept Markdown lists, emphasis, links, inline code, and nested containers.
:::

::: warning Heads-up
Use this for release checks that must be verified before going live.
:::

Rules and edge cases:

- Opening `::: name Optional title` (3+ colons, whitespace, a name starting with a letter and optionally containing hyphens) on its own line; closing with a line containing only colons (no name, no title). **A close marker pairs with the innermost open container when its colon count is ≥ that opener's colon count.**
- **`:::` inside code fences is code content and is preserved verbatim** — show container syntax inside code blocks without escaping or indenting.
- **Nesting is stack-paired**: a bare close marker closes the innermost open container first, and the outer container keeps going — outer and inner can both use plain `:::` (3 colons), and using more colons on the outer (`::::` wrapping `:::`) works too. Lists, fences, and other containers inside a container are parsed by standard Markdown.
- Unclosed containers close gracefully at the end of their block / file and never swallow following sections; unknown names (e.g. `::: unknown`) and stray `:::` lines are left as plain text.

Here is a **nested container** pair rendered live:

::: tip Outer container
Outer items:

- First item
- Second item

::: danger Inner warning
The inner alert closes independently. Nested alerts use opaque equivalent backgrounds so text contrast stays above WCAG AA.
:::

Back in the outer container.
:::

## Code groups (`::: code-group`)

Put several fenced code blocks inside a `::: code-group` container to render a switchable `oas-tabs` code group:

`````md
::: code-group
```bash [pnpm]
pnpm install
```
```bash [npm]
npm install
```
:::
`````

::: code-group
```bash [pnpm]
pnpm install
```
```bash [npm]
npm install
```
:::

- A trailing `[label]` in the fence info becomes the panel label (stripped before
  code highlighting, so line-highlight / diff / line-number meta still works);
  unlabeled panels fall back to the normalized language name (`sh` → `bash`).
- Panels reuse the full code-block feature set: dual-theme Shiki highlighting and
  the copy button.
- Only fences render inside the group; anything else mixed in is ignored (keep
  fences only).

## Footnotes

`[^name]` references plus `[^name]: content` definitions render a footnote list at
the end of the page (separator, numbered list, back-links); the same footnote may
be referenced repeatedly (the caption gains a `:sub` suffix):

```md
Body text with a footnote[^1], referenced again[^1].

[^1]: Footnote content.
```

Body text with a footnote[^live-footnote], referenced again[^live-footnote].

[^live-footnote]: Live footnote content: supports **bold** and [links](/en/guide/configuration), rendered at the end with back-links.

## GitHub-style alerts

A blockquote whose first line starts with an `[!TYPE]` marker (case-insensitive)
renders as an `oas-alert`; the same line may continue with a custom title. Regular
quotes that do not match stay native `<blockquote>`:

| Marker | Rendered | Default title |
| --- | --- | --- |
| `> [!NOTE]` | `oas-alert type="info"` | Note |
| `> [!TIP]` | `oas-alert type="success"` | Tip |
| `> [!IMPORTANT]` | `oas-alert type="warning"` | Important |
| `> [!WARNING]` | `oas-alert type="warning"` | Warning |
| `> [!CAUTION]` | `oas-alert type="error"` | Caution |

```md
> [!NOTE] Custom title
> The body supports **bold**, links, and other Markdown; the marker line itself
> does not appear in the output.
```

> [!NOTE] This renders live
> Content after the marker line is ordinary Markdown.

## Task lists

List items starting with `- [x]` / `- [ ]` (capital `X` accepted) render as task
lists: the checkboxes are disabled (`aria-label` marks done / todo, not keyboard
focusable) and the list drops its bullets; regular lists are untouched:

```md
- [x] Done item
- [ ] Todo item
```

- [x] Done item
- [ ] Todo item

## Code blocks and highlighting

Code blocks are highlighted at build time by Shiki into static HTML (dual `github-light` / `github-dark` themes following the page `dark` class), with a header bar showing the language label and a Copy button. **No highlighter runs in the browser.** At build time every token's contrast ratio is checked (target `5.6:1`, above WCAG AA's `4.5:1`) and darkened or lightened if needed.

Language aliases: `ts`→`typescript`, `js`/`mjs`/`cjs`→`javascript`, `sh`/`shell`/`zsh`→`bash`, `md`→`markdown`, `yml`→`yaml`, `txt`/`plain`/`plaintext`→`text`. Unknown languages fall back to plain text blocks (keeping line numbers and copy support).

Line-level features can be combined and written either as fence meta or inline comment notations:

| Fence meta | Line comment notation | Effect |
| --- | --- | --- |
| ```` ```ts {1,3-5} ```` | `// [!code highlight]` | Line highlight (commas and ranges mixable) |
| ```` ```ts focus={2,4-5} ```` | `// [!code focus]` | Line focus (highlighted background, other lines don't fade) |
| ```` ```ts add={1} remove={3} ```` | `// [!code ++]` / `// [!code --]` | Diff add/remove by line number or marker (markers stripped) |
| ```` ```ts diff ```` (or fence language `diff`) | — | Lines starting with `+` / `-` get add/remove backgrounds |
| ```` ```ts line-numbers ```` | — | Line numbers (pure CSS counter, sticky column during horizontal scroll) |

A notation on its own line (ignoring leading whitespace) applies to the next line. Live examples:

```ts {2} focus={5} line-numbers
export interface SiteMeta {
  title: string
  lang: string
  theme: 'light' | 'dark'
  nav?: string[] // [!code highlight]
  author?: string
}
```

```diff
- oldSetting: true
+ newSetting: true
```

## Using oas-ui components

Raw HTML is enabled, so you can write `<oas-button>` and other custom elements directly in Markdown:

```html
<oas-button type="primary">Primary button</oas-button>
```

::: warning Component loading, and no barrel imports
The client runtime loads and upgrades common content components on demand based on what the DOM actually contains (`oas-button` / `oas-alert` / `oas-collapsible` / `oas-tabs` / `oas-code` / `oas-dropdown` / `oas-select` and more; the same applies after SPA navigation) — just write the tags in your content. Shell components (`oas-app-bar` / `oas-sidenav` / `oas-anchor` / `oas-breadcrumb` / `oas-back-top` / `oas-drawer` / `oas-command`) are loaded by the runtime per scenario; no manual registration needed either.

For components outside that list (e.g. `<oas-switch>`), import the subpath from an optional site-level `assets/client.ts`: `import '@oas-ui/ui/basic/switch'`. In all cases **`import '@oas-ui/ui'` (the barrel entry) is forbidden** (rejected by the build guard).
:::

## Demo blocks `<oaspress-demo>` (built into the framework)

::: info A built-in framework container tag
`<oaspress-demo>` is registered by the framework's client runtime (source capture happens at build time; the runtime renders the header with a "View source / Hide source" toggle, and source blocks load `oas-code` on demand). Sites built on this framework can use it directly; sites with a fully custom entry that never calls `bootDocsClient()` won't get it.
:::

The opening and closing tags support three forms — **each on its own line** (the classic block form), **paired on one line**, and **mixed across lines** (either side may follow prose; text before the opening tag and after the closing tag is preserved verbatim). Mentioning the tag in inline code or fenced code blocks is never mistaken for a block:

- Supports `title="..."`; the element adds a header bar and a "View source / Hide source" toggle.
- The "View source" panel loads lazily: the HTML source is rendered by `oas-code` (with copy support).
- An **inline `<script>`** inside the block is extracted into a second script source block, while the script stays in the preview and runs normally (runs on initial load and again after SPA navigation back to the page). `lang="ts"` or `type` containing `typescript` labels it `ts`; scripts with `src=` stay inline in the HTML source.
- When both HTML and script sources exist, the source toolbar provides **HTML / TS(JS) tab switching** (click or Left/Right arrow keys; `Home` / `End` jump to the ends), with full two-way ARIA wiring between tabs and panels. A single source renders directly without tabs.
- The toolbar also offers a "**Download HTML**" button: one click saves a standalone file containing the preview HTML and the inline script — double-click the saved file to run it offline (a local download instead of an external online sandbox: zero external requests, code never leaves the machine).

<oaspress-demo title="Interactive example: toggle an alert">
<oas-button id="en-authoring-tip-btn" type="primary">Toggle message</oas-button>
<oas-alert id="en-authoring-tip-alert" type="success" title="Triggered" hidden>Toggled by a native script inside the demo block.</oas-alert>
<script>
  (function () {
    var btn = document.getElementById('en-authoring-tip-btn')
    var box = document.getElementById('en-authoring-tip-alert')
    if (btn && box) {
      btn.addEventListener('click', function () {
        box.hidden = !box.hidden
      })
    }
  })()
</script>
</oaspress-demo>

<oaspress-demo title="Click counter (inline JS)">
<p>Count: <strong id="en-authoring-count-value">0</strong></p>
<oas-button id="en-authoring-count-btn">Add 1</oas-button>
<script>
  var count = 0
  var btn = document.getElementById('en-authoring-count-btn')
  var out = document.getElementById('en-authoring-count-value')
  if (btn && out) {
    btn.addEventListener('click', function () {
      count += 1
      out.textContent = String(count)
    })
  }
</script>
</oaspress-demo>

## Custom HTML pages and page-level module scripts

Create an `.html` file in `contentDir` (for example `custom-page.html`). Its body is placed **verbatim** into `.docs-content` without Markdown parsing, wrapped in the same shell, and participates in sidebar highlighting, pager order, and SPA routing:

```html
---
title: Custom page
description: A plain HTML page
---

<p>Write plain HTML, <code>&lt;style&gt;</code>, or inline <code>&lt;script&gt;</code>.</p>
<script>
  // Re-executes when the page nodes are swapped by SPA navigation or dev hot reload
</script>
```

Rules for custom HTML pages:

- `title` comes from frontmatter `title`, then a `<title>` tag in the body, then the route. `description` comes from frontmatter `description` then the global fallback chain.
- **Custom HTML pages do not extract h2/h3 into the right-hand TOC** (the outline is empty), and do not get `.md` mirrors or appear in `llms-full.txt`. They are included in `sitemap.xml` and the Pagefind search index.

### Page-level module scripts

Instead of (or alongside) inline scripts, reference `.ts` / `.mts` / `.js` / `.mjs` files inside `contentDir` using a content-root-absolute `src`:

```html
<p><button id="my-btn" type="button">Module counter</button> <span id="my-count">0</span></p>
<script type="module" src="/assets/scripts/page-counter.ts"></script>
```

At build time (in `dev` Vite serves them directly as modules), the framework:

1. Scans rendered `<script ... src="...">` tags in body HTML and collects only those with a `/` start (not `//`), an extension of `.ts` / `.mts` / `.js` / `.mjs`, and a real file inside `contentDir` (path-traversal safe);
2. Bundles them as additional Vite entry points alongside the client entry (built-in runtime or a site-provided `assets/client.ts`), merging any extracted CSS into that page's `<head>` (deduplicated);
3. Rewrites the `src` **inside real `<script>` open tags** to the hashed asset's page-relative URL (original quote style preserved; escaped display text in fenced / inline code and HTML comments are left untouched), while unmatched absolute paths are left untouched.

Runtime behavior notes:

- **Entry deduplication**: a script referenced by multiple pages is bundled only once;
- **dev**: scripts are served directly by Vite (native ESM with live transpilation) — the page HTML can keep the original `src`; script changes trigger a full page reload automatically through Vite's module graph;
- **SPA revival**: after navigation the script re-executes as the content area is rebuilt — external module scripts get a `?oas-revive=N` query string to bypass the browser's "top-level module code runs only once per document" cache (classic external scripts already run on every insertion).

::: tip Showing script tags as text in HTML body
No escaping tricks are needed to show script tag syntax: fenced code blocks and inline code are escaped, entity-escaped writing inside block-level HTML (for example `<code>&lt;script src="/assets/scripts/x.ts"&gt;</code>`) and HTML comments are never rewritten at build time — only the `src` inside a real `<script>` open tag is replaced with the artifact path.
:::

Page scripts are subject to the same `'@oas-ui/ui'` barrel-import guard unless `allowBarrelImport` is enabled. Prefer local variables or an IIFE inside inline scripts because scripts re-run whenever their page nodes are inserted again.

Next: [Build & deployment](/en/guide/deployment).
