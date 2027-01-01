---
title: 'Introduction'
description: oaspress — a native, framework-agnostic content site framework (docs, blogs, API references)
---

# Introduction

oaspress is a **native, framework-agnostic** content site framework for documentation, blogs, and API references: markdown in,
static HTML + native Web Components out (the shell is built from
[oas-ui](https://oas-ui.dev/) components), with a zero-framework client runtime.
It offers dual deployment modes — `oaspress build` for static output and `oaspress serve` for on-demand SSR. The blog system
is built in (`blog` config), and OpenAPI reference generation is planned on the [roadmap](/en/guide/roadmap).

## Features

- **Markdown in, static HTML out**: everything renders at build time — no
  markdown parser ships to the browser;
- **Build-time code highlighting**: fenced code blocks are highlighted by Shiki
  at build time (light / dark dual theme), with line highlight / line focus /
  diff marks / line numbers and a copy button (see the
  [writing pages guide](/en/guide/authoring));
- **Heading anchors**: h2 / h3 automatically get ids, hovering reveals an
  anchor link that jumps straight to the section;
- **Content containers**: `::: tip / warning / danger / details` render as
  oas-ui alert and collapsible components;
- **The shell is components**: top bar, sidebar, on-page TOC, breadcrumb,
  three-state theme (system / light / dark), version badge and back-to-top are
  all oas-ui custom elements or theme token styles;
- **Custom pages**: `.html` files in the content directory become pages with
  the same shell, routing and sidebar behavior;
- **SEO and discoverability**: canonical / Open Graph (including the `og:image`
  share image) / Twitter card / JSON-LD (WebPage + WebSite + BreadcrumbList
  breadcrumbs) at build time, plus `sitemap.xml`, `robots.txt`, `llms.txt`,
  `llms-full.txt` and per-page markdown mirrors (see the
  [configuration reference](/en/guide/configuration) and
  [build & deployment](/en/guide/deployment)).

::: tip Local preview and multi-language
- Local preview of this repo: run `pnpm dev` in the repository root and open
  `http://localhost:4180`; editing any `.md` file hot-updates the current page
  in place (scroll position preserved, no full reload), and site search works
  in dev too (the index rebuilds automatically in the background). To build
  your own site from scratch, see [Getting started](/en/guide/getting-started).
- Multi-language: Simplified Chinese at `/`, English under `/en`, and Arabic
  (RTL) under `/ar`; the language switcher in the top bar navigates between
  translations via the SPA router.
:::

::: details How it works
The build runs in three steps: scan the content directory for markdown →
render it with markdown-it (heading anchors, containers, build-time
highlighting) → apply the layout template and write out `dist`. Client assets
are bundled by Vite, and the output is only static HTML / CSS / a few native
TS modules.
:::

## Next steps

- [Getting started](/en/guide/getting-started): dependencies, template assets, first config, and CLI.
- [Configuration reference](/en/guide/configuration): every `DocsConfig` field, layout, spacing, and locales.
- [Writing pages](/en/guide/authoring): frontmatter, containers, code syntax, and page scripts.
- [Build & deployment](/en/guide/deployment): output files, SEO / llms, and GitHub Pages / Nginx hosting.
- [Custom page](/en/custom-page): native HTML page with inline and module scripts.
