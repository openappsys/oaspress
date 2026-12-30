# oaspress-plugin-d2

中文 | [English](#english)

oaspress 官方 D2 插件：` ```d2 ` 围栏在**构建期**渲染为内联 SVG（SSR）——产物页面**零客户端 JavaScript**，无 JS 环境（爬虫、打印、禁 JS 阅读器）直接看到完整图表；暗色自动双份切换；svg 自带无障碍 `<title>`（支持围栏行 `alt="替代文本"` 约定）。渲染引擎为 d2 官方 WASM 构建 [@d2lang/d2](https://www.npmjs.com/package/@d2lang/d2)（MPL-2.0，未修改其源码，见包内 `NOTICE`）。

与 [mermaid 插件](https://www.npmjs.com/package/oaspress-plugin-mermaid)的本质差异：mermaid 在浏览器按需渲染（引擎拆 chunk 下发）；本插件全部工作发生在 `oaspress build` / dev 服务端，客户端没有任何图表代码。

## 用法

```sh
npm install oaspress-plugin-d2
```

```ts
// oaspress.config.ts
import { d2 } from 'oaspress-plugin-d2'

export default {
  // ...其余站点配置
  plugins: [d2()],
}
```

之后页面里直接写 ` ```d2 ` 围栏即可，无需页面脚本、无需手工配置：

````md
```d2 alt="登录判断流程图"
开始 -> 判断: 检查
判断 -> 通过: 是
判断 -> 开始: 否
```
````

## 选项

```ts
d2({
  themeID: 0,        // 亮色主题 ID（缺省 0 = Neutral Default）
  darkThemeID: 200,  // 暗色主题 ID（缺省 200 = Dark Mauve）
  layout: 'dagre',   // 布局引擎：dagre（缺省）| elk（TALA 为商业引擎，WASM 不含）
  sketch: false,     // 手绘 sketch 风格（缺省 false）
})
```

## 行为细节

- **alt 约定**：围栏信息行写 `alt="替代文本"`（与 mermaid 插件同口径），注入 svg `<title>` 与 `role="img"`/`aria-labelledby`；缺省补「图（d2）」，满足 axe svg-img-alt。
- **暗色机制**：每张图构建期渲染亮/暗两份 SVG（各自独立 id），插件注入的少量内联 CSS 按站点 `html.dark` class 切换显隐——与站点主题开关完全同步（mermaid 同款跟随机制），手动切换主题不脱节；同一时刻恰有一份进入无障碍树。
- **失败模式**：语法错误不中断构建——该图位置输出 `<pre class="oaspress-d2-error">` 错误块（含 d2 诊断信息，`data-oaspress-d2-error` 标记），页面其余内容不受影响。
- **成本**：构建期每个 worker 首渲染约 +150ms（WASM 初始化），此后约 5ms/图；npm 依赖安装约 21MB（WASM 引擎），站点产物只增加每图几 KB 的内联 SVG 与零客户端 JS。
- **文字可访问**：d2 输出的文字是真实 `<text>` 元素（非轮廓路径），可选中、可搜索、可读屏。

## 许可

本插件以 MIT OR Apache-2.0 双许可发布（与 oaspress 主仓一致）；依赖的 d2 WASM 构建（@d2lang/d2）为 MPL-2.0，以未修改的独立 npm 包分发，详见包内 `NOTICE`。

## English

[中文](#oaspress-plugin-d2) | English

The official oaspress D2 plugin: ` ```d2 ` fences are rendered into inline SVG **at build time** (SSR) — published pages contain **zero client-side JavaScript**, so crawlers, printing, and JS-disabled readers see the full diagram directly; dark mode switches automatically between two pre-rendered variants; the svg carries an accessible `<title>` (supports the fence-line `alt="alternative text"` convention). The rendering engine is the official d2 WASM build [@d2lang/d2](https://www.npmjs.com/package/@d2lang/d2) (MPL-2.0, unmodified — see the bundled `NOTICE`).

Essential difference from the [mermaid plugin](https://www.npmjs.com/package/oaspress-plugin-mermaid): mermaid renders on demand in the browser (engine shipped as a split chunk); this plugin does all its work during `oaspress build` / on the dev server, and the client ships no diagram code at all.

### Usage

```sh
npm install oaspress-plugin-d2
```

```ts
// oaspress.config.ts
import { d2 } from 'oaspress-plugin-d2'

export default {
  // ...rest of the site config
  plugins: [d2()],
}
```

From then on, just write ` ```d2 ` fences in your pages — no page scripts, no manual configuration needed.

### Options

```ts
d2({
  themeID: 0,        // light theme ID (default 0 = Neutral Default)
  darkThemeID: 200,  // dark theme ID (default 200 = Dark Mauve)
  layout: 'dagre',   // layout engine: dagre (default) | elk (TALA is commercial, not in the WASM build)
  sketch: false,     // hand-drawn sketch style (default false)
})
```

### Behavior details

- **alt convention**: write `alt="alternative text"` on the fence info line (same convention as the mermaid plugin); it becomes the svg `<title>` plus `role="img"`/`aria-labelledby`; when absent a default "图（d2）" title is applied, satisfying axe svg-img-alt.
- **Dark mode**: each diagram is rendered twice at build time (light/dark variants with disjoint ids); a small inline style injected by the plugin toggles visibility following the site's `html.dark` class — perfectly in sync with the site theme toggle (the same mechanism mermaid follows), even for manual toggles; exactly one variant is in the accessibility tree at any moment.
- **Failure mode**: syntax errors never break the build — the diagram position outputs a `<pre class="oaspress-d2-error">` block (with d2 diagnostics, marked by `data-oaspress-d2-error`), and the rest of the page is unaffected.
- **Cost**: the first render per worker adds ~150ms at build time (WASM init), then ~5ms per diagram; the npm dependency is ~21MB (the WASM engine), while site output only grows by a few KB of inline SVG per diagram and zero client JS.
- **Accessible text**: d2 emits real `<text>` elements (not outlined paths) — selectable, searchable, screen-reader friendly.

### License

This plugin is released under the MIT OR Apache-2.0 dual license (same as the oaspress repository); the bundled d2 WASM build (@d2lang/d2) is MPL-2.0, distributed unmodified as a separate npm package — see the bundled `NOTICE` file.
