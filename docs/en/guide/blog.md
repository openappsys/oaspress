---
title: Blog
description: The posts-directory blog system — article frontmatter, paginated listings, tag archives, the RSS 2.0 feed, draft semantics, and multi-locale isolation
---

# Blog

oaspress ships a built-in blog system (v0.1.3): designate a posts directory and you get article pages, date-descending paginated listings, tag archives, and an RSS 2.0 feed — all static at build time with zero added client runtime. dev / serve / build share one render core, so behavior is identical in every mode.

## Enabling

```ts
export default {
  // ...
  blog: {}, // enabling it; omitting = disabled (a posts/ dir routes as normal pages, unchanged)
}
```

| Field | Default | Notes |
| --- | --- | --- |
| `dir` | `'posts'` | Posts directory (relative to contentDir; per-locale `<locale>/<dir>/` on multilingual sites) |
| `postsPerPage` | `10` | Articles per listing page |
| `rss` | `true` | Emit an RSS 2.0 feed (skipped with a warning when `siteUrl` is unset) |
| `rssLimit` | `20` | Latest N articles in the feed |

## Writing articles

One markdown file per article inside `posts/`:

```markdown
---
title: Releasing v0.1.3
date: 2027-01-15
tags: [release, ops]
description: Optional summary; defaults to the first plain-text paragraph
slug: optional-route-override   # defaults to the file name
---

Body (the article page renders the title as the h1 — do not repeat it in the body).
```

- **`date` is required**: a missing or invalid value fails the build at startup with the file path; ISO date strings and YAML dates are accepted.
- **`draft: true`**: drafts are excluded end-to-end in `build` / `serve` (production semantics) — no page, listing, feed, sitemap, or llms entries. In `dev` they render with a "Draft" badge and `noindex` for local preview.
- **`tags`**: array of strings, deduplicated preserving order at build time.

## Route shapes

| Page | Route |
| --- | --- |
| Article | `/posts/<slug>`, or `/<locale>/posts/<slug>` multilingual |
| Listing | `/posts` (page 1), `/posts/page/2`, … |
| Tag | `/posts/tags/<tag>` (Unicode tags are percent-encoded automatically) |
| Feed | `/rss.xml`, or `/<locale>/rss.xml` multilingual |

Article pages carry the title h1, a date-and-tags meta block, and previous/next links ordered by date. Listing and tag pages are excluded from llms; paginated listing pages (`/page/n`) are excluded from sitemap (canonical semantics concentrate on page 1). Every page's head gets the per-locale feed autodiscovery link automatically — the feed file and the autodiscovery link both require `siteUrl`; when unset they are skipped with a warning.

## Multilingual

Articles under `<locale>/<dir>/` belong to that locale: each locale gets its own listing, tag pages, and feed — contents never mix; a locale without articles produces no empty routes. Articles are not part of the sidebar — blog and docs navigation stay separate, and articles link to each other via the date-ordered pager.

## Known semantics

- Dated means published: future-dated articles are not hidden (use `draft` for timing control).
- **Drafts need `date` too**: a `draft: true` article without a valid `date` fails the build just like a published one (validation treats all articles identically).
- **Dates render as UTC calendar days**: date-only strings like `2027-01-15` are exact; datetimes with a time component (e.g. `2027-01-15 00:30`) are rendered as the UTC calendar day and may shift by one day across time zones — prefer plain date strings.
- Listing templates are not customizable yet (roadmap candidate); Atom / JSON Feed are not built in (RSS 2.0 is the de-facto standard — the architecture leaves room).
