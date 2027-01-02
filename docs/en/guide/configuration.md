---
title: Configuration reference
description: Types, defaults, and behavior for every DocsConfig field, including layout, spacing, locales, SEO, and build guards
---

# Configuration reference

The config file defaults to `oaspress.config.ts` and must default-export a `DocsConfig` object. `loadConfig` applies runtime defaults and validates key fields: `sidebar` must be an array (otherwise loading throws), `title` defaults to `'文档站'`, `lang` to `'zh-CN'`, `contentDir` to `'.'`, and `outDir` to `'dist'`.

In `dev`, editing the config file (or a local file it imports) automatically reloads it, closes the old server in-process, recreates the server with the new config, and refreshes the browser page (sidebar, navigation, appearance, spacing, `contentDir`, and `host` all apply automatically; CLI `--host` wins over config `host`). On syntax errors the running server is left untouched and only a terminal warning is printed, recovering on the next valid save.

## Field reference

This table covers all 38 `DocsConfig` fields. Fields marked "site-level" are set once at the top level and apply to all locales.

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
| `host` | `string` | `'127.0.0.1'` (explicit `'localhost'` is normalized too) | `dev` / `preview` / `serve` bind address (loopback-only default; same semantics in all three); CLI `--host` wins |
| `siteUrl` | `string` | — | Canonical site origin (trailing slashes stripped). Write the protocol + domain root only; the deployment path prefix is expressed by `base` (never duplicate the path in both) |
| `base` | `string` | — | Sub-path deployment prefix (site-level), e.g. `'/oaspress/'`; unset means root-path deployment. Leading/trailing slashes are normalized automatically; only in-site path prefixes are accepted — full URLs, `.` / `..` segments, backslashes, control characters, `?` / `#` throw a config error. See "Sub-path deployment (`base`)" below |
| `llms` | `boolean \| LlmsOptions` | `true` | Emit llms files and per-page `.md` mirrors; `false` disables all |
| `author` | `string` | — | Author written into page JSON-LD `author` |
| `search` | `boolean` | `true` | Pagefind site search; `false` skips indexing and hides the search entry |
| `blog` | `BlogConfig` | — | Blog system (site-level): `{ dir?, postsPerPage?, rss?, rssLimit? }` — article pages, paginated listings, tag archives, and an RSS 2.0 feed; `blog: {}` enables it (defaults `dir: 'posts'`, `postsPerPage: 10`, `rss: true`, `rssLimit: 20`); orthogonal to locales (each locale gets its own `<locale>/<dir>/`). Unset means a `posts/` directory routes as normal pages — see the [Blog](/en/guide/blog) guide |
| `flatHtml` | `boolean` | `false` | Flat HTML output switch (site-level): when enabled, `build` additionally writes a `<route>.html` file next to each directory-style `index.html` (byte-identical content; the root route `/` already is `index.html` and `404.html` is flat by nature, so neither is duplicated); off by default, the output layout stays exactly as before |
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
| `plugins` | `OaspressPlugin[]` | — | Site plugin array (the single extension contract, site-level, executed serially in array order): lifecycle hooks `transformHead` / `transformHtml` run identically in `dev` and `build`; `buildEnd` runs only once in `oaspress build` after all artifacts are written and the dead-link check passes (never in `dev`); content-capability hooks `markdownIt` / `clientScripts` / `head` / `pageHead(env)` / `publicAssets` plug into the same array. A throwing hook fails the build with an error that names the plugin and the cause; editing plugin function bodies in `dev` reloads automatically — see "Plugins and lifecycle hooks" below |
| `versions` | `VersionsConfig` | — | Multi-version docs (site-level): local versions `{ label, prefix, dir, sidebar? }` or external links `{ label, href }` (`dir` and `href` are mutually exclusive). Upgrades the top-bar version badge into a version switcher dropdown; version prefixes sit after the locale prefix (`/v0.1/...`, `/en/v0.1/...`); when unset the plain `version` badge behavior is preserved unchanged — see "Multi-version docs (`versions`)" below |

## Choosing an extension mechanism: `markdown.config` / `plugins`

oaspress's extension channels have non-overlapping responsibilities; they compose freely:

| I want to… | Use | Form |
| --- | --- | --- |
| Wire an existing markdown-it plugin (new syntax, custom render rules) | `markdown.config(md)` | In-config hook, site-managed |
| Add content capabilities or lifecycle extensions in one line (diagrams, math, head / HTML / post-build artifacts) | `plugins: [...]` | Contract objects exported from npm packages or inline site objects (`OaspressPlugin`), mixed in one array |

How they relate: `plugins` is the **single** extension contract — content-capability hooks (`markdownIt` / `clientScripts` / `head` / `pageHead(env)` / `publicAssets`) and lifecycle hooks (`transformHead` / `transformHtml` / `buildEnd`) share one array, from npm packages or inline objects alike; `markdown.config` is the lower-level direct markdown-it channel for lightweight cases that only touch markdown rendering. Head injection order: config-level `head` → plugin static `head` → plugin per-page `pageHead` → `transformHead` → page frontmatter `head`. Official plugins: see [Diagrams & Math](/en/guide/diagrams-math).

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
import type { DocsConfig, OaspressPlugin } from 'oaspress'

const analytics: OaspressPlugin = {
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

const banner: OaspressPlugin = {
  name: 'banner',
  // Receives the full HTML and returns new HTML (may be async; a non-string return is a no-op)
  transformHtml(html, ctx) {
    // ctx.route: the page's canonical route (e.g. /guide/a); the 404 page is always '/404'
    const notice = `<div class="site-banner">Maintenance notice</div>`
    return html.replace('</main>', `${notice}\n</main>`)
  },
}

const feed: OaspressPlugin = {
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
  objects — whitelisted shallow construction keeps hook function references and
  `head` / `clientScripts` / `publicAssets` data as-is; an entry with no `name`
  and no hook or capability field at all is skipped. Invalid content-capability
  fields (bad `clientScripts` / `publicAssets` shapes) fail config loading with
  an index- and name-positioned error.
- **Division of labor vs `markdown.config`**: markdown-it plugins / renderer rule
  overrides (the markdown source → body HTML pipeline) belong in
  `markdown.config(md)`; extensions to the final HTML / head / build output and
  content capabilities (client scripts, static assets) belong in `plugins`. Both
  can coexist.

## Page frontmatter

Each page's leading `---` block is parsed as **standard YAML** (nested config works the same way as in the site config); unknown keys are ignored and mistyped fields follow the rules below (they never fail the build). Markdown pages and custom `.html` pages support the same set of fields.

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `title` | `string` | first h1 → route | Page title (`<title>` and og:title) |
| `description` | `string` | site description | Page description (meta and og:description) |
| `date` | `string` (ISO date) | required for blog articles | Publication date of a blog article: a missing or invalid value fails the build at startup with the file path. Prefer plain date strings (`2027-01-15`); datetimes render as the UTC calendar day and may shift across time zones |
| `draft` | `boolean` | `false` | `draft: true` excludes a blog article end-to-end from `build` / `serve` (no page, listing, feed, sitemap, or llms entries); `dev` renders it with a "Draft" badge and `noindex` |
| `tags` | `string[]` | — | Blog article tags; rendered as tag archives, deduplicated preserving order at build time |
| `slug` | `string` | file name | Route override for a blog article: rewrites the whole page route to `<locale>/<dir>/<slug>` (must be a single route segment; path separators and control characters are rejected at build time) |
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
      { text: 'Diagrams & Math', link: '/guide/diagrams-math' },
      { text: 'Custom page', link: '/custom-page' },
    ],
  },
  { text: 'GitHub', link: 'https://github.com/openappsys/oaspress' },
],
```

- Links starting with `http://` or `https://` open in a new tab with `target="_blank" rel="noopener noreferrer"`.
- Internal links use the client SPA router (same-origin, extensionless or `.html`, non-hash). Group dropdown items and triggers sync `aria-current="page"`.
- Group dropdown interaction and accessibility are built into the `oas-dropdown` / `oas-menu` components: click to toggle, `↑` / `↓` / `Home` / `End` keyboard navigation, `Enter` to select, `Esc` to close and return focus to the trigger, click-outside to close, with `aria-haspopup` / `aria-expanded` synced automatically; menu items are `role="menuitem"` (in-site items render as real `<a>` elements), and the bubble arrow points precisely at the trigger button center.
- At `≤768px` narrow widths, group dropdowns and single links hide together (navigation moves to the sidebar drawer) so the top bar never overflows.
- Convention: group children must provide a `link` (children without `link` are dropped at render time); when both `link` and `items` are given, it is treated as a group.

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
- **Shape**: one group level with link lists inside — not a multi-level tree (express deeper levels with multiple groups or child-group prefixes).
- **The current-page highlight is not color-only**: the current page's `<a>` carries `aria-current="page"` (at most one), with heavier font weight, a soft capsule background, and a short indicator bar on the capsule's left edge.
- **Groups expand and collapse independently**: each group toggles via its own header button (no global collapse-all switch); on desktop the group containing the current page starts expanded, and SPA navigations / language switches take the union of "previously expanded ∪ the new page's initial expansion" — groups you expanded manually survive across pages.
- **Mobile moves into the drawer**: the same sidebar moves into an `oas-drawer` drawer on mobile (opened by the top-bar menu button, closed by Esc / the mask, auto-collapsed before SPA navigation); touch targets and font sizes inside are enlarged via the component's public CSS variables (`--oas-sidenav-link-min-height` / `--oas-sidenav-link-font-size` etc.) — site styles set the variables on the host instead of touching component-internal class names. When the site has no sidebar at all (`sidebar: []` and no locale provides one), the sidebar column and the drawer entry are not rendered — no empty rail line, no empty drawer.
- **Tree line customization**: with `sidebarTreeLines` enabled, the connector line color / gap can be customized with `--oas-sidenav-guide-color` / `--oas-sidenav-guide-pad` (pure style, works without JS too).

## Shell, spacing, and theme controls

### Shell layout `shellLayout` (site-level)

| Value | Structure | Default max width |
| --- | --- | --- |
| `'topbar'` (default) | Full-width top bar above left nav / main / right TOC | `1280px` |
| `'sidebar-first'` | Full-height left rail (brand on top, nav below), sticky top bar on the right above main + TOC | `1440px` |

On mobile (`<=768px`) both layouts hide the desktop sidebar and use the top-bar menu button plus an `oas-drawer` drawer.

Both shells share the same shell components and routing logic: the footer / pager / TOC / SPA navigation / language switching (including the brand link label and home address) behave identically; the top bar's bottom border is a constant 1px (it does not change with scrolling), and in `'sidebar-first'` the brand underline and the top-bar underline run through on the same horizontal line (a T junction, mirrored automatically in RTL). On wide screens the whole column group is centered inside the content shell, the inner gaps between columns do not stretch as the screen widens, and the outer whitespace stays left/right symmetric — the shell width is adjusted uniformly via `spacing.maxWidth` (see the next section).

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

You can also skip the config and override the table's public CSS variables directly (in site styles, an inline `<style>`, or `document.documentElement.style`); when config and variables stack, the cascade decides the order, and the variable channel needs no build artifacts. When the config takes effect, the page `<head>` emits a `<style data-docs-spacing>` tag (containing only configured, valid keys); the pure CSS variable channel does not need that tag.

The framework keeps the top bar aligned: in `'topbar'` the logo aligns with the sidebar's left edge and the right-side controls align with the TOC's right edge; in `'sidebar-first'` the right top bar's first item aligns with the main content's left edge and the trailing area aligns with the TOC's right edge — spacing adjustments never break the alignment. Mobile honors `pageMargin` as well; the sidebar and TOC column widths are hidden on mobile, take no part in the layout, and cause no horizontal overflow.

### Language & theme controls (site-level)

- `langSwitch` and `themeSwitch` are independent: `'dropdown'` uses a borderless `oas-select`; `'icon'` uses an icon button plus `oas-dropdown` (built-in `translate` glyph for language, sun/moon icon for theme with a three-state `auto` / `light` / `dark` menu).
- `switchTrigger` applies only to `'icon'` language and theme dropdowns:
  - `'click'` (default): opens on click only.
  - `'hover'`: sets `trigger="click hover"`. Hover opens after ~`150ms` and closes after leaving trigger + panel for ~`100ms`; clicking also toggles (the first click after hover-open absorbs the echo instead of closing). Coarse pointers (`pointer: coarse`) automatically switch to tap-to-toggle; keyboard focus + Enter / Escape always work.
- Icon dropdowns always include `arrow-point-at-center`, so the bubble arrow points precisely at the icon center.
- The `version` badge accepts a string or `{ text, href? }` and renders after top nav links and before search. It hides at `<=768px` to keep the top bar compact.
- The page `<body>` carries `data-lang-switch` / `data-theme-switch` markers for the current appearance mode, which site styles can key off.

### Theme three-state and persistence

The top-bar theme control cycles between three states — "auto / light / dark" — and the mode persists in localStorage under `oaspress:theme`:

- **`auto` (default)**: follows the system `prefers-color-scheme` and reacts live when the system switches appearance;
- **`light` / `dark`**: fixed light / dark.

The theme is expressed as a `dark` class on the root element (following the oas-ui theme convention; component and site tokens all ship dark variants); the first frame applies it early via the layout's inline anti-flash script based on "stored value + system preference", so there is no white flash. Historical stored values `'dark'` / `'light'` match the three-state values — no migration needed on upgrade. Build-time page HTML cannot know the client's preference; the control's current value is filled in by the client at startup and after SPA navigations.

Color overrides: reference the CSS variable tokens from `@oas-ui/theme` in site styles (including the `html.dark` dark variants); do not hardcode colors.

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

The overall mechanics of multi-locale sites — the content directory convention, the link prefix rules (automatic in config, manual in the Markdown body), the language switching logic, `ui` string overrides, and RTL direction derivation — live on the dedicated [i18n & RTL](/en/guide/i18n) page; read it first, then come back for the field reference. This section keeps only the field quick reference:

Enable rule: **an explicit `root` key is required to enter multi-locale mode**; a legacy object like `{ 'zh-CN': { label: '简体中文' } }` without `root` stays single-locale. `locales` keys are URL prefix segments and must be URL-safe segments (starting with a letter, containing only letters, digits, underscores, or hyphens); invalid keys throw at config load time.

Each `LocaleOption` supports:

| Field | Type | Fallback |
| --- | --- | --- |
| `label` | `string` (required) | Display label in the language switcher |
| `lang` | `string` | `option.lang` first; root falls back to top-level `lang`; other locales default to the key itself (e.g. `'en'`) |
| `dir` | `'ltr' \| 'rtl'` | Explicit `option.dir` first; root falls back to top-level `dir`, then derives from `lang`; other locales derive directly from `lang` (the RTL language list is in [i18n & RTL](/en/guide/i18n)) |
| `title` | `string` | Top-level `title` |
| `description` | `string` | Top-level `description` |
| `nav` | `NavItem[]` | Top-level `nav` (explicit per-locale config recommended) |
| `sidebar` | `SidebarGroup[]` | Top-level `sidebar` (links get the locale prefix) |
| `footer` | `string \| FooterConfig` | Top-level `footer` |
| `ui` | `Partial<UiStrings>` | Overrides the built-in strings key by key (the built-ins follow the component library's 17 languages; uncovered languages fall back to English; the common keys with their zh / en built-in values are in [i18n & RTL](/en/guide/i18n)) |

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

## Build-time dead-link check

After `build` finishes writing all artifacts (page HTML, 404, static assets, the search index, etc.), a built-in internal dead-link check runs over the rendered output by default (a millisecond-level pure Node scan): a dead link fails the build and lists `[source route] href → reason` line by line (up to 100 lines), with process exit code 1 — catching broken links before they ship, in CI or before deployment.

- **Scan scope**: `<a href>` in every `.html` inside `outDir` (`pagefind/` and `.vite/` directories are skipped); text inside `<script>` / `<style>` / HTML comments never false-positives (fake links in code examples and tags inside script strings are not treated as links).
- **Validation rules**:
  - the target page route must really exist (including the 404 route and the `/x/index`, `/x.html` alias forms); relative paths (`./b`, `../c`) and root-absolute paths are resolved with browser URL semantics;
  - in-page `#anchors` must exist in the target page (URL-encoded anchors and HTML entities such as `&amp;` are supported);
  - links to static files (`/favicon.svg` copied from `public/`, `.md` mirrors, PDFs, etc.) must really exist;
  - external links (`https:` / `mailto:` / `tel:` or any other protocol) and protocol-relative `//` links are skipped.
- **dev is unaffected**: the dead-link check runs only at `build` time — write and preview freely in dev.
- **Exemptions (`ignoreDeadLinks`)**: `true` skips the check entirely; a string array is an exemption list — each pattern matches the link's full `href` or its path part (without hash / query) exactly, and a trailing `*` makes it a prefix match (e.g. `'/archive/*'` exempts every link under `/archive/`); empty-string patterns are filtered out. Multi-locale sites should give each locale a sidebar whose links all really exist, use precise list exemptions for genuine exceptions, and avoid blanket-skipping with `true`.

## Complete configuration example

```ts
import type { DocsConfig } from 'oaspress'

export default {
  title: 'OASPress',
  description: 'Native, framework-agnostic content site framework',
  lang: 'zh-CN',
  siteUrl: 'https://oaspress.dev',
  favicon: '/favicon.svg',
  logo: '/logo.svg',
  ogImage: '/og-image.jpg',
  author: 'OpenAppSys',
  search: true,
  shellLayout: 'sidebar-first',
  sidebarTreeLines: false,
  langSwitch: 'icon',
  themeSwitch: 'icon',
  switchTrigger: 'hover',
  version: { text: 'v0.1.3', href: 'https://github.com/openappsys/oaspress/releases' },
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
  footer: { text: 'oaspress', links: [{ text: 'Getting started', link: '/guide/getting-started' }] },
  locales: {
    root: { label: '简体中文', lang: 'zh-CN' },
    en: {
      label: 'English',
      lang: 'en',
      description: 'A native, framework-agnostic content site framework',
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
