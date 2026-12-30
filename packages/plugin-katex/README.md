# oaspress-plugin-katex

中文 | [English](#english)

oaspress 官方 KaTeX 插件：`$...$` 行内 / `$$...$$` 块级公式在构建期渲染为静态 HTML（页面零公式 JavaScript；含 MathML 无障碍双输出；语法错误构建期拦截），公式页自动注入 KaTeX 样式（无公式页零 KaTeX 请求），katex CSS 与字体由本包自动供给（构建期挑拣 `katex.min.css` + `fonts/`）。

## 用法

```sh
npm install oaspress-plugin-katex
```

```ts
// oaspress.config.ts
import { katex } from 'oaspress-plugin-katex'

export default {
  // ...其余站点配置
  plugins: [katex()],
}
```

之后页面里直接写 `$E = mc^2$` 或 `$$...$$` 即可，无需手工拷贝资产、无需页级 head 注入。

教程（含语法、失败模式与暗色说明）：<https://oaspress.dev/guide/diagrams-math>

## English

[中文](#oaspress-plugin-katex) | English

The official oaspress KaTeX plugin: `$...$` inline and `$$...$$` block math render to static HTML at build time (zero math JavaScript on the page; dual output including MathML for accessibility; syntax errors intercepted at build time); pages with math automatically get the KaTeX styles injected (pages without math make zero KaTeX requests); the katex CSS and fonts are supplied automatically by this package (curated at build time from `katex.min.css` + `fonts/`).

### Usage

```sh
npm install oaspress-plugin-katex
```

```ts
// oaspress.config.ts
import { katex } from 'oaspress-plugin-katex'

export default {
  // ...rest of the site config
  plugins: [katex()],
}
```

From then on, just write `$E = mc^2$` or `$$...$$` in your pages — no manual asset copying, no page-level head injection.

Tutorial (covering syntax, failure modes, and dark-theme notes): <https://oaspress.dev/guide/diagrams-math>
