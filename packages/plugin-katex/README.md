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

## 选项

`katex()` 接受可选配置（均带运行时校验：类型不符 / 未知键在工厂调用期直接抛错，构建启动时定位；三者直通 katex 渲染选项，语义与默认值以 katex 文档为准，本包不做二次包装）：

```ts
// oaspress.config.ts
import { katex } from 'oaspress-plugin-katex'

export default {
  // ...其余站点配置
  plugins: [
    katex({
      // katex 宏定义：配置后公式里可直接用宏名，如 $\RR$
      macros: { '\\RR': '\\mathbb{R}' },
      // katex 严格模式：boolean 或 'warn'（katex 缺省）| 'error' | 'ignore' | 'since'
      strict: 'ignore',
      // 信任输入：true 放开 \href / \includegraphics 等指令，仅对可信内容开启
      trust: true,
    }),
  ],
}
```

- `macros`：katex `macros` 选项，值为字符串的宏映射（如 `{'\\RR': '\\mathbb{R}'}` 后即可写 `$\RR$`）；
- `strict`：katex `strict` 选项；设 `'error'` 时非严格语法在构建期渲染为错误标记（`katex-error`），便于 CI 拦截；
- `trust`：katex `trust` 选项；`true` 放开 `\href`、`\includegraphics` 等受信指令（缺省 `false`，公式来自可信内容再开启）。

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

### Options

`katex()` accepts optional configuration (all options are runtime-validated: wrong types or unknown keys throw at factory-call time, so misconfiguration is located at build startup; the three options pass straight through to katex's own render options — semantics and defaults follow the katex documentation, with no extra wrapping in this package):

```ts
// oaspress.config.ts
import { katex } from 'oaspress-plugin-katex'

export default {
  // ...rest of the site config
  plugins: [
    katex({
      // katex macros: once configured, macro names are usable directly in math, e.g. $\RR$
      macros: { '\\RR': '\\mathbb{R}' },
      // katex strict mode: boolean or 'warn' (katex default) | 'error' | 'ignore' | 'since'
      strict: 'ignore',
      // Trust the input: true enables commands like \href / \includegraphics
      // (only turn on for trusted content)
      trust: true,
    }),
  ],
}
```

- `macros`: the katex `macros` option — a map of string-valued macros (e.g. `{'\\RR': '\\mathbb{R}'}` lets you write `$\RR$`);
- `strict`: the katex `strict` option; with `'error'`, non-strict syntax renders as an error marker (`katex-error`) at build time, convenient for CI interception;
- `trust`: the katex `trust` option; `true` enables trusted commands like `\href` and `\includegraphics` (defaults to `false`; enable only when the math comes from trusted content).
