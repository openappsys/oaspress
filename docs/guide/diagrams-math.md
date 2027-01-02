---
title: 图表与数学公式
description: Mermaid 流程图（客户端按需）、D2 文本制图（构建期 SSR）、KaTeX 数学公式（构建期 SSR）与 chart 数据图表（零客户端代码）四个官方插件，本页自身即活示例
head:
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

oaspress 的「客户端零框架运行时」承诺不排斥富内容，官方提供四个插件，一行接入：

- **`oaspress-plugin-mermaid` → 客户端按需**：SSR 输出占位 div（源码转义内联），渲染脚本并入客户端 bundle（本体 <3KB，无图页面空转、零副作用），mermaid 引擎经动态 `import()` 拆 chunk、首次渲染时才拉取——不破坏零运行时承诺；
- **`oaspress-plugin-d2` → 构建期 SSR 零客户端 JS**：文本制图在 build 时渲染为 SVG（亮暗双份随站点主题切换），含图页也零 JS 增量；
- **`oaspress-plugin-katex` → 构建期 SSR**：公式在 build 时渲染成静态 HTML + CSS（含 MathML 无障碍双输出），页面**零公式 JavaScript**——零运行时的最优形态；样式只在公式页自动注入，katex 资产由插件包自动供给。
- **`oaspress-plugin-chart` → 零客户端代码**：```chart 围栏经纯语法适配层直出 oas-ui 的 `<oas-chart>` 自定义元素（11 图型、token 主题亮暗热跟随）——插件自身不带任何客户端脚本，渲染完全由组件库承担。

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
| 零运行时承诺 | 兼容：渲染脚本本体 <3KB 并入客户端 bundle（无图页面空转零副作用），mermaid ESM 拆 chunk 运行时才拉 | 最优兼容：只有 CSS + 按需字体，且仅公式页注入 |
| 无图 / 无公式页 | 零图表请求 | 零请求 |
| 失败模式 | 运行时降级（警告 + 保留源码文本，不炸页） | 构建期拦截（语法错误构建即失败，不带病上线） |

## 接入：装包 + 一行 plugins

```sh
pnpm add oaspress-plugin-mermaid oaspress-plugin-d2 oaspress-plugin-katex oaspress-plugin-chart
```

```ts
// oaspress.config.ts
import { mermaid } from 'oaspress-plugin-mermaid'
import { katex } from 'oaspress-plugin-katex'

export default {
  // ...其余站点配置
  plugins: [mermaid(), katex()],
} satisfies DocsConfig
```

完成。两个插件包各自接管了旧手工配方的全部环节：

- **mermaid 插件**：覆写 fence 渲染器（mermaid 围栏 → SSR 占位 div，其余围栏回落内置代码高亮）；客户端渲染脚本并入 bundle（无需页面级 `<script>` 引用），含按需渲染、暗色跟随重渲染与 svg 无障碍 `<title>` 注入；
- **katex 插件**：注册公式插件（构建期渲染，语法错误构建即拦截）；页面含公式时自动注入 KaTeX 样式 link（无需页级 frontmatter head）；katex CSS 与字体由包内构建时从 katex 发行目录挑拣组装，dev 与 build 自动供给到 `/katex/`，无需手工拷贝。

之后页面里直接写 ` ```mermaid ` 围栏和 `$...$` / `$$...$$` 公式即可。包内实现细节见各包 README 与 [GitHub 源码](https://github.com/openappsys/oaspress/tree/main/packages/plugin-mermaid)。

## Mermaid 用法细节

**alt 约定**：围栏信息行可写 `alt="替代文本"`（如本页顶部两张图的写法），客户端渲染后会作为 svg `<title>` 注入——mermaid 产物 svg 带 `role="img"` 但无替代文本，注入可及名是无障碍硬要求（axe `svg-img-alt`）；未写 alt 时回退「图表 + 类型」。

**无 JS 回落**：占位 div 内联的是 HTML 转义后的源码，无 JS 环境（爬虫、禁用脚本）显示可读源码文本——渐进增强而非空白；占位无 `<a href>`，死链检查不受影响。

**暗色跟随**：站点主题态由 `html.dark` class 承载，脚本监听该 class 变化后重新 `initialize` 并整批重画（mermaid 不支持运行时换主题重入；`mermaid.render` 并发不安全，逐张 `await`；源码在首渲染前缓存，避免重渲染时读到 svg 内文本）。

**占位排版**（可选的站点定制，本页即用）：插件包不替站点决定图表的对齐与溢出策略，需要时在页面 frontmatter `head` 或站点 `site.css` 里加：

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

## D2 文本制图

官方插件 `oaspress-plugin-d2`（`plugins: [d2()]` 一行接入）与 mermaid 的本质差异在渲染时机：` ```d2 ` 围栏在**构建期**经 d2（官方 WASM 构建）渲染成内联 SVG，产物页面**零客户端 JavaScript**——无 JS 环境（爬虫、打印、禁用脚本）直接看到完整图表；mermaid 则是客户端按需渲染（引擎拆 chunk 下发），按页面要不要图表运行时各取所需。

架构图活示例（中文标签直接进 SVG，验证 CJK 渲染）：

```d2
客户端: 浏览器
网关: API 网关
服务: 业务服务
数据库.shape: cylinder
客户端 -> 网关: HTTPS 请求
网关 -> 服务: 路由转发
服务 -> 数据库: 读写
```

`alt` 约定活示例（围栏信息行写 `alt="替代文本"`，注入 svg `<title>` 与 `role="img"`，与 mermaid 插件同一约定）：

```d2 alt="发布流水线"
提交 -> 构建: push
构建 -> 测试: 产物
测试 -> 部署: 全部通过
测试 -> 提交: 失败，修复后重新提交
```

**失败模式**：语法错误不中断构建——该图位置输出错误块（`oaspress-d2-error`，含 d2 诊断），页面其余内容不受影响。**暗色**：每张图构建期渲染亮/暗双份 SVG，随站点主题（`html.dark`）切换显隐，同一时刻恰有一份进入无障碍树。**许可**：插件含 d2 官方 WASM 构建（MPL-2.0，未修改源码），NOTICE 随包分发。想写自己的插件（fence 渲染器、pageHead、transformHtml 都是可挂载点），见[编写你的第一个插件](/guide/plugin-author)。

## Chart 数据图表

官方插件 `oaspress-plugin-chart`（`plugins: [chart()]` 一行接入）：` ```chart ` 围栏写一份 oas-chart 组件方言 JSON（`type` / `data` / `options`），构建期输出 `<oas-chart>` 元素——纯语法适配层，插件本身**零客户端代码、零第三方引擎**；图表由站点 `@oas-ui/ui`（>=2.7.3）的自研 SVG 图表组件渲染（11 种图型，SPA 插入即自动升级），主题色全部走站点设计 token（亮暗热跟随），`"options": { "label": true }` 一键开启常驻数据标签，页面无图时零图表请求。

柱状图活示例（围栏信息行 `alt="替代文本"` → 元素 `aria-label`，与 mermaid 插件同一约定；默认不上屏数字，坐标读数靠组件内建轴刻度）：

```chart alt="季度营收柱状图"
{
  "type": "bar",
  "data": {
    "labels": ["Q1", "Q2", "Q3", "Q4"],
    "series": [{ "name": "营收", "data": [12, 19, 8, 15] }]
  }
}
```

折线图活示例（`"options": { "label": true }` 一键开启常驻数据标签，数值直接标在数据点旁）：

```chart
{
  "type": "line",
  "data": {
    "labels": ["周一", "周二", "周三", "周四", "周五"],
    "series": [{ "name": "访问量", "data": [42, 58, 35, 71, 63] }]
  },
  "options": { "label": true }
}
```

**失败模式**：配置 JSON 解析失败 / 非对象不炸页——该位置输出错误块（`oaspress-chart-error`），页面其余内容不受影响；data 非法时组件内建空态承接。

## KaTeX 用法细节

**语法**：`$E = mc^2$` 行内（与文字同行排版）、`$$...$$` 块级（独立成段居中展示）。

**按页注入**：插件包用置标 core rule 在渲染期探测页面是否含公式 token（`math_inline` / `math_block` 等），只对公式页返回 KaTeX 样式 link——无公式页面零 KaTeX 请求，这正是旧手工配方「页级 frontmatter head」的自动化形态。

**资产供给**：`publicAssets` 只含 `katex.min.css` 与 `fonts/`（CSS 内 font-face 按需加载，公式页实际只拉 4 个左右 woff2；字体路径相对 `fonts/`，目录结构原样无需改 CSS）。

## 想改用手写配方？

插件包把旧手工配方的三个易错点全部内置了，自己手写时它们会重新出现：**KaTeX 插件是 CJS**（`md.use` 前必须解包 `.default`，否则 `plugin.apply is not a function`）；**页面 head 是 `[tag, attrs?, content?]` 元组**（对象形式被清洗静默跳过、无任何报错）；**katex 资产要手工挑拣安置**（只拷 `katex.min.css` + `fonts/`，字体全集拷入即可）。插件包源码就是现成的参考实现，见 [GitHub](https://github.com/openappsys/oaspress/tree/main/packages/plugin-katex)。

## 失败模式

- **KaTeX：构建期拦截。** 插件默认 `throwOnError`——宏拼写错误、语法错误在 build 时直接抛错，构建失败即暴露，不会带病上线；修好再建即可。
- **Mermaid：运行时降级（devWarn）。** `parse`（`suppressErrors: true`）失败的图 `console.warn` 输出首行源码摘要定位，占位 div 保留可读源码文本，页面其余内容完全不受影响；`render` 意外抛错同样 catch 降级（双保险）。
- **主题切换：** mermaid 不支持对已渲染图运行时换主题重入——监听 `html.dark` class 变化（oaspress 主题态承载方式），重新 `initialize` 后整批重画；`mermaid.render` 并发调用不安全，必须逐张 `await`；源码务必在首渲染前缓存（渲染后占位内已是 svg，重读 `textContent` 会拿到 svg 内文本导致假失败）。

延伸阅读：[配置参考](/guide/configuration)（`plugins` 字段）、[页面编写](/guide/authoring)（页面级脚本与资源机制）、[主题](/guide/theming)（暗色变量与主题态）。
