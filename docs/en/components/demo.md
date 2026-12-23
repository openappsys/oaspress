---
title: Component demo
description: Content containers, build-time code highlighting and oas-ui component interaction
---

# Component demo

This page exercises the markdown pipeline in English: heading levels,
containers, code highlighting, and oas-ui component samples wrapped in
`<oaspress-demo>`.

## Content containers

::: tip Tip
This is a **tip** container rendered by `oas-alert type="info"`.
:::

::: warning Warning
This is a **warning** container for things the reader should watch out for.
:::

## Code blocks

Fenced code blocks are highlighted by Shiki at build time; the light / dark
dual theme follows the site theme. Each block has a header bar with the
language label and a copy button (the label flips to "Copied" on success).

```ts
// TypeScript block: build-time highlighting, no highlighter shipped to the client
export function sum(values: number[]): number {
  let total = 0
  for (const value of values) total += value
  return total
}
```

Line-level syntax works the same as in the Chinese docs — meta like
`{1,3-5}`, `focus={2,4-5}`, `diff`, `line-numbers`, or comment marks such as
`// [!code highlight]`:

```ts {2}
const highlighted = 'this line is highlighted'
const normal = 'this line is not'
```

## Interactive demo

The sample below is wrapped in `<oaspress-demo>`. At build time the framework
captures the sample source and injects it into the `data-source` attribute —
click "View source" to compare (rendering and copying are handled by
`oas-code`).

<oaspress-demo title="Button and alert: clicking the button shows a message">
<oas-button id="demo-en-btn" type="primary">Click me</oas-button>
<oas-alert id="demo-en-alert" type="success" title="Click received" hidden>The button's native click event fired; the inline script toggled the alert's visibility.</oas-alert>
</oaspress-demo>

<script>
(function () {
  var btn = document.getElementById('demo-en-btn')
  var panel = document.getElementById('demo-en-alert')
  if (btn && panel) {
    btn.addEventListener('click', function () {
      panel.hidden = false
    })
  }
})()
</script>
