---
title: Theming in 5 minutes
description: Preview theme variables live in dev, override the primary color in site.css, adjust site-wide geometry, and make dark mode follow along
---

# Theming in 5 minutes

An oaspress site's look is driven almost entirely by CSS variables: color tokens come from `@oas-ui/theme` (light and dark sets), and skeleton geometry is defined by the framework baseline. Theming requires no framework edits and no rebuild — just a running dev server and one CSS override file.

## Minute 0: See what you have

Start the dev server:

```bash
pnpm dev        # http://localhost:4180
```

Open the site in your browser, press F12 to open devtools, select the `<html>` element in the Elements panel, and add one inline declaration in the Styles pane:

```css
--oas-color-primary: #e11d48;
```

The page repaints instantly: links, the current-page indicator, buttons, sidebar highlights — everything referencing this token changes color at once, including oas-ui components inside Shadow DOM (tokens are defined on `:root` and inherit into component internals). This is live preview: variables edited in the browser affect only the current view and reset on refresh — perfect for quick color experiments.

High-frequency tokens (defaults taken from `@oas-ui/theme`):

| Token | Purpose | Light default | Dark default |
| --- | --- | --- | --- |
| `--oas-color-primary` | Primary (links / accents / selection) | `#0b6cff` | `#9ecdff` |
| `--oas-color-bg` | Page background | `#ffffff` | `#18181b` |
| `--oas-color-text-primary` | Body text | `#18181b` | `#fafafa` |
| `--oas-color-text-secondary` | Secondary text | `#6e6e77` | `#c6c6ce` |
| `--oas-color-border` | Borders | `#e4e4e7` | `#52525b` |
| `--oas-radius-lg` | Common radius | `10px` | same as light |
| `--oas-space-4` | Common spacing | `16px` | same as light |

Radius and spacing tokens have a single value; only color tokens carry an `html.dark` dark variant.

::: tip Skeleton geometry has its own variables
Topbar height, sidebar width, and other skeleton geometry form a second group prefixed `--docs-*` (e.g. `--docs-sidebar-width`, default `244px`) — see "Site-wide geometry" below.
:::

## Minute 1: Write site.css

Once you like a color, make it permanent. Create (or edit) `assets/site.css` in your content directory:

```css
:root {
  --oas-color-primary: #e11d48;
}
```

Save. The dev server watches this file and refreshes the page automatically — no manual reload. `assets/site.css` is the site style override layer, loaded after the theme tokens and the framework baseline, so the same variable declaration wins the cascade here and becomes the official value.

::: tip What preserves scroll, what reloads
Markdown / HTML content files hot-swap in place (scroll position and focus preserved); `site.css` and config changes trigger a full page reload. For theming the reload is actually convenient — you immediately see the first screen in the new primary color.
:::

## Minute 3: Site-wide geometry

Beyond color, site-wide spacing, column widths, and skeleton shape are controlled by `spacing` and `shellLayout` in `oaspress.config.ts`. Config edits are also save-and-see (dev reloads the config and refreshes the page):

```ts
export default {
  // ...
  shellLayout: 'sidebar-first',      // full-height sidebar skeleton (default 'topbar')
  sidebarTreeLines: true,            // vertical connector lines between sidebar groups (off by default)
  spacing: {
    maxWidth: '1320px',              // site-wide content max width
    sidebarMainGap: '32px',          // gap between sidebar and main column
  },
}
```

Save and the sidebar becomes full-height, connector lines appear between groups, and the content area tightens to 1320px. `spacing` has 6 keys (page margin / max width / sidebar width / TOC width / two column gaps), each mapping to one `--docs-*` CSS variable; invalid values (a bare `'0'`, `var(...)`, …) are ignored with a terminal warning. Connector line color and gap can also be tuned with the `--oas-sidenav-guide-color` / `--oas-sidenav-guide-pad` variables.

For every key, default, and validation rule, see the [configuration reference](/en/guide/configuration).

## Minute 5: Make dark mode follow

If you only override the light set, switching to dark mode reveals the default blue again — the dark token selector `html.dark` is more specific than your `:root` and wins over your light override. So theme with one set per mode:

```css
:root {
  --oas-color-primary: #0d9488;
  --oas-radius-lg: 14px;
}

html.dark {
  --oas-color-primary: #5eead4;
}
```

Rules of thumb:

- **Color tokens**: light values on `:root`, dark values on `html.dark` — write both sets so dark mode follows your brand;
- **Non-color tokens** (radius / spacing): a single value on `:root`, shared by both modes;
- **Where to put variables**: in `assets/site.css` (loaded last, overrides always win). Never edit theme files inside `node_modules`.

Cycle the topbar theme control (system / light / dark) and check each state: text must stay readable on both backgrounds, and a primary color usually needs to be one shade lighter on dark backgrounds.

## Going further

- **Tailwind v4**: import Tailwind utilities in `assets/site.css` and map `--oas-*` variables to Tailwind colors — see "Styling with Tailwind CSS" in the [configuration reference](/en/guide/configuration).
- **Other dual-theme techniques** (the `data-theme` attribute, the high-contrast theme) and three-state theme persistence are covered in the theme section of the same page.
- **The full token list** lives in the theme package's `index.css` (`node_modules/@oas-ui/theme/index.css` after install) — light, dark, and high-contrast sets in one file.

## Next steps

- Read the [configuration reference](/en/guide/configuration) for all `spacing` keys, skeleton layouts, and theme controls.
- Read [writing pages](/en/guide/authoring) for frontmatter, containers, and using oas-ui components in content.
