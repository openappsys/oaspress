---
title: Accessibility
description: Built-in accessibility design and the axe accessibility gate — skip link, landmark names, keyboard access, contrast handling, and scan coverage
---

# Accessibility

Accessibility is not an optional bonus here; it is the framework's default delivery. Shell semantics, keyboard access, and contrast are handled out of the box, and a real-browser scan gate helps you hold the line. This page has two parts — what the framework does for you, and how to run the gate to verify your own site.

## Built-in accessibility design

When you build a site with oaspress, the following are on by default — you don't need to (and shouldn't) reimplement them:

- **Skip-to-content link**: the first element in `<body>` is a "skip to content" link (pointing at `#docs-main`). One Tab press skips the entire navigation; it only becomes visible when focused.
- **Shell landmarks all have readable names**: the `aria-label`s of the sidebar, the on-page TOC, the prev / next pager area, and the footer links are generated from the locale strings (multi-locale sites follow the UI language automatically).
- **Keyboard accessible**: sidebar links stay in the native Tab order; top-bar nav group dropdowns and the language and theme controls support full keyboard operation (`↑` / `↓` / `Home` / `End` to move, `Enter` to select, `Esc` to close and return focus to the trigger).
- **The current page is not color-only**: top-bar and sidebar current-page items carry `aria-current="page"` (at most one), plus non-color cues — heavier font weight and a soft capsule background.
- **Body links are underlined**: an underline cue besides color (matching WCAG 1.4.1 "Use of Color").
- **Heading anchor links fade in**: the "link to this section" `#` on h2 / h3 is dimmed by default and appears on hover or keyboard focus (focus-within), with a visible outline in the focus state.

### Three special contrast treatments

These three spots are where accessibility and visual polish tend to fight; the framework handles them as follows:

- **Code block token colors**: a few Shiki theme token colors (parameter orange, comment gray, etc.) miss AA against the code area background. At build time every token is verified with the WCAG formula and automatically darkened / lightened (target `5.6:1`, leaving headroom for line-highlight / diff backgrounds), handled separately for the light and dark themes.
- **Line focus**: implemented as "give focused lines a background" rather than "fade unfocused lines" — lowering opacity would scale text contrast down proportionally.
- **Nested callouts**: when an alert nests inside an alert, the inner translucent background stacks over the outer one and pushes text contrast below AA. Site styles swap the inner alert's background for an **opaque** equivalent ("10% type color + page background") — visually identical to the top-level callout, no stacking, contrast holds.

## Verify your site with the axe gate

`pnpm test:a11y` (i.e. `tests/e2e/a11y-check.spec.ts`; the webServer builds the example site first automatically) scans the **build output** in a real browser using Playwright chromium + `@axe-core/playwright`, serving as the pre-commit accessibility gate:

- **Rule sets**: `wcag2a` / `wcag2aa` / `wcag21a` / `wcag21aa` / `wcag22aa`.
- **Desktop (1280×720) coverage**: the home page, the four guide pages, the plugin author guide page (`/guide/plugin-author`, with its English and Arabic counterparts), the custom page, `/ar`, and an unknown route (the 404 page), each scanned once in light and once in dark; plus the **open search palette state** on `/guide/plugin-author` and the **open top-bar nav group dropdown state** on `/` (the expanded menu panel, light and dark each) — floating layers in the open state are in scope, not just static pages.
- **Mobile (390×844) coverage**: the home page, Chinese guide pages, the plugin author guide page and its Arabic counterpart, light and dark each; with a bundled **horizontal overflow gate** (the page's full `scrollWidth` must not exceed the viewport width — a crowded top bar fails); it also scans the open mobile drawer state (panel + mask) and verifies Esc closes it.
- **Theme `auto` state**: an isolated context (`colorScheme: dark`, no localStorage injection) verifies the anti-flash script enters dark on the first frame before scanning.
- **Verdict**: any violation, horizontal overflow, or auto-state first-frame failure → exit code 1; everything passing → exit code 0. Output lists id / impact / description / targets per page × theme × viewport and summarizes by impact. CI (the `verify` job) runs the same gate.

### Keep ignore rules restrained

Rule ignores must be written into the script's `IGNORED_RULES` one by one with a stated reason. **The current ignore list is empty (0 ignores)** — historically, a sidebar menu component triggered a `label-content-name-mismatch` false positive when its shadow `aria-label` disagreed with the visible text; switching to `oas-sidenav` (Light DOM link semantics, no `role="menu"` shape) removed it for good. The closed mobile drawer's `visibility: hidden` panel state ships with `oas-drawer` itself, so focusable items naturally stay out of the Tab order and no site-side workaround rules are needed. If you hit a suspected false positive, fix the semantics first instead of adding an ignore.

### Server and cleanup

The gate script uses `node:net` to find a free port and starts `oaspress preview` itself, killing only the processes it started when done (never by port) — it will not touch other services on your machine.

---

Keep reading: [Site search](/en/guide/search) (the search palette's keyboard interaction) or [Build & deployment](/en/guide/deployment) (where the gate sits in the pre-launch checklist).
