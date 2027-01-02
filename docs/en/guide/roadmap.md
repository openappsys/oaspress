---
title: Non-goals & roadmap
description: Explicit non-goals of the current milestone, the complete list of known limitations, and candidate directions for the next milestone
---

# Non-goals & roadmap

Setting boundaries matters as much as shipping features. This page lists what the current milestone explicitly does not do, the known limitations of the current implementation, and candidate directions for later milestones — so you can tell whether your need is "not built yet" or "not planned".

## Current milestone non-goals

The following three items are candidate directions for later milestones and are **not** part of the current built-in scope (current state and reversal path noted with each):

1. **An npm plugin marketplace with versioned plugins** — the basic lifecycle hooks are supported (`transformHead` / `transformHtml` / `buildEnd` and `markdown.config`, see the [Configuration reference](/en/guide/configuration)), but the ecosystem for distributing, naming, and versioning plugins is out of the current built-in scope.
2. **MDX / component-style markdown extensions** — markdown bodies can already contain raw HTML and `<oas-*>` tags and reference page-level module scripts (see [Writing pages](/en/guide/authoring)), which covers the main "run components in the body" scenarios; a complete component-mixing syntax system is not part of the current version.
3. **Archived versions built automatically from git branches** — multi-version docs are already supported in two forms, local directories and external links (see `versions` in the [Configuration reference](/en/guide/configuration)); you supply archived content as a local directory or an external link, and the framework does not pull git branches automatically. The reversal path is clear: when needed, check out the historical branch in CI and hand the directory to the `dir` option — no framework change required.

## Known limitations (current implementation)

Below is the honest list for the current implementation. Each entry includes a workaround; some are covered in more detail on their guide pages.

- **Narrow-screen top-bar trade-offs**: the version badge auto-hides at ≤768px (keeps the top bar uncluttered); mobile navigation is unified as the top-bar menu button + drawer, and the desktop sidebar hides.
- **Multi-version `prefix` naming**: avoid clashing with top-level main-content path segments (if the main content already has `v0.9.md` or a `v0.9/` directory, same-named routes resolve to the version directory first).
- **The top-bar menu button has no `aria-controls`**: under the multi-locale + mobile drawer architecture, the drawer panel is portaled away when open, and with `aria-controls` axe would flag it as invalid; open / closed state is expressed by `aria-expanded`.
- **Config hot-reload changing `host`**: if the new bind address makes the original browser URL unreachable, open the latest address printed in the terminal (the port stays the same, and when changing to a wildcard address the original address still works).
- **dev search startup window**: the index builds in the background at startup (seconds); until ready the palette shows a "preparing" message and allows retrying (see [Site search](/en/guide/search)). The shortcut label follows the root element's `data-platform` (`⌘K` on macOS), detected by the client at startup.
- **Literal `<mark>` in search excerpts**: excerpts split on exact `<mark>` markers, so a page's own literal `<mark>` text that happens to appear in an excerpt renders as a highlight (cosmetic only, no security impact).
- **Container parsing edges**: `:::` inside code fences is preserved verbatim; nesting pairs on a stack (write 3 colons on both levels to nest directly; an outer `::::` wrapping an inner `:::` is supported too); unclosed containers close gracefully at the end of their block / file and never swallow following content; unknown container names and stray `:::` are kept as plain text (see [Writing pages](/en/guide/authoring)).
- **Multi-locale fallbacks and dead links**: a prefixed locale's `sidebar` falls back to the top-level config by default, which turns untranslated pages into broken links — give each locale its own sidebar explicitly; the build-time dead-link check blocks them by default at `build`, with `ignoreDeadLinks` for genuine exceptions. When the current route has no counterpart translation, switching language lands on the target locale's home page. The built-in UI strings cover 17 languages; uncovered languages fall back to English (overridable with `ui`), and content copy remains the site's responsibility (see [i18n & RTL](/en/guide/i18n)).
- **Must be served over HTTP**: build asset references use page-relative paths and page-to-page routes use site-root-absolute paths — double-clicking files open over `file://` shows the static HTML, but component scripts and route jumps need an HTTP server (browsers restrict module scripts under `file://` by CORS); use `oaspress preview` or any static server (see [Build & deployment](/en/guide/deployment)).
- **dev first-frame styles are composed from `/docs.css`**: theme tokens → optional fallback / skins / glass skin styles (spliced in if the theme package exports that subpath, skipped otherwise) → the package baseline styles → optional site `assets/site.css` — same order and content as the build's stylesheet artifact.

## What's next

oaspress targets content sites — documentation, blogs, and API references — with both static builds and on-demand SSR. These directions are evaluated by product completeness; shipped capabilities are documented on the guide pages and in the CLI:

- Data-chart official plugin `oaspress-plugin-chart` — available since 0.1.2: the ```chart fence emits an `<oas-chart>` element (oas-ui's own SVG chart component, 11 chart types, token theming with instant dark-mode follow); the plugin is a pure syntax adapter with zero client code;
- A blog system (posts directory / RSS / tags & archive) — available since 0.1.3: `blog: {}` enables articles, paginated listings, tag archives, and an RSS 2.0 feed with identical behavior in all modes; see /guide/blog;
- Server observability & operations (delivered in 0.1.3): the `/healthz` endpoint, structured logging (`--log-format json`), a site-customizable 500 page (`500.md`), and reference-counted staging cleanup; see the `serve` section in /guide/deployment;
- Compiled component-mixed markup syntax (the "HTML + Custom Elements" approach already covers the main scenarios — see the non-goals above);
- OpenAPI / TSDoc-style API docs generation — OpenAPI plugin slated for 0.1.4;
- A one-shot conversion CLI migrating from other docs tools (with compatibility shims);
- A standalone `create-oaspress` scaffold package (`oaspress init` is already built in, so this can wait);
- Hosted SaaS / comments / collaborative editing: out of scope (no commercial SaaS route);
- Plugin versioning infrastructure (manifest compatibility declaration + CLI install-time checks) — slated for 0.1.4;
- **Diagrams and math** (Mermaid, D2, KaTeX): official plugins available (`oaspress-plugin-mermaid` / `oaspress-plugin-katex` / `oaspress-plugin-d2`) — install one package and add one `plugins` line. Mermaid renders on demand in the client (zero-runtime promise intact); KaTeX and D2 are build-time SSR with zero client JS (D2: text-to-diagram, zero JS delta even on pages with diagrams). See /guide/diagrams-math;
- **Theme customization experience**: oas-ui Design Tokens (CSS variables) are now surfaced with a real onboarding path — the [Theming](/en/guide/theming) guide covers token overrides, skin layers, and site-style injection ("retheme in 5 minutes" delivered);

**Release cadence**: the 0.1.x line keeps shipping patches and small enhancements, advancing toward v1.0 driven by real user feedback; this page and the CHANGELOG are updated with every release.
