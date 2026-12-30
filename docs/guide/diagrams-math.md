---
title: 图表与数学公式
description: Mermaid 流程图（客户端按需渲染）与 KaTeX 数学公式（构建期 SSR、客户端零 JS）的官方接入配方，本页自身即活示例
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

# 图表与数学公式

oaspress 的「客户端零框架运行时」承诺不排斥富内容，官方接入分两种形态：

- **Mermaid 图表 → 客户端按需**：SSR 输出占位 div（源码转义内联），客户端脚本仅被引用页面加载，mermaid 引擎经动态 `import()` 拆 chunk、首次渲染时才拉取——不破坏零运行时承诺；
- **KaTeX 公式 → 构建期 SSR**：公式在 build 时由 markdown-it 插件渲染成静态 HTML + CSS（含 MathML 无障碍双输出），页面**零公式 JavaScript**——零运行时的最优形态。

本页自身就是按这套配方渲染的活示例：下面的两张图与两处公式都来自本站实装（dogfood）。

## 活示例：图表

```mermaid alt="登录判断流程图"
flowchart TD
    A[Start] --> B{Is logged in?}
    B -->|Yes| C[Dashboard]
    B -->|No| D[Login page]
    D --> C
```

```mermaid alt="请求数据时序图"
sequenceDiagram
    participant U as User
    participant S as Server
    U->>S: Request data
    S-->>U: JSON response
    U->>S: Save changes
    S-->>U: 204 No Content
```

无 JS 环境（爬虫、禁用脚本）下，上面的占位会退化为可读的图表源码文本——这是渐进增强，不是空白。

## 活示例：数学公式

行内公式写在正文中间与文字同行排版：质能方程 $E = mc^2$ 即为一例。

块级公式（高斯积分）：

$$
\int_{-\infty}^{\infty} e^{-x^2} \, dx = \sqrt{\pi}
$$

公式字形颜色走 `currentColor`，暗色主题下自动跟随站点文本色（见[主题](/guide/theming)），无需任何额外处理。

## 为什么是这两种形态

| | Mermaid | KaTeX |
| --- | --- | --- |
| 渲染时机 | 客户端按需（运行时） | 构建期 SSR（一次性） |
| 形态理由 | 渲染结果是复杂 SVG，引擎在客户端按需生成才能保住暗色跟随与后续交互能力 | 渲染结果是确定性静态排版，构建期一次完成最省，页面零公式 JS |
| 零运行时承诺 | 兼容：入口脚本 <3KB 仅被引用页加载，mermaid ESM 拆 chunk 运行时才拉 | 最优兼容：只有 CSS + 按需字体 |
| 无图 / 无公式页 | 零请求 | 零请求 |
| 失败模式 | 运行时降级（警告 + 保留源码文本，不炸页） | 构建期拦截（语法错误构建即失败，不带病上线） |

## 第 1 步：安装依赖

```sh
pnpm add mermaid
pnpm add @vscode/markdown-it-katex
```

`katex` 本体是插件的依赖，无需单独安装。实证版本：mermaid 13.0.0、@vscode/markdown-it-katex 1.1.2（自带 katex ^0.16.4）。

## 第 2 步：注册插件与 mermaid 围栏（`oaspress.config.ts`）

`markdown.config(md)` 在框架全部内置规则（含内置代码块高亮渲染器）**之后**执行，覆写安全。下面是与本站完全一致的实装：

```ts
import type { DocsConfig } from 'oaspress'
import katexPluginImport from '@vscode/markdown-it-katex'

// @vscode/markdown-it-katex 是 TS 编译的 CJS（exports.default = fn）：
// Node ESM import 拿到的是整个 exports 对象，真函数在其 .default 上
const katexPlugin =
  typeof katexPluginImport === 'function'
    ? katexPluginImport
    : ((katexPluginImport as unknown as { default?: typeof katexPluginImport }).default ??
      katexPluginImport)

export default {
  // ...其余站点配置
  markdown: {
    config(md) {
      // KaTeX：$...$ 行内 / $$...$$ 块级在构建期渲染为静态 HTML
      md.use(katexPlugin)

      // Mermaid：保存框架内置 fence 渲染器（代码高亮），非 mermaid 围栏原样回落。
      // 用标准 renderer rule 签名逐参转发（markdown-it 15 的 env 参数类型带索引签名
      // 约束，从 md 实例现场拼参数会 typecheck 失败）
      const defaultFence = md.renderer.rules.fence
      md.renderer.rules.fence = (tokens, idx, options, env, self) => {
        const token = tokens[idx]!
        const lang = token.info.trim().split(/\s+/)[0] ?? ''
        if (lang !== 'mermaid' || !defaultFence) {
          return defaultFence
            ? defaultFence(tokens, idx, options, env, self)
            : self.renderToken(tokens, idx, options)
        }
        // 源码转义后内联进占位 div：无 JS 时显示可读源码文本，客户端渲染后替换为 <svg>
        const source = md.utils.escapeHtml(token.content)
        return `<div class="mermaid">${source}</div>\n`
      }
    },
  },
} satisfies DocsConfig
```

要点：占位 div 里的源码经 `md.utils.escapeHtml` 转义后内联，浏览器解析后 `textContent` 即原文；占位无 `<a href>`，死链检查不受影响。`markdown` 字段的其余细节见[配置参考](/guide/configuration)。

## 第 3 步：页面脚本按需渲染 mermaid

新建 `assets/scripts/mermaid-render.ts`（页面级模块脚本机制见[页面编写](/guide/authoring)）：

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

在需要图表的页面正文末尾引用它（`<script src>` 只出现在真正需要 mermaid 的页面——脚本按页面引用收集打包，这就是按需的第一层；构建期自动改写为带 hash 的产物路径，SPA 换页时随内容区重建复活执行，多页引用只打包一次）：

````md
```mermaid
flowchart TD
    A[开始] --> B[结束]
```

<script type="module" src="/assets/scripts/mermaid-render.ts"></script>
````

占位排版建议（居中 + 溢出横向滚动 + 无 JS 源码态保持换行可读）：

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

## 第 4 步：KaTeX 资产安置（`public/katex/`）

把 katex 的 CSS 与字体拷进站点 `public/`（katex 是插件依赖，pnpm 下在仓库根 `node_modules/.pnpm` 中）：

```powershell
# PowerShell（pnpm workspace 在仓库根执行；独立项目去掉 .. 前缀即可）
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

字体全集拷入即可：CSS 内 font-face 声明按需加载，公式页实际只拉 4 个左右 woff2；CSS 里字体路径是相对 `fonts/`，目录结构原样拷贝无需改 CSS。

## 第 5 步：公式页注入 KaTeX 样式（frontmatter head 元组）

把样式 link 放**页级 frontmatter `head`**（不是配置级 `head`）：只有公式页注入 CSS，无公式页面零 KaTeX 资源。⚠️ head 项是 **`[tag, attrs, content]` 元组**，不是对象——对象形式会被 head 清洗静默跳过（详见下方坑 2）：

```yaml
---
title: 我的公式页
head:
  - - link
    - rel: stylesheet
      href: /katex/katex.min.css
---
```

## 常见坑

**坑 1：KaTeX 插件是 CJS，`use` 前必须解包 `.default`。** `@vscode/markdown-it-katex` 是 TS 编译的 CJS 包：Node ESM `import` 后拿到的是整个 exports 对象，直接 `md.use(导入值)` 会报 `plugin.apply is not a function`。解包写法见第 2 步代码开头。

**坑 2：frontmatter `head` 是元组形式，对象形式静默失效。** head 项形状是 `[tag, attrs?, content?]`，写成 `{ tag: 'link', attrs: {...} }` 对象会被 head 清洗跳过且**无任何报错**，link 不会进产物。正确写法见第 5 步 YAML（嵌套两层的列表元组）。

## 失败模式

- **KaTeX：构建期拦截。** 插件默认 `throwOnError`——宏拼写错误、语法错误在 build 时直接抛错，构建失败即暴露，不会带病上线；修好再建即可。
- **Mermaid：运行时降级（devWarn）。** `parse`（`suppressErrors: true`）失败的图 `console.warn` 输出首行源码摘要定位，占位 div 保留可读源码文本，页面其余内容完全不受影响；`render` 意外抛错同样 catch 降级（双保险）。
- **主题切换：** mermaid 不支持对已渲染图运行时换主题重入——监听 `html.dark` class 变化（oaspress 主题态承载方式），重新 `initialize` 后整批重画；`mermaid.render` 并发调用不安全，必须逐张 `await`；源码务必在首渲染前缓存（渲染后占位内已是 svg，重读 `textContent` 会拿到 svg 内文本导致假失败）。

延伸阅读：[配置参考](/guide/configuration)（`markdown` 字段）、[页面编写](/guide/authoring)（页面级脚本与资源机制）、[主题](/guide/theming)（暗色变量与主题态）。

<script type="module" src="/assets/scripts/mermaid-render.ts"></script>
