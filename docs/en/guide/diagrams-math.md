---
title: Diagrams & Math
description: The official recipe for Mermaid diagrams (client-side on-demand) and KaTeX math (SSR at build time, zero client JS) — this page itself is a live demo
head:
  - - link
    - rel: stylesheet
      href: /katex/katex.min.css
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

oaspress's "zero client framework runtime" promise does not exclude rich content. The official recipe comes in two shapes:

- **Mermaid diagrams → client-side on-demand**: SSR emits a placeholder div (escaped source inlined); the client script loads only on pages that reference it, and the mermaid engine is split into chunks via dynamic `import()` fetched at first render — the zero-runtime promise stays intact;
- **KaTeX math → SSR at build time**: formulas are rendered to static HTML + CSS (with MathML accessibility output) by a markdown-it plugin during `build` — pages carry **zero formula JavaScript**, the optimal shape for zero runtime.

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

Formula glyphs use `currentColor`, so they follow the site text color in dark mode automatically (see [Theming](/guide/theming)) — no extra handling needed.

## Why these two shapes

| | Mermaid | KaTeX |
| --- | --- | --- |
| When it renders | Client-side, on demand | Build-time SSR (once) |
| Rationale | The output is complex SVG; generating it in the client keeps dark-mode tracking and future interactivity | The output is deterministic static typesetting; doing it once at build is cheapest, pages carry zero formula JS |
| Zero-runtime promise | Compatible: the <3KB entry loads only on referencing pages; the mermaid ESM is split into chunks fetched at runtime | Optimal: only CSS + fonts loaded on demand |
| Pages without diagrams / formulas | Zero requests | Zero requests |
| Failure mode | Runtime degrade (warning + source text preserved, page never breaks) | Build-time interception (syntax errors fail the build, nothing broken ships) |

## Step 1: Install

```sh
pnpm add mermaid
pnpm add @vscode/markdown-it-katex
```

`katex` itself is a dependency of the plugin — no separate install needed. Verified versions: mermaid 13.0.0, @vscode/markdown-it-katex 1.1.2 (bundles katex ^0.16.4).

## Step 2: Register the plugin and the mermaid fence (`oaspress.config.ts`)

`markdown.config(md)` runs **after** every built-in rule (including the built-in code highlight renderer), so overriding is safe. Below is the exact implementation this site uses:

```ts
import type { DocsConfig } from 'oaspress'
import katexPluginImport from '@vscode/markdown-it-katex'

// @vscode/markdown-it-katex is TS-compiled CJS (exports.default = fn):
// a Node ESM import yields the whole exports object; the real function sits on .default
const katexPlugin =
  typeof katexPluginImport === 'function'
    ? katexPluginImport
    : ((katexPluginImport as unknown as { default?: typeof katexPluginImport }).default ??
      katexPluginImport)

export default {
  // ...rest of the site config
  markdown: {
    config(md) {
      // KaTeX: $...$ inline / $$...$$ block rendered to static HTML at build time
      md.use(katexPlugin)

      // Mermaid: keep the built-in fence renderer (code highlight); non-mermaid
      // fences fall through untouched. Forward via the standard renderer-rule
      // signature (markdown-it 15 types env with an index-signature constraint —
      // rebuilding the args from the md instance fails to typecheck)
      const defaultFence = md.renderer.rules.fence
      md.renderer.rules.fence = (tokens, idx, options, env, self) => {
        const token = tokens[idx]!
        const lang = token.info.trim().split(/\s+/)[0] ?? ''
        if (lang !== 'mermaid' || !defaultFence) {
          return defaultFence
            ? defaultFence(tokens, idx, options, env, self)
            : self.renderToken(tokens, idx, options)
        }
        // Escape the source and inline it into a placeholder div: without JS it
        // shows readable source text; the client replaces it with an <svg>
        const source = md.utils.escapeHtml(token.content)
        return `<div class="mermaid">${source}</div>\n`
      }
    },
  },
} satisfies DocsConfig
```

Key points: the source in the placeholder is escaped via `md.utils.escapeHtml` and inlined; after the browser parses it, `textContent` is the original text; the placeholder has no `<a href>`, so dead-link checks are unaffected. See [Configuration reference](/guide/configuration) for the rest of the `markdown` field.

## Step 3: Render mermaid on demand with a page script

Create `assets/scripts/mermaid-render.ts` (for the page-script mechanism see [Writing pages](/guide/authoring)):

```ts
/**
 * Mermaid 按需渲染（页面级模块脚本配方）。
 * 脚本本体 <3KB，仅在被 <script src> 引用的页面加载；mermaid ESM 经动态 import
 * 拆为独立 chunk，首次执行到 import() 时才请求。无 mermaid 的页面零请求。
 * 暗色主题：oaspress 主题态由 html.dark class 承载，MutationObserver 监听后重渲染。
 * 失败模式（devWarn）：parse 校验失败 console.warn 并保留源码文本，不炸页。
 * 接入教程见 /guide/diagrams-math。
 */

const nodes = Array.from(document.querySelectorAll<HTMLElement>('div.mermaid'))
if (nodes.length > 0) {
  const { default: mermaid } = await import('mermaid')

  const isDark = (): boolean => document.documentElement.classList.contains('dark')
  const theme = (): 'dark' | 'default' => (isDark() ? 'dark' : 'default')

  mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: theme() })

  let renderSeq = 0

  // 原始源码缓存：首次渲染后占位 div 里已是 svg，重渲染（主题切换）时
  // textContent 读到的会是 svg 内文本而非源码——首渲染前缓存一份
  const sources = new Map<HTMLElement, string>()
  const sourceOf = (node: HTMLElement): string => {
    let s = sources.get(node)
    if (s === undefined) {
      // SSR 占位里是 HTML 转义后的源码，浏览器解析后 textContent 即原文
      s = node.textContent ?? ''
      sources.set(node, s)
    }
    return s
  }

  const renderOne = async (node: HTMLElement): Promise<void> => {
    const source = sourceOf(node)
    try {
      const ok = await mermaid.parse(source, { suppressErrors: true }).catch(() => false)
      if (ok === false) {
        console.warn(
          '[mermaid] 图表语法错误，已保留源码文本（页面其余内容不受影响）:',
          source.split('\n')[0]?.slice(0, 60) ?? '(空)',
        )
        return
      }
      const { svg } = await mermaid.render(`oas-mermaid-${++renderSeq}`, source)
      node.innerHTML = svg
      // 无障碍可及名：mermaid 产物 svg 带 role="img" 但无替代文本（axe svg-img-alt），
      // 渲染后统一注入 <title>——优先取占位 div 的 data-alt（围栏行 alt="…" 声明，
      // 见 /guide/diagrams-math），缺省回退「图表 + 类型」。
      const svgEl = node.querySelector('svg')
      if (svgEl && svgEl.querySelector('title') === null) {
        const alt = node.dataset.alt?.trim()
        const kind = svgEl.getAttribute('aria-roledescription') ?? 'chart'
        const title = document.createElementNS('http://www.w3.org/2000/svg', 'title')
        title.textContent = alt && alt !== '' ? alt : `图表：${kind}`
        svgEl.insertBefore(title, svgEl.firstChild)
      }
      // 标记渲染完成 + 当时主题（dark/default），供主题切换后的重渲染同步与测试探针等待
      node.dataset.mermaidRendered = theme()
    } catch (err) {
      // 渲染期意外失败同样降级为源码文本，不炸页面
      console.warn('[mermaid] 渲染失败，已保留源码文本:', err)
    }
  }

  const renderAll = async (): Promise<void> => {
    for (const node of nodes) await renderOne(node)
  }

  await renderAll()

  // 暗色切换 → 主题变化 → 串行清空重渲染（mermaid 不支持运行时换 theme 重入，直接重画；
  // mermaid.render 并发调用不安全，必须逐张 await）
  let lastDark = isDark()
  const observer = new MutationObserver(() => {
    const dark = isDark()
    if (dark !== lastDark) {
      lastDark = dark
      mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: theme() })
      void renderAll()
    }
  })
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
}

// 空导出：把本文件标成 ES 模块——顶层 await 需要（tsc）；对 Vite 打包无影响
export {}
```

Reference it at the end of the body of pages that need diagrams (the `<script src>` appears only on pages that really need mermaid — scripts are collected and bundled per page reference, which is the first layer of on-demand loading; the build rewrites it to a hashed asset path, SPA navigation re-executes it as the content area rebuilds, and multiple pages referencing it bundle it once):

````md
```mermaid
flowchart TD
    A[Start] --> B[End]
```

<script type="module" src="/assets/scripts/mermaid-render.ts"></script>
````

Recommended placeholder styles (centered + horizontal scroll on overflow + readable line breaks in the no-JS source state):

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

## Step 4: Place the KaTeX assets (`public/katex/`)

Copy katex's CSS and fonts into your site's `public/` (katex is a dependency of the plugin; under pnpm it lives in the workspace root `node_modules/.pnpm`):

```powershell
# PowerShell (run at the workspace root; standalone projects drop the workspace part)
$k = Get-ChildItem node_modules\.pnpm -Filter 'katex@*' -Directory | Select-Object -First 1 -ExpandProperty Name
New-Item -ItemType Directory -Force -Path public\katex | Out-Null
Copy-Item "node_modules\.pnpm\$k\node_modules\katex\dist\katex.min.css" public\katex\
Copy-Item "node_modules\.pnpm\$k\node_modules\katex\dist\fonts" public\katex\fonts -Recurse
```

```sh
# sh
K=$(ls -d node_modules/.pnpm/katex@*/node_modules/katex/dist | head -n1)
mkdir -p public/katex
cp "$K/katex.min.css" public/katex/
cp -r "$K/fonts" public/katex/fonts
```

Copy the full font set: the font-face declarations in the CSS load on demand, and a formula page typically fetches only about 4 woff2 files; font paths inside the CSS are relative to `fonts/`, so copying the directory structure as-is needs no CSS edits.

## Step 5: Inject the KaTeX styles via frontmatter head tuples

Put the stylesheet link in the **page-level frontmatter `head`** (not the config-level `head`): only formula pages inject the CSS, pages without formulas fetch zero KaTeX assets. ⚠️ A head entry is a **`[tag, attrs, content]` tuple**, not an object — object shapes are silently skipped by the head sanitizer (see pitfall 2 below):

```yaml
---
title: My formula page
head:
  - - link
    - rel: stylesheet
      href: /katex/katex.min.css
---
```

## Common pitfalls

**Pitfall 1: the KaTeX plugin is CJS — unwrap `.default` before `use`.** `@vscode/markdown-it-katex` is a TS-compiled CJS package: a Node ESM `import` yields the whole exports object, and calling `md.use(importedValue)` directly fails with `plugin.apply is not a function`. See the unwrapping at the top of the Step 2 code.

**Pitfall 2: frontmatter `head` is tuple-shaped — object shapes fail silently.** A head entry is shaped `[tag, attrs?, content?]`; writing `{ tag: 'link', attrs: {...} }` gets skipped by the head sanitizer with **no error at all**, and the link never lands in the output. The correct shape is the nested list tuple in Step 5's YAML.

## Failure modes

- **KaTeX: intercepted at build time.** The plugin defaults to `throwOnError` — a misspelled macro or syntax error throws during `build`, so a broken site can never ship; fix and rebuild.
- **Mermaid: runtime degrade (devWarn).** A diagram that fails `parse` (`suppressErrors: true`) logs a `console.warn` with a first-line summary for locating it; the placeholder keeps the readable source text and the rest of the page is unaffected; an unexpected `render` throw is caught and degrades the same way (double safety net).
- **Theme switching:** mermaid cannot re-theme rendered diagrams at runtime — watch for changes of the `html.dark` class (how oaspress carries theme state), re-`initialize`, and redraw the whole batch; `mermaid.render` is not concurrency-safe, so always `await` one diagram at a time; cache the source before the first render (afterwards the placeholder holds an svg, and re-reading `textContent` yields svg inner text and a false parse failure).

Further reading: [Configuration reference](/guide/configuration) (the `markdown` field), [Writing pages](/guide/authoring) (page scripts and asset mechanics), [Theming](/guide/theming) (dark variables and theme state).

<script type="module" src="/assets/scripts/mermaid-render.ts"></script>
