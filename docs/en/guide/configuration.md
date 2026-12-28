---
title: Configuration reference
description: Types, defaults, and behavior for every DocsConfig field, including layout, spacing, locales, SEO, and build guards
---

# Configuration reference

The config file defaults to `oaspress.config.ts` and must default-export a `DocsConfig` object. `loadConfig` applies runtime defaults and validates key fields: `sidebar` must be an array (otherwise loading throws), `title` defaults to `'文档站'`, `lang` to `'zh-CN'`, `contentDir` to `'.'`, and `outDir` to `'dist'`.

In `dev`, editing the config file (or a local file it imports) automatically reloads it, closes the old server in-process, recreates the server with the new config, and refreshes the browser page (sidebar, navigation, appearance, spacing, `contentDir`, and `host` all apply automatically; CLI `--host` wins over config `host`). On syntax errors the running server is left untouched and only a terminal warning is printed, recovering on the next valid save.

## Field reference

This table covers all 36 `DocsConfig` fields. Fields marked "site-level" are set once at the top level and apply to all locales.

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `title` | `string` | `'文档站'` | Site title used for the brand link and `<title>` suffix |
| `description` | `string` | — | Fallback description when a page has no frontmatter `description` |
| `lang` | `string` | `'zh-CN'` | Default `html lang`; root locale `lang` fallback |
| `dir` | `'ltr' \| 'rtl'` | Derived from `lang` | Text direction; RTL primary language tags map to `rtl`; invalid values treated as unset |
| `nav` | `NavItem[]` | — | Top navigation: single links or one-level dropdown groups |
| `sidebar` | `SidebarGroup[]` | Required | Left sidebar groups; also defines prev/next pager order and llms groups |
| `shellLayout` | `'topbar' \| 'sidebar-first'` | `'topbar'` | Shell layout (site-level); invalid values fall back to `'topbar'` |
| `sidebarTreeLines` | `boolean` | `false` | Vertical connector lines in sidebar groups (site-level); enabled only by `true` |
| `spacing` | `DocsSpacing` | Layout defaults | Six spacing/width keys (site-level); invalid lengths ignored with a warning |
| `langSwitch` | `'dropdown' \| 'icon'` | `'dropdown'` | Language switch appearance (site-level); rendered on multi-locale sites only |
| `themeSwitch` | `'dropdown' \| 'icon'` | `'dropdown'` | Theme mode switch appearance (site-level) |
| `switchTrigger` | `'click' \| 'hover'` | `'click'` | Trigger mode for `'icon'` dropdowns (site-level); invalid falls back to `'click'` |
| `footer` | `string \| FooterConfig` | — | Optional footer; omitted = not rendered; a string equals `{ text }`; hide on a page with frontmatter `footer: false` |
| `locales` | `Record<string, LocaleOption>` | — | Multi-locale config; multi-locale mode requires an explicit `root` key |
| `contentDir` | `string` | `'.'` | Content directory relative to the config file directory |
| `outDir` | `string` | `'dist'` | Output directory relative to the config file directory |
| `host` | `string` | `'localhost'` | `dev` / `preview` bind address; CLI `--host` wins |
| `siteUrl` | `string` | — | Canonical site origin (trailing slashes stripped). Write the protocol + domain root only; the deployment path prefix is expressed by `base` (never duplicate the path in both) |
| `base` | `string` | — | Sub-path deployment prefix (site-level), e.g. `'/oaspress/'`; unset means root-path deployment. Leading/trailing slashes are normalized automatically; only in-site path prefixes are accepted — full URLs, `.` / `..` segments, backslashes, control characters, `?` / `#` throw a config error. See "Sub-path deployment (`base`)" below |
| `llms` | `boolean \| LlmsOptions` | `true` | Emit llms files and per-page `.md` mirrors; `false` disables all |
| `author` | `string` | — | Author written into page JSON-LD `author` |
| `search` | `boolean` | `true` | Pagefind site search; `false` skips indexing and hides the search entry |
| `allowBarrelImport` | `boolean` | `false` | Allow full `'@oas-ui/ui'` imports in client scripts (site-level) |
| `favicon` | `string` | — | Favicon URL written to `<link rel="icon">` |
| `logo` | `string` | — | Brand logo (site-level); upgrades the brand area to "icon + site title" in both shells; the URL automatically gets the `base` prefix, and `alt=""` keeps the readable name on the adjacent brand text |
| `version` | `string \| { text, href? }` | — | Top-bar version badge; empty string or empty `text` is treated as unset |
| `ogImage` | `string` | — | Social share image for `og:image` and `twitter:image` |
| `titleTemplate` | `string \| false` | — | Global title template; `false` / `''` shows the page title only, `%s` is replaced with the page title, a string without `%s` is used verbatim (site-level). Page-level frontmatter `titleTemplate` wins |
| `head` | `HeadTag[]` | — | Global extra head tags (site-level), tuples `[tag, attrs?, content?]`; tags limited to meta / link / style / script. Scripts run only on the page's first direct load and are never re-injected across SPA navigations |
| `socialLinks` | `SocialLink[]` | — | Top-bar social links (site-level): `{ icon?, text, link, label? }`; known icons (github / gitlab / x / discord) render built-in SVG, otherwise a text link; always opened in a new window. Hidden by default at ≤768px to keep the mobile top bar uncluttered (restore via a site style override) |
| `editLink` | `EditLinkConfig` | — | "Edit this page" link (site-level): `{ pattern, text? }`; the `:path` / `{path}` placeholders are replaced with the source file path relative to the config directory |
| `lastUpdated` | `boolean` | `false` | Show a "last updated" time (last git commit of the source file); silently hidden outside a git repository |
| `ignoreDeadLinks` | `boolean \| string[]` | `false` | Build-time internal dead-link check (on by default; dead links fail the `build` with a per-link list of source page / href / reason); `true` skips the check entirely; a string array is an exemption list (exact match against the full href or its path part, a trailing `*` makes it a prefix match, e.g. `'/archive/*'`) |
| `markdown` | `{ options?, config? }` | — | Markdown pipeline extension (site-level): `options.html` / `options.linkify` override the underlying markdown-it flags (both default `true`); `config(md)` registers custom markdown-it plugins or overrides renderer rules (runs after all built-in rules). Editing the `config` function body in `dev` reloads automatically — see "Markdown pipeline extension" below |
| `plugins` | `DocsPlugin[]` | — | Site lifecycle plugin array (site-level, executed serially in array order): `transformHead` / `transformHtml` run identically in `dev` and `build`; `buildEnd` runs only once in `oaspress build` after all artifacts are written and the dead-link check passes (never in `dev`). A throwing hook fails the build with an error that names the plugin and the cause; editing plugin function bodies in `dev` reloads automatically — see "Plugins and lifecycle hooks" below |
| `versions` | `VersionsConfig` | — | Multi-version docs (site-level): local versions `{ label, prefix, dir, sidebar? }` or external links `{ label, href }` (`dir` and `href` are mutually exclusive). Upgrades the top-bar version badge into a version switcher dropdown; version prefixes sit after the locale prefix (`/v0.1/...`, `/en/v0.1/...`); when unset the plain `version` badge behavior is preserved unchanged — see "Multi-version docs (`versions`)" below |

## Markdown pipeline extension

The `markdown` option customizes the framework's markdown rendering pipeline:

```ts
markdown: {
  // Base flags (both default to true; matching historical behavior)
  options: {
    html: true,    // allow raw HTML in the page body
    linkify: true, // auto-link bare URLs
  },
  // Custom markdown-it hook: receives the pipeline's internal markdown-it instance
  config(md) {
    md.use(myPlugin)                         // register a custom plugin
    md.renderer.rules.heading_open = (tokens, idx, options, env, self) => {
      // Override built-in renderer rules (overrides inside this hook win)
      return self.renderToken(tokens, idx, options)
    }
  },
}
```

- `config(md)` runs once after every built-in rule is in place (scrollable tables,
  heading anchors, `:::` containers, code groups, footnotes, GitHub-style alerts,
  task lists, code highlighting) and before the first render — user overrides apply last.
- **Editing the `config` function body in `dev` triggers an automatic rebuild and
  reload**: function-typed config is exempt from the JSON-equality dedup, so a
  function-body-only change always takes effect (build / preview output requires a rebuild).
- `options` values are sanitized per key: non-boolean values are ignored; a
  non-object `markdown` is ignored entirely.

## Plugins and lifecycle hooks (`plugins`)

The `plugins` array attaches site lifecycle plugins, **executed serially in array
order**; all three hooks are optional — a plugin is a plain object with an optional
`name` and hook functions:

```ts
import type { DocsConfig, DocsPlugin } from 'oaspress'

const analytics: DocsPlugin = {
  name: 'analytics', // used to locate errors; unnamed plugins fall back to plugin-<index> (from 0)
  // Return tags appended to <head> (may be async); rendered after the site-level
  // `head` and before the page-level frontmatter `head`
  transformHead(ctx) {
    return [
      ['meta', { name: 'site-verify', content: 'verify-token' }],
      // script runs only on the page's first direct load; SPA navigations never re-inject it
      ['script', { defer: '' }, '/* global analytics */'],
    ]
  },
}

const banner: DocsPlugin = {
  name: 'banner',
  // Receives the full HTML and returns new HTML (may be async; a non-string return is a no-op)
  transformHtml(html, ctx) {
    // ctx.route: the page's canonical route (e.g. /guide/a); the 404 page is always '/404'
    const notice = `<div class="site-banner">Maintenance notice</div>`
    return html.replace('</main>', `${notice}\n</main>`)
  },
}

const feed: DocsPlugin = {
  name: 'feed',
  // Runs only once in `oaspress build` after all artifacts are written and the
  // dead-link check passes (never in dev)
  async buildEnd(ctx) {
    const { writeFile } = await import('node:fs/promises')
    const { join } = await import('node:path')
    await writeFile(
      join(ctx.outDir, 'feed.json'),
      JSON.stringify({ pages: ctx.routes, count: ctx.pageCount }),
      'utf8',
    )
  },
}

export default {
  // ...
  plugins: [analytics, banner, feed],
} satisfies DocsConfig
```

Behavior notes:

- **Timing**: `transformHead` / `transformHtml` run identically in `dev` and `build`
  (per page, at render time); `buildEnd` runs once at the end of `oaspress build`
  after all artifacts are written and the dead-link check **passes** (never in
  `dev`). Its `ctx` carries `config` / `configDir` / `outDir` / `pageCount`
  (excluding the 404 page) / `routes` (all normal page routes).
- **Serial composition**: `transformHtml` runs in array order — the next plugin
  receives the previous plugin's output (later plugins can keep replacing
  placeholders inserted by earlier ones).
- **Head sanitization**: `transformHead` return values go through the same
  sanitization as the site-level `head` (tags limited to meta / link / style /
  script, attribute-name allowlist, script content escaped against `</script>`
  breakouts); invalid tags are dropped silently.
- **Dead-link check covers plugin-injected links**: in `build`, `transformHtml`
  runs before files are written and before the dead-link check — internal `<a>`
  links injected by plugins are checked too, so a bad injected link fails the build.
- **Error location**: a throwing hook fails the build (exit 1) with an error naming
  the plugin and the cause (e.g. `插件 bad-plugin 的 transformHtml 执行失败：boom`;
  the original error is preserved via `cause`).
- **Hot reload in dev**: editing a plugin function body in `dev` triggers an
  automatic reload (function-typed config is exempt from the JSON-equality dedup),
  no restart needed; `buildEnd` is build-only.
- **SPA sync boundary**: non-script head tags injected by plugins carry the sync
  marker and follow SPA navigations; script runs once on first direct load only.
  Nodes injected by `transformHtml` should go inside `<head>` or
  `main.docs-content` (the SPA sync scope — the banner above is inserted before
  `</main>`); persistent nodes outside the body shell skeleton are outside the
  sync scope and are only guaranteed for full page loads.
- **Normalization rules**: non-arrays are ignored; array items must be plain
  objects — only a non-empty `name` and the three hook function references are
  kept; an entry with no `name` and no hooks at all is skipped.
- **Division of labor vs `markdown.config`**: markdown-it plugins / renderer rule
  overrides (the markdown source → body HTML pipeline) belong in
  `markdown.config(md)`; extensions to the final HTML / head / build output belong
  in `plugins`. Both can coexist.

## Page frontmatter

Each page's leading `---` block is parsed as **standard YAML** (nested config works the same way as in the site config); unknown keys are ignored and mistyped fields follow the rules below (they never fail the build). Markdown pages and custom `.html` pages support the same set of fields.

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `title` | `string` | first h1 → route | Page title (`<title>` and og:title) |
| `description` | `string` | site description | Page description (meta and og:description) |
| `titleTemplate` | `string \| false` | config `titleTemplate` → default suffix | `false` / `''` shows the page title only; `%s` is replaced with the page title; a string without `%s` is used verbatim. Page level wins over config level |
| `head` | `HeadTag[]` | — | Extra head tags for this page (appended after the site-level ones). `script` runs only on the first direct visit; SPA navigations sync only non-script tags (meta / link / style) and **never re-inject scripts** |
| `prev` / `next` | `false \| string \| { text?, link? }` | derived from sidebar order | Pager overrides: `false` hides the direction; a string is the **link address** (default label kept; used as both label and link when the direction had no page); an object overrides per field |
| `outline` | `boolean \| number \| [number, number]` | `true` | Right-side TOC: `false` hides it; a number collects only that level; `[min, max]` collects the inclusive range; an empty result also hides it |
| `sidebar` | `boolean` | `true` | `false` hides the left sidebar on this page only (restored automatically on SPA navigation) |
| `footer` | `boolean` | `true` | `false` hides the footer on this page only (restored automatically on SPA navigation) |
| `layout` | `'doc' \| 'home'` | `'doc'` | `'home'` renders a landing layout: no breadcrumbs / pager / TOC, plus `hero` and `features` |
| `hero` | `HeroConfig` | — | Hero section: `name` (brand eyebrow), `text` (the page's only `<h1>`, falling back to name → page title), `tagline`, `image`, `actions` (`{ text, link, theme? }` buttons; theme defaults to `brand`, `alt` for the secondary style) |
| `features` | `FeatureItem[]` | — | Feature cards: `{ title (required), details?, icon?, link?, linkText? }`; cards with a `link` are clickable as a whole |

Example (home page + custom page combined):

```md
---
layout: home
hero:
  name: My Docs
  text: The framework-agnostic docs engine
  tagline: Write markdown, get a fully shelled static site
  actions:
    - text: Get started
      link: /guide/getting-started
    - text: Learn more
      link: /guide/usage
      theme: alt
features:
  - title: Minimal writing
    icon: ⚡
    details: Just write markdown, the framework does the rest
    link: /guide/getting-started
---
```

```md
---
title: Usage guide
titleTemplate: false
prev: '/'
next:
  text: Next chapter
  link: /guide/next
outline: [2, 3]
head:
  - - meta
    - name: keywords
      content: guide
---
```

## Navigation and sidebar

### Top `nav` and `footer`

A `NavItem` uses either `link` or `items`: non-empty `items` renders a one-level dropdown (`oas-dropdown`) and ignores `link`; `link` renders a top-bar link.

```ts
nav: [
  { text: 'Home', link: '/' },
  {
    text: 'Examples',
    items: [
      { text: 'Component demo', link: '/components/demo' },
      { text: 'Custom page', link: '/custom-page' },
    ],
  },
  { text: 'GitHub', link: 'https://github.com/openappsys/oaspress' },
],
```

- Links starting with `http://` or `https://` open in a new tab with `target="_blank" rel="noopener noreferrer"`.
- Internal links use the client SPA router (same-origin, extensionless or `.html`, non-hash). Group dropdown items and triggers sync `aria-current="page"`.

`footer` accepts a string or `{ text?: string, links?: { text: string, link: string }[] }`:

```ts
footer: {
  text: 'oaspress docs',
  links: [
    { text: 'Getting started', link: '/guide/getting-started' },
    { text: 'GitHub', link: 'https://github.com/openappsys/oaspress' },
  ],
}
```

- **Fully optional**: omit `footer` to render no footer; for text only, pass a string (or `{ text }`) and omit `links` as well.
- **Per-page hide**: add frontmatter `footer: false` on a page to hide its footer (restored automatically on SPA navigation); with no `footer` config, the whole site has no footer.

### Sidebar `sidebar`

Each `SidebarGroup` is `{ text, items, icon? }` and each `SidebarLink` is `{ text, link, icon? }`:

- **Optional icons**: `icon` takes a built-in `@oas-ui/icons` name, inlined as an SVG at build/runtime. Unknown names are silently omitted; omit `icon` for plain text labels.
- **Order drives the pager**: prev/next links are computed from the flattened active-locale `sidebar`. Pages not in `sidebar` do not get adjacent-pager entries.
- **Usable without JS**: the sidebar renders via `<oas-sidenav>` SSR as real `<a>` links at build time; the component enhances it in place after load (no `role="menu"`, links keep native Tab order).
- **Shape**: one group level with links inside — not a multi-level tree.

## Shell, spacing, and theme controls

### Shell layout `shellLayout` (site-level)

| Value | Structure | Default max width |
| --- | --- | --- |
| `'topbar'` (default) | Full-width top bar above left nav / main / right TOC | `1280px` |
| `'sidebar-first'` | Full-height left rail (brand on top, nav below), sticky top bar on the right above main + TOC | `1440px` |

On mobile (`<=768px`) both layouts hide the desktop sidebar and use the top-bar menu button plus an `oas-drawer` drawer.

### Brand logo `logo` (site-level)

With a logo configured, the brand area upgrades from plain text to "icon + site title". Where it renders in each shell:

- `'sidebar-first'`: the brand link at the top of the left rail (`.docs-brand`) renders a 28×28 icon plus the title text;
- `'topbar'`: the `oas-app-bar` top bar switches to the `slot="title"` rich-title slot rendering the icon plus title text (the component hides the heading text once slot content is present, so the page always shows exactly one title).

```ts
export default {
  // ...
  logo: '/logo.svg',
}
```

Behavior notes:

- Put the icon file under the content directory's `public/` (e.g. `public/logo.svg`) and configure the root-absolute path `'/logo.svg'`; with `base` enabled the output URL automatically gets the prefix (`/docs/logo.svg`);
- The `img` renders `alt=""` as a decorative icon; the readable name comes from the adjacent brand text (site title);
- The icon survives SPA navigation (synced with the shell brand area); `logo` is independent from `favicon` and both may share the same file;
- Unset, both shells keep the original plain-text brand area unchanged.

### Spacing and widths `spacing` (site-level)

Each key maps to a CSS custom property; unset keys keep the layout's built-in geometry:

| Key | CSS variable | Meaning | Built-in default |
| --- | --- | --- | --- |
| `pageMargin` | `--docs-page-gutter` | Outer left/right page margin (top bar row aligns) | Desktop `24px`, mobile `16px` |
| `maxWidth` | `--docs-layout-max-width` | Max content shell width | `'topbar'` `1280px`, `'sidebar-first'` `1440px` |
| `sidebarMainGap` | `--docs-sidebar-main-gap` | Gap between left rail border and main start | `'topbar'` `28px`, `'sidebar-first'` `24px` |
| `mainTocGap` | `--docs-main-toc-gap` | Gap between main end and right TOC | `28px` |
| `sidebarWidth` | `--docs-sidebar-width` | Sidebar column width | `244px` |
| `tocWidth` | `--docs-toc-width` | Right TOC column width | `220px` |

Values must be a "number + unit" string with unit `px`, `rem`, `em`, `%`, or `vw` (decimals allowed). **Zero must include a unit (`'0px'`; bare `'0'` is rejected)**. Semicolons, parentheses, `var(...)` and invalid units are ignored with a console warning, and unknown keys are also warned about so typos don't silently pass.

```ts
spacing: {
  pageMargin: '32px',
  maxWidth: '1440px',
  sidebarMainGap: '32px',
  mainTocGap: '24px',
}
```

### Language & theme controls (site-level)

- `langSwitch` and `themeSwitch` are independent: `'dropdown'` uses a borderless `oas-select`; `'icon'` uses an icon button plus `oas-dropdown` (built-in `translate` glyph for language, sun/moon icon for theme with a three-state `auto` / `light` / `dark` menu).
- `switchTrigger` applies only to `'icon'` language and theme dropdowns:
  - `'click'` (default): opens on click only.
  - `'hover'`: sets `trigger="click hover"`. Hover opens after ~`150ms` and closes after leaving trigger + panel for ~`100ms`; clicking also toggles (the first click after hover-open absorbs the echo instead of closing). Coarse pointers (`pointer: coarse`) automatically switch to tap-to-toggle.
- Icon dropdowns always include `arrow-point-at-center`, so the bubble arrow points precisely at the icon center.
- The `version` badge accepts a string or `{ text, href? }` and renders after top nav links and before search. It hides at `<=768px` to keep the top bar compact.

## Styling with Tailwind CSS

OASPress does not bundle Tailwind, but styles flow through Vite's PostCSS pipeline: configure the PostCSS plugin in the content directory (next to `oaspress.config.ts`) and import Tailwind from the optional site stylesheet `assets/site.css` — no framework config changes needed. Framework baseline styles (`@oas-ui/theme` tokens and docs baseline) load first and `assets/site.css` loads last, so Tailwind covers your own page content and Light DOM styling.

### Tailwind CSS v4 (recommended)

Install `tailwindcss` and `@tailwindcss/postcss`, then create `postcss.config.mjs` in the content directory:

```js
export default {
  plugins: {
    '@tailwindcss/postcss': {},
  },
}
```

In `assets/site.css`, import only the theme and utilities layers — **skip preflight** — map the `--oas-*` variables to Tailwind colors, and make `dark:` follow the site's `html.dark`:

```css
@layer theme, base, components, utilities;
@import "tailwindcss/theme.css" layer(theme);
@import "tailwindcss/utilities.css" layer(utilities);
/* If content files are not auto-detected, point at them explicitly (relative to this CSS file) */
@source "../**/*.{md,html,ts,js,mjs}";

@custom-variant dark (&:where(.dark, .dark *));
@theme inline {
  --color-oas-primary: var(--oas-color-primary);
  --color-oas-bg: var(--oas-color-bg);
  --color-oas-surface: var(--oas-color-bg-elevated);
  --color-oas-text: var(--oas-color-text-primary);
  --color-oas-muted: var(--oas-color-text-secondary);
  --color-oas-border: var(--oas-color-border);
}
```

You can then use utilities such as `bg-oas-surface text-oas-text border-oas-border` in custom HTML pages or raw HTML inside Markdown; colors reference CSS variables and switch automatically between light and dark themes.

- **Do not import preflight** (`tailwindcss/preflight.css`): its global reset would override the framework's typography;
- **Tailwind only reaches the Light DOM**: oas-ui component internals live in Shadow DOM, so utilities cannot style them; keep customizing components with `--oas-*` variables or `::part(...)` (see the oas-ui components notes in [Writing pages](/en/guide/authoring)).

### Tailwind CSS v3

Install `tailwindcss@3`, `postcss`, and `autoprefixer`, then create `postcss.config.js` and `tailwind.config.js` in the content directory:

```js
// tailwind.config.js
export default {
  content: ['./**/*.{md,html,ts,js,mjs}'],
  darkMode: ['class'],
  corePlugins: { preflight: false },
  theme: {
    extend: {
      colors: {
        'oas-primary': 'var(--oas-color-primary)',
        'oas-bg': 'var(--oas-color-bg)',
        'oas-surface': 'var(--oas-color-bg-elevated)',
        'oas-text': 'var(--oas-color-text-primary)',
        'oas-muted': 'var(--oas-color-text-secondary)',
        'oas-border': 'var(--oas-color-border)',
      },
    },
  },
}
```

Import `@tailwind base; @tailwind components; @tailwind utilities;` in `assets/site.css` (`preflight: false` keeps the reset from overriding the baseline typography).

## Locales `locales`

Each key in `locales` defines a URL prefix segment: `root` is the default locale (no prefix, content at the top level of `contentDir`); other keys such as `en` or `ar` serve `/<key>/...` from `contentDir/<key>/`.

Rules:

- **An explicit `root` key enables multi-locale mode.** A legacy object like `{ 'zh-CN': { label: '简体中文' } }` without `root` stays in single-locale mode.
- Keys must be URL-safe segments matching `/^[A-Za-z][A-Za-z0-9_-]*$/` (letter first, then letters/digits/underscore/hyphen); invalid keys throw an error.
- `html lang`: `option.lang` first; root falls back to top-level `lang`; other locales default to the key itself (`'en'`).
- `dir`: `option.dir` first; root falls back to top-level `dir` then `lang` derivation; other locales derive from `lang`. RTL primary tags: `ar / he / fa / ur / ps / sd / ug / yi / dv / ckb / ks`.

Each `LocaleOption` supports:

| Field | Type | Fallback |
| --- | --- | --- |
| `label` | `string` (required) | Display label in the language switcher |
| `lang` | `string` | Fallback chain above |
| `dir` | `'ltr' \| 'rtl'` | Fallback chain above |
| `title` | `string` | Top-level `title` |
| `description` | `string` | Top-level `description` |
| `nav` | `NavItem[]` | Top-level `nav` (explicit per-locale config recommended) |
| `sidebar` | `SidebarGroup[]` | Top-level `sidebar` (links get locale prefix added) |
| `footer` | `string \| FooterConfig` | Top-level `footer` |
| `ui` | `Partial<UiStrings>` | Overrides keys on the built-in strings (17 built-in languages following the component library; uncovered languages fall back to English) |

::: warning Link prefixes: automatic in config, manual in Markdown body
- Links in `nav`, `sidebar`, and `footer` config are locale-relative (`/guide/getting-started`), and non-root locales automatically prepend the prefix (e.g. `/en/guide/getting-started`, and `'/'` becomes `'/en'`). Links already carrying that prefix, `http(s):`, protocol-relative `//` URLs, `#` hashes, `mailto:`, and `tel:` stay unchanged.
- **Links inside Markdown body are emitted by markdown-it as written and do NOT get the locale prefix added.** In `docs/en/guide/...` body text, write `/en/guide/getting-started` (or an explicit English route) to link to an English page.
- **Avoid dead sidebar links**: if a locale only translates some pages, list only pages that actually exist in that locale's `sidebar` and `nav`. Falling back to the root sidebar prefixes untranslated routes into dead links. When switching language from a page without a translation, the switcher lands on the target locale's home page.
:::

`ui` override example (`UiStrings` common keys):

```ts
locales: {
  root: { label: '简体中文', lang: 'zh-CN' },
  en: {
    label: 'English',
    lang: 'en',
    ui: {
      tocHeading: 'Table of contents',
      searchNoResults: 'No results for "{query}"', // supports {query}
      backHome: 'Back to home',
    },
  },
}
```

All 34 built-in `UiStrings` keys:

```text
tocHeading, pagerPrev, pagerNext, themeLabel, themeAuto, themeLight, themeDark,
versionRelease, headingAnchorLabel, backTop, notFoundTitle, notFoundText, backHome,
home, breadcrumbLabel, footerLinksLabel, skipToContent, sidebarNavLabel, pagerNavLabel,
copy, copyCodeLabel, langSwitchLabel, searchLabel, searchTooltip, searchPrompt,
searchNoResults, searchPreparing, searchUnavailable, searchLoadFailed, otherGroup,
taskCompletedLabel, taskIncompleteLabel, editLink, lastUpdated
```

## Multi-version docs `versions`

`versions` (site-level) lets archived versions live alongside the current one:
local versions provide `label` + `prefix` + `dir` (content directory relative to
the config file directory); external versions provide `label` + `href`;
`dir` and `href` are mutually exclusive. Once set, the top-bar version badge is
upgraded into a **version switcher dropdown** (current item checked; the first
menu entry is always the current version). Without `versions` the plain
`version` badge behavior is preserved unchanged.

```ts
versions: {
  // Current version display label; falls back to version.text, then 'latest'
  currentLabel: 'v1.2',
  items: [
    { label: 'v0.9', prefix: 'v0.9', dir: './versions/v0.9' },
    { label: 'Legacy site', href: 'https://v0.example.com/' },
  ],
}
```

Routing (version prefix sits **after** the locale prefix, orthogonal to locales):

| Page | Root locale | Non-root locale (version dir has an `en/` subdirectory) |
| --- | --- | --- |
| Current version | `/guide/a` | `/en/guide/a` |
| Local version (prefix = `v0.9`) | `/v0.9`, `/v0.9/guide/a` | `/en/v0.9`, `/en/v0.9/guide/a` |

- **Version directory layout** matches a regular `contentDir` (`.md` / `.html`
  files; top level is the default locale, `en/` etc. are locale subdirectories);
  non-page directories such as `assets/` are not scanned; static assets come from
  the shared top-level `public/`.
- **Validation** (clear errors thrown at config load): non-empty `label` required;
  `dir` and `href` mutually exclusive; `prefix` must match
  `/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/` and must not clash with any locale key
  (including `root`) or another version; external `href` must start with
  `http(s)://` or `/` and must not repeat. A local version `prefix` must also
  not share a name with any top-level main-content route segment (including the
  first segment below locale directories): the build and dev startup fail with
  a clear error on such conflicts, while a dev hot-reload hitting a conflict
  keeps the running server and prints a warning instead.
- **Version page shell**: sidebar / pager / breadcrumb stay inside the version
  space (sidebar links get the version prefix, then the locale prefix;
  `item.sidebar` may override the sidebar for that version, falling back to the
  top-level `sidebar`); breadcrumb and brand link point at the version home;
  top-bar `nav` and footer keep pointing at the main site.
- **Version switcher**: each menu target follows the fallback chain "same-locale
  counterpart page → same-locale version home → root-locale version home → the
  first real route of that version", validated against the route set at every
  step and always resolving to a real route (an empty version directory simply
  gets no menu entry; zero dead links); checked state and trigger
  label re-sync after SPA navigations; external entries open in a new window.
- **SEO**: version pages emit canonical / og:url with the versioned path, enter
  `sitemap.xml`, and are indexed by Pagefind; `llms.txt` / `llms-full.txt` and
  per-page `.md` mirrors stay focused on the current version (version pages are
  excluded from llms and emit no mirror alternate).
- **Main scan exclusion**: version directory subtrees (inside or outside
  `contentDir`) are excluded from the main content scan, so each archived version
  is built exactly once under `/<prefix>/...`; the build-time dead-link check
  covers every rendered link on version pages.
- **dev support**: version routes render live; `.md` / `.html` changes inside
  version directories (even outside `contentDir`) follow the same hot-update
  path; config hot-reload picks up `versions.items` changes automatically.
- Version content comes from local directories or external links; the framework
  does **not** auto-build from git branches (check out the branch in CI and hand
  the directory to `dir` when needed).

## Sub-path deployment (`base`)

This site defaults to root-path deployment on its primary domain `https://oaspress.dev`
(`base` unset). Configure `base` (site-level) only when not using a custom domain
and mounting under a sub-path such as a GitHub Pages project site
`https://<user>.github.io/<repo>/`. Unset (the default) means root-path deployment.

```ts
export default {
  // Primary domain root deployment (default): siteUrl is the origin root, no base; canonical e.g. https://oaspress.dev/guide
  siteUrl: 'https://oaspress.dev',
  // Sub-path fallback only (without a custom domain):
  // siteUrl: 'https://<user>.github.io', base: '/oaspress/' (canonical e.g. https://<user>.github.io/oaspress/guide)
} satisfies DocsConfig
```

Normalization and validation (applied while loading the config):

- `'oaspress'` / `'/oaspress'` / `'/oaspress/'` all normalize to `'/oaspress/'`;
  multi-level prefixes like `'/docs/v2'` normalize to `'/docs/v2/'` and repeated
  slashes collapse;
- empty strings / `'/'` / non-strings are treated as unset (root path);
- full URLs (`://`), `.` / `..` segments, backslashes, control characters, and
  `?` / `#` throw a clear config error — put the domain part in `siteUrl`.

Behavior:

- **Flat output + mount model**: `build` output stays flat inside `outDir` (no
  extra base directory inside the artifacts); mount the whole output directory
  under the server sub-path (GitHub Pages project sites, Nginx sub-path aliases,
  etc.).
- **All outbound site URLs get the prefix**: nav / sidebar / pager / breadcrumb /
  hero / favicon / version badge / social links / footer, client scripts and CSS,
  the search index entry, canonical / og:url / og:image / hreflang / markdown
  mirror alternate, sitemap `<loc>`, the robots Sitemap line, llms links, and
  root-absolute `link[href]` / `script[src]` in custom head tags (external links
  and hashes pass through). Internal core routes (locale and version prefixes,
  pager derivation, breadcrumb resolution, `aria-current` matching) never carry
  the base and behave exactly like root-path deployments.
- **Servers strip the prefix**: dev / preview strip the base prefix from requests
  and hand the core route to the existing pipeline; `/` and the base without its
  trailing slash 302 to `<base>/`; page requests outside the base 302 back to the
  prefixed path; Vite internal paths and `/pagefind/*` are untouched.
- **Client closes the loop**: every page carries `<html data-base>`; SPA
  navigation, language switching, version switching, and search-result jumps all
  land on real prefixed routes; lazy-loaded chunks and the Pagefind index load
  fine under the sub-path.
- **Dead-link check**: prefixed links are stripped back to core routes before
  validation, so both spellings map onto the flat artifacts; root-absolute
  markdown links and image `src` get the prefix automatically at build time,
  so a green build means real links on the live host.
- **Markdown bodies get the prefix automatically**: root-absolute in-site links
  and image `src` in markdown bodies (e.g. `/guide/x`, `/img.png`) are prefixed
  with the base by the build-time render rules; external `https:` links,
  protocol-relative `//`, relative paths `./x` / `x`, and `#hash` anchors pass
  through unchanged. Custom `.html` pages are emitted as-is — write relative
  paths or prefix in-site references yourself.
- **Custom-domain root deployment**: leave `base` unset when binding a dedicated
  domain.

## Complete configuration example

```ts
import type { DocsConfig } from 'oaspress'

export default {
  title: 'OASPress',
  description: 'Native, framework-agnostic documentation site framework',
  lang: 'zh-CN',
  siteUrl: 'https://oaspress.dev',
  favicon: '/favicon.svg',
  logo: '/logo.svg',
  ogImage: '/og-image.png',
  author: 'OpenAppSys',
  search: true,
  shellLayout: 'sidebar-first',
  sidebarTreeLines: false,
  langSwitch: 'icon',
  themeSwitch: 'icon',
  switchTrigger: 'hover',
  version: { text: 'v0.1.0', href: 'https://github.com/openappsys/oaspress/releases' },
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
        { text: 'Configuration reference', link: '/guide/configuration' },
      ],
    },
  ],
  footer: { text: 'oaspress', links: [{ text: '快速开始', link: '/guide/getting-started' }] },
  locales: {
    root: { label: '简体中文', lang: 'zh-CN' },
    en: {
      label: 'English',
      lang: 'en',
      description: 'A native, framework-agnostic documentation site framework',
      nav: [{ text: 'Guide', link: '/guide/getting-started' }],
      sidebar: [
        {
          text: 'Guide',
          items: [
            { text: 'Getting started', link: '/guide/getting-started' },
            { text: 'Configuration reference', link: '/guide/configuration' },
          ],
        },
      ],
    },
    ar: {
      label: 'العربية',
      lang: 'ar', // dir derived as rtl
      nav: [{ text: 'الرئيسية', link: '/' }],
      sidebar: [{ text: 'الدليل', items: [{ text: 'مقدمة', link: '/' }] }],
    },
  },
} satisfies DocsConfig
```

Continue to [Writing pages](/en/guide/authoring) or [Build & deployment](/en/guide/deployment).
