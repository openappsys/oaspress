---
title: Site search
description: Pagefind build-time indexing, live search in dev, the Ctrl/Cmd+K palette, multi-language retrieval, and keyword highlighting
---

# Site search

Every site ships with full-text search out of the box and needs no search backend: the index is generated into static files at build time and loaded on demand only when the palette opens in the browser. To turn it off, set `search: false` in the config — the build skips indexing and the top bar no longer renders the search entry.

## How it works

Search has two halves, and your site needs no code for either:

**Build time (index generation)**: when `oaspress build` runs, the framework indexes `dist/` with Pagefind (installed automatically as an oaspress dependency, via its build-time Node API) after all pages are written, producing the `dist/pagefind/` directory (entry script + per-language indexes + wasm). The framework controls the indexing scope automatically:

- only each page's content area (`.docs-content`) enters the index — the top bar, sidebar, TOC, footer, and pager never participate, so navigation noise never shows up in results;
- `404.html` is excluded entirely;
- per-page `.md` mirrors and static assets are not HTML and naturally stay out.

**Client side (the search palette)**: the search entry in the top bar's trailing area opens an `oas-command` search palette (an oas-ui component). The component loads on demand and never enters the first-screen bundle.

## Everyday use

- **Open**: click the top-bar search entry, or press `Ctrl+K` (rendered as `⌘K` on macOS — the label follows the platform automatically).
- **Search**: type keywords; after a 150ms debounce the Pagefind query runs and returns the top 8 results (title + excerpt).
- **Select and open**: `↑` / `↓` move the selection and `Enter` opens the hit — clicks and Enter both go through the SPA router without a full page load, and the palette closes.
- **Close**: `Esc` closes the palette and returns focus to the trigger; clicking outside the palette closes it too.

All of this — keyboard interaction, focus restoration, and the globally available shortcut — is built into the `oas-command` component; your site styles need no extra handling. Pagefind's `/pagefind/pagefind.js` is dynamically imported by the client at runtime, adding nothing to the first-screen JS.

## Search works in dev too

dev is not "build first, search later": when the dev server starts, it renders every route into lightweight HTML in the background (written to the system temp directory — it never pollutes `dist/` or your content directory), builds the index with the same Pagefind API, and serves `/pagefind/*` through dev middleware. When content files (`.md` / `.html`) change, the index rebuilds automatically after a 500ms debounce, and an already-open page hits the new content on its next query.

Two small differences to know about:

- **A short window after startup**: the index builds in the background (seconds). Until it is ready, opening the palette shows a "preparing" message — type again and it retries automatically; no dev restart needed. dev pages carry a `data-search-dev` marker, so a failed index load is never treated as a permanent failure.
- When the dev process exits, it cleans up its own temporary index directory.

## Multi-language sites search per language

The index is split by each page's `<html lang>` automatically: `zh-CN` content and the `en` directory each get their own index. The query language follows the **current page** — search in Chinese on Chinese pages, in English on English pages; after an SPA language switch the client re-queries in the new language without a full reload. Chinese relies on Pagefind's CJK tokenization, so queries hitting token segments such as 「每個」 or 「月」 all match.

## Excerpt highlighting and safety

Result excerpts prefer Pagefind's `excerpt` (keywords already wrapped in `<mark>`); without an `excerpt` it falls back to plain text. `<mark>` is colored with theme tokens (`--oas-color-primary` translucent background + `--oas-color-primary-text`), adapting to light and dark automatically.

On the safety side you don't need to worry about injection: the `oas-command` component renders its description as plain text only, and the site client performs a DOM enhancement on the description node after each result row renders — the Pagefind excerpt is first HTML-entity-decoded, then split on **exact** `<mark>` / `</mark>` markers; everything else is written as text nodes. It never goes through `innerHTML`, so even a search query like `<img onerror=…>` produces no injected element.

## Disabling search

```ts
export default {
  // ...
  search: false,
} satisfies DocsConfig
```

When disabled, `build` skips the indexing step (`dist/pagefind/` is not produced) and the top-bar search entry is not rendered.

## Known limitations

- **dev startup window**: as described above, the palette shows a "preparing" message until the index is ready; just retry. This only affects dev — build output has no such issue.
- **Literal `<mark>` text**: highlighting splits on exact `<mark>` markers. If a page's body itself contains literal `<mark>` text that happens to appear in a search excerpt, it renders as a highlight — a cosmetic difference only, with no security impact.
- **Artifact size**: besides the index, `dist/pagefind/` carries Pagefind's own optional UI files (`pagefind-ui.js` etc.). This framework never uses them and pages never load them; they only add a little artifact size.
- **No component registration needed**: the framework client runtime already loads `oas-command` on demand — your site just needs to keep the `data-search-src` attribute on the entry.

---

Keep reading: [Build & deployment](/en/guide/deployment) (where indexing sits in the build) or [i18n & RTL](/en/guide/i18n) (how language routing affects retrieval).
