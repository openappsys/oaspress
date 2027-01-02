---
title: Diagrams & Math
description: The four official plugins — Mermaid diagrams (client-side on-demand), D2 text diagrams (SSR), KaTeX math (SSR), and chart data visuals (zero client code) — this page itself is a live demo
head:
  - - style
    - {}
    - |
      .docs-content .mermaid {
        display: flex;
        justify-content: center;
        overflow-x: auto;
        white-space: pre;
        padding: 0.5rem 0;
      }
      .docs-content .mermaid svg {
        max-width: 100%;
        height: auto;
      }
---

# Diagrams & Math

oaspress's "zero client framework runtime" promise does not exclude rich content. Four official plugins, wired with one line:

- **`oaspress-plugin-mermaid` → client-side on-demand**: SSR emits a placeholder div (escaped source inlined); the render script is bundled into the client bundle (<3KB itself, a no-op with zero side effects on pages without diagrams), and the mermaid engine is split into chunks via dynamic `import()` fetched at first render — the zero-runtime promise stays intact;
- **`oaspress-plugin-katex` → SSR at build time**: formulas are rendered to static HTML + CSS (with MathML accessibility output) during `build` — pages carry **zero formula JavaScript**, the optimal shape for zero runtime; styles are injected only on formula pages automatically, and the katex assets are supplied by the plugin package itself.
- **`oaspress-plugin-d2` → SSR at build time, zero client JS**: text diagrams render to SVG during `build` (light and dark pairs that follow the site theme) — even diagram pages add zero JS;
- **`oaspress-plugin-chart` → zero client code**: the ```chart fence is adapted by a pure syntax layer into oas-ui's `<oas-chart>` custom element (11 chart types, token theming with instant dark-mode follow) — the plugin ships no client script at all; rendering is entirely the component library's job.

This page itself is rendered by that very recipe: the two diagrams and two formulas below come from this site's own implementation (dogfooding).

## Live demo: diagrams

```mermaid alt="Login decision flowchart"
flowchart TD
    A[Start] --> B{Is logged in?}
    B -->|Yes| C[Dashboard]
    B -->|No| D[Login page]
    D --> C
```

```mermaid alt="Request data sequence diagram"
sequenceDiagram
    participant U as User
    participant S as Server
    U->>S: Request data
    S-->>U: JSON response
    U->>S: Save changes
    S-->>U: 204 No Content
```

Without JavaScript (crawlers, disabled scripts) the placeholders above degrade into readable diagram source text — progressive enhancement, not blank space.

## Live demo: math

Inline formulas flow with the surrounding text: mass–energy equivalence $E = mc^2$ is one example.

A block formula (the Gaussian integral):

$$
\int_{-\infty}^{\infty} e^{-x^2} \, dx = \sqrt{\pi}
$$

Formula glyphs use `currentColor`, so they follow the site text color in dark mode automatically (see [Theming](/en/guide/theming)) — no extra handling needed.

## Why these two shapes

| | Mermaid | KaTeX |
| --- | --- | --- |
| When it renders | Client-side, on demand | Build-time SSR (once) |
| Rationale | The output is complex SVG; generating it in the client keeps dark-mode tracking and future interactivity | The output is deterministic static typesetting; doing it once at build is cheapest, pages carry zero formula JS |
| Zero-runtime promise | Compatible: the render script (<3KB itself) is bundled into the client bundle (a no-op on pages without diagrams); the mermaid ESM is split into chunks fetched at runtime | Optimal: only CSS + fonts loaded on demand, and only on formula pages |
| Pages without diagrams / formulas | Zero diagram requests | Zero requests |
| Failure mode | Runtime degrade (warning + source text preserved, page never breaks) | Build-time interception (syntax errors fail the build, nothing broken ships) |

## Setup: install + one line of plugins

```sh
pnpm add oaspress-plugin-mermaid oaspress-plugin-d2 oaspress-plugin-katex oaspress-plugin-chart
```

```ts
// oaspress.config.ts
import { mermaid } from 'oaspress-plugin-mermaid'
import { katex } from 'oaspress-plugin-katex'

export default {
  // ...rest of the site config
  plugins: [mermaid(), katex()],
} satisfies DocsConfig
```

Done. Each plugin package takes over the whole loop of the old hand-written recipe:

- **mermaid plugin**: overrides the fence renderer (mermaid fences → SSR placeholder divs, all other fences fall through to the built-in highlighter); the client render script is bundled into the client bundle (no page-level `<script>` reference needed), including on-demand rendering, dark-mode re-rendering and svg accessibility `<title>` injection;
- **katex plugin**: registers the math plugin (build-time rendering; syntax errors fail the build); injects the KaTeX stylesheet link automatically only on pages containing formulas (no page-level frontmatter head needed); the katex CSS and fonts are picked from the katex distribution at package build time and served automatically to `/katex/` in dev and build — no manual copying.

From then on, write ` ```mermaid ` fences and `$...$` / `$$...$$` formulas in your pages. Implementation details live in each package's README and the [GitHub source](https://github.com/openappsys/oaspress/tree/main/packages/plugin-mermaid).

## Mermaid usage notes

**The alt convention**: the fence info line accepts `alt="alternative text"` (as on the two diagrams at the top of this page); after client-side rendering it is injected as the svg `<title>` — mermaid's output svg carries `role="img"` but no alternative text, and injecting an accessible name is an accessibility hard requirement (axe `svg-img-alt`); without alt it falls back to "chart + type".

**No-JS fallback**: what is inlined into the placeholder div is the HTML-escaped source; without JavaScript (crawlers, disabled scripts) it shows readable source text — progressive enhancement, not blank space; the placeholder has no `<a href>`, so dead-link checks are unaffected.

**Dark-mode tracking**: the site theme state is carried by the `html.dark` class; the script watches that class and re-`initialize`s and redraws the whole batch on change (mermaid cannot re-theme rendered diagrams at runtime; `mermaid.render` is not concurrency-safe, so `await` one diagram at a time; the source is cached before the first render so re-renders don't read svg inner text).

**Placeholder styles** (optional site customization, in use on this page): the plugin does not decide alignment and overflow strategy for your site; when needed, add this to the page frontmatter `head` or the site `site.css`:

```css
.docs-content .mermaid {
  display: flex;
  justify-content: center;
  overflow-x: auto;
  white-space: pre;
  padding: 0.5rem 0;
}
.docs-content .mermaid svg {
  max-width: 100%;
  height: auto;
}
```

## D2 text-to-diagram

The official plugin `oaspress-plugin-d2` (one line: `plugins: [d2()]`) differs from mermaid in when rendering happens: ` ```d2 ` fences are rendered into inline SVG **at build time** by d2 (the official WASM build) — published pages carry **zero client-side JavaScript**, so no-JS environments (crawlers, printing, disabled scripts) see the full diagram directly; mermaid renders on demand in the browser (engine shipped as a split chunk) — choose per page whether you want a diagram runtime.

Live example — architecture diagram (Chinese labels go straight into the SVG, verifying CJK rendering):

```d2
客户端: 浏览器
网关: API 网关
服务: 业务服务
数据库.shape: cylinder
客户端 -> 网关: HTTPS 请求
网关 -> 服务: 路由转发
服务 -> 数据库: 读写
```

Live example of the `alt` convention (write `alt="alternative text"` on the fence info line; injected as the svg `<title>` with `role="img"`, same convention as the mermaid plugin):

```d2 alt="Release pipeline"
提交 -> 构建: push
构建 -> 测试: 产物
测试 -> 部署: 全部通过
测试 -> 提交: 失败，修复后重新提交
```

**Failure mode**: syntax errors never break the build — the diagram position outputs an error block (`oaspress-d2-error`, with d2 diagnostics) and the rest of the page is unaffected. **Dark mode**: every diagram is rendered twice at build time (light/dark variants) and toggled by the site theme (`html.dark`); exactly one variant is in the accessibility tree at a time. **License**: the plugin bundles the official d2 WASM build (MPL-2.0, unmodified); the NOTICE file ships with the package. To write your own plugin (the fence renderer, pageHead and transformHtml are all hook points), see [Write your first plugin](/en/guide/plugin-author).

## Chart data charts

The official plugin `oaspress-plugin-chart` (one line: `plugins: [chart()]`): a ` ```chart ` fence holds an oas-chart component dialect JSON (`type` / `data` / `options`) and outputs an `<oas-chart>` element at build time — a pure syntax adapter with **zero client-side code and zero third-party engine**; the chart is rendered by the self-developed SVG chart component from the site's `@oas-ui/ui` (>=2.7.3, 11 chart types, upgraded automatically on SPA insertion). All colors follow the site design tokens (live light/dark following), `"options": { "label": true }` turns on persistent data labels in one line, and pages without charts make zero chart requests.

Live example — bar chart (fence info line `alt="alternative text"` → element `aria-label`, same convention as the mermaid plugin; no on-canvas numbers by default, readings come from the built-in axis ticks):

```chart alt="Quarterly revenue bar chart"
{
  "type": "bar",
  "data": {
    "labels": ["Q1", "Q2", "Q3", "Q4"],
    "series": [{ "name": "Revenue", "data": [12, 19, 8, 15] }]
  }
}
```

Live example — line chart (`"options": { "label": true }` turns on persistent data labels in one line, values printed right at the data points):

```chart
{
  "type": "line",
  "data": {
    "labels": ["Mon", "Tue", "Wed", "Thu", "Fri"],
    "series": [{ "name": "Visits", "data": [42, 58, 35, 71, 63] }]
  },
  "options": { "label": true }
}
```

**Failure mode**: config JSON parse failures / non-object payloads never break the page — the position degrades to an error block (`oaspress-chart-error`) and the rest of the page is unaffected; invalid data falls through to the component's built-in empty state.

## KaTeX usage notes

**Syntax**: `$E = mc^2$` inline (flows with the surrounding text), `$$...$$` block (its own paragraph, centered).

**Per-page injection**: the plugin uses a marker core rule during rendering to detect whether the page contains math tokens (`math_inline` / `math_block` etc.) and returns the KaTeX stylesheet link only for those pages — pages without formulas fetch zero KaTeX assets, the automated form of the old "page-level frontmatter head" recipe.

**Asset supply**: `publicAssets` contains only `katex.min.css` and `fonts/` (the font-face declarations in the CSS load on demand; a formula page typically fetches only about 4 woff2 files; font paths inside the CSS are relative to `fonts/`, so copying the directory structure as-is needs no CSS edits).

## Prefer a hand-written recipe?

The plugin packages have the three pitfall points of the old hand-written recipe built in; writing it yourself they come back: **the KaTeX plugin is CJS** (unwrap `.default` before `md.use`, otherwise `plugin.apply is not a function`); **page head entries are `[tag, attrs?, content?]` tuples** (object shapes are skipped silently, no error at all); **katex assets must be picked and placed by hand** (copy only `katex.min.css` + `fonts/`, the full font set is fine). The plugin sources are a ready-made reference implementation, see [GitHub](https://github.com/openappsys/oaspress/tree/main/packages/plugin-katex).

## Failure modes

- **KaTeX: intercepted at build time.** The plugin defaults to `throwOnError` — a misspelled macro or syntax error throws during `build`, so a broken site can never ship; fix and rebuild.
- **Mermaid: runtime degrade (devWarn).** A diagram that fails `parse` (`suppressErrors: true`) logs a `console.warn` with a first-line summary for locating it; the placeholder keeps the readable source text and the rest of the page is unaffected; an unexpected `render` throw is caught and degrades the same way (double safety net).
- **Theme switching:** mermaid cannot re-theme rendered diagrams at runtime — watch for changes of the `html.dark` class (how oaspress carries theme state), re-`initialize`, and redraw the whole batch; `mermaid.render` is not concurrency-safe, so always `await` one diagram at a time; cache the source before the first render (afterwards the placeholder holds an svg, and re-reading `textContent` yields svg inner text and a false parse failure).

Further reading: [Configuration reference](/en/guide/configuration) (the `plugins` field), [Writing pages](/en/guide/authoring) (page scripts and asset mechanics), [Theming](/en/guide/theming) (dark variables and theme state).
