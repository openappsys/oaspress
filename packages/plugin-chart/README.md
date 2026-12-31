# oaspress-plugin-chart

中文 | [English](#english)

oaspress 官方数据图表插件（**纯语法适配层**）：` ```chart ` 围栏（内容为 oas-chart 组件方言 JSON）构建期输出 `<oas-chart>` 元素——插件本身**零客户端代码、零第三方引擎依赖**；图表由站点 `@oas-ui/ui`（>=2.7.3）的自研 SVG 图表组件渲染（11 种图型、token 主题亮暗热跟随、内建 ARIA 可及名与空态），元素由站点 oas-ui 组件注册体系升级（SPA 插入即自动渲染），配置转义后内联进元素属性（防注入），坏 JSON 降级错误块不炸构建。

## 方言映射

围栏 JSON 的形状与 `<oas-chart>` 元素属性的对应关系：

| 围栏 JSON 键 | 元素属性 | 说明 |
| --- | --- | --- |
| `"type"` | `type="…"` | 图型：`line`（缺省）/ `bar` / `pie` / `area` / `donut` / `stacked-bar` / `radar` / `polar-area` / `horizontal-bar` / `gauge` / `funnel`；缺失 / 非字符串不输出属性（组件缺省 `line` 兜底） |
| `"data"` | `data="…"` | `{ labels: [...], series: [{ name, data: [...] }] }`（JSON 字符串，转义内联）；缺失 / 非对象不输出属性（组件内建空态承接） |
| `"options"` | `options="…"` | 组件选项（JSON 字符串）；如 `"label": true` 一键开启常驻数据标签 |
| 围栏信息行 `alt="…"` | `aria-label="…"` | 可及名（同 mermaid 插件约定）；未写不输出属性（组件按图型走 i18n 内建可及名兜底） |
| 其他自由键 | — | 忽略（方言不锁定键集，组件属性面没有对应承接位） |

## 用法

```sh
npm install oaspress-plugin-chart
```

```ts
// oaspress.config.ts
import { chart } from 'oaspress-plugin-chart'

export default {
  // ...其余站点配置
  plugins: [chart()],
}
```

之后页面里直接写 ` ```chart ` 围栏即可，围栏内容是一份 oas-chart 组件方言 JSON：

````md
```chart alt="季度营收柱状图"
{
  "type": "bar",
  "data": {
    "labels": ["Q1", "Q2", "Q3", "Q4"],
    "series": [{ "name": "营收", "data": [12, 19, 8, 15] }]
  }
}
```
````

数据标签（每根柱子 / 数据点旁常驻数值）一键开启：围栏 JSON 写 `"options": { "label": true }`；缺省关闭（通行形态：坐标轴 + 内建轴刻度读数，不上屏数字）。

教程（含活示例、alt 约定与失败模式说明）：<https://oaspress.dev/guide/diagrams-math>

## 依赖与形态

- **运行时依赖只有 oaspress 本身**（peer）与站点侧的 `@oas-ui/ui >=2.7.3`（peer）——图表引擎（`<oas-chart>` 自研 SVG 组件）由站点已接入的 oas-ui 组件体系供给：客户端按 DOM 扫描 `oas-chart` 元素动态加载对应组件切片（无图页面零请求），无第三方图表引擎。
- **构建期只做形状搬运**：围栏 JSON 经纯映射函数拆为元素属性，`data` / `options` JSON.stringify 后 HTML 属性转义内联（只转义不解析语义，防属性逃逸注入）。
- **无客户端脚本**：插件不注入任何 clientScripts——自定义元素由站点 oas-ui 注册体系升级，SPA 换页插入即自动渲染。
- **主题与无障碍全在组件**：颜色全部走设计 token（亮暗热跟随，无销毁重建）；容器 `role="img"` + 可及名（`aria-label` 属性优先，缺省按图型走 i18n）；data 非法时内建空态。
- **失败模式**：坏 JSON / 非对象 JSON 不抛——该围栏位置降级为错误块（`pre.oaspress-chart-error`，d2 插件同款口径），不中断构建。

## 许可

MIT OR Apache-2.0（本包）。图表渲染由 [oas-ui](https://github.com/openappsys/oas-ui) 的 `<oas-chart>` 组件承担（MIT OR Apache-2.0）。

## English

[中文](#oaspress-plugin-chart) | English

The official oaspress data-chart plugin (**a pure syntax adapter**): a ` ```chart ` fence (whose content is an oas-chart component dialect JSON) outputs an `<oas-chart>` element at build time — the plugin itself has **zero client-side code and zero third-party engine dependencies**; the chart is rendered by the self-developed SVG chart component from the site's `@oas-ui/ui` (>=2.7.3, 11 chart types, design-token theming with live light/dark following, built-in ARIA accessible names and empty states), and the element is upgraded by the site's oas-ui component registry (SPA insertion renders automatically). Config JSON is escaped and inlined into element attributes (injection-safe); bad JSON degrades to an error block without breaking the build.

### Dialect mapping

How the fence JSON maps to `<oas-chart>` element attributes:

| Fence JSON key | Element attribute | Notes |
| --- | --- | --- |
| `"type"` | `type="…"` | Chart type: `line` (default) / `bar` / `pie` / `area` / `donut` / `stacked-bar` / `radar` / `polar-area` / `horizontal-bar` / `gauge` / `funnel`; missing / non-string omits the attribute (the component defaults to `line`) |
| `"data"` | `data="…"` | `{ labels: [...], series: [{ name, data: [...] }] }` (JSON string, escaped inline); missing / non-object omits the attribute (the component's built-in empty state takes over) |
| `"options"` | `options="…"` | Component options (JSON string); e.g. `"label": true` turns on persistent data labels in one line |
| Fence-line `alt="…"` | `aria-label="…"` | Accessible name (same convention as the mermaid plugin); omitted → no attribute (the component falls back to its per-type i18n built-in name) |
| Any other keys | — | Ignored (the dialect does not lock the key set; the component attribute surface has no slot for them) |

### Usage

```sh
npm install oaspress-plugin-chart
```

```ts
// oaspress.config.ts
import { chart } from 'oaspress-plugin-chart'

export default {
  // ...rest of the site config
  plugins: [chart()],
}
```

From then on, just write ` ```chart ` fences in your pages — the fence content is an oas-chart component dialect JSON:

````md
```chart alt="Quarterly revenue bar chart"
{
  "type": "bar",
  "data": {
    "labels": ["Q1", "Q2", "Q3", "Q4"],
    "series": [{ "name": "Revenue", "data": [12, 19, 8, 15] }]
  }
}
```
````

Persistent data labels (a value printed beside every bar / data point) turn on in one line: add `"options": { "label": true }` to the fence JSON; off by default (the common form: axes with built-in tick readings, no on-canvas numbers).

Tutorial (with live examples, the alt convention, and failure modes): <https://oaspress.dev/guide/diagrams-math>

### Dependencies and shape

- **The only runtime dependencies are `oaspress` itself (peer) and the site-side `@oas-ui/ui >=2.7.3` (peer)** — the chart engine (the `<oas-chart>` self-developed SVG component) is supplied by the oas-ui component system the site already integrates: the client loads the matching component slice on demand by scanning the DOM for `oas-chart` elements (pages without charts make zero requests); no third-party chart engine.
- **Build time only reshapes**: the fence JSON is split into element attributes by a pure mapping function; `data` / `options` are `JSON.stringify`-ed and HTML-attribute-escaped inline (escaping only, no semantic parsing, injection-safe).
- **No client scripts**: the plugin injects no clientScripts — the custom element is upgraded by the site's oas-ui registry, so SPA navigation renders it automatically.
- **Theming and accessibility live in the component**: all colors use design tokens (live light/dark following, no destroy-and-rebuild); a `role="img"` container with an accessible name (`aria-label` attribute wins, per-type i18n fallback); invalid data falls to the built-in empty state.
- **Failure mode**: bad / non-object JSON never throws — the fence position degrades to an error block (`pre.oaspress-chart-error`, same convention as the d2 plugin) without interrupting the build.

### License

MIT OR Apache-2.0 (this package). Chart rendering is provided by the `<oas-chart>` component of [oas-ui](https://github.com/openappsys/oas-ui) (MIT OR Apache-2.0).
