---
title: 5 分钟换肤
description: 用 dev 与开发者工具即时预览主题变量、写 site.css 覆写主色、调整全站几何，并让暗色主题一并生效
---

# 5 分钟换肤

oaspress 站点的外观几乎全部由 CSS 变量驱动：颜色 token 来自 `@oas-ui/theme`（亮、暗两套），骨架几何由框架基线定义。换肤不需要改框架文件、也不需要重新构建——你只需要一个运行中的 dev 服务器和一个 CSS 覆写文件。

## 第 0 分钟：看现状

先起 dev 服务器：

```bash
pnpm dev        # http://localhost:4180
```

在浏览器打开站点，按 F12 打开开发者工具，在 Elements 面板选中 `<html>` 元素，在样式面板给它加一条内联声明：

```css
--oas-color-primary: #e11d48;
```

页面立刻换妆：链接、当前页指示、按钮、侧栏高亮——所有引用这个 token 的地方同时变色，包括 Shadow DOM 里的 oas-ui 组件（token 定义在 `:root`，自然继承进组件内部）。这就是即时预览：改浏览器里的变量只影响当前视图，刷新即还原，适合快速试色。

高频 token 速查（默认值摘自 `@oas-ui/theme`）：

| Token | 作用 | 亮色默认 | 暗色默认 |
| --- | --- | --- | --- |
| `--oas-color-primary` | 主色（链接 / 强调 / 选中） | `#0b6cff` | `#9ecdff` |
| `--oas-color-bg` | 页面底色 | `#ffffff` | `#18181b` |
| `--oas-color-text-primary` | 正文文字 | `#18181b` | `#fafafa` |
| `--oas-color-text-secondary` | 次级文字 | `#6e6e77` | `#c6c6ce` |
| `--oas-color-border` | 边框 | `#e4e4e7` | `#52525b` |
| `--oas-radius-lg` | 常用圆角 | `10px` | 同亮色 |
| `--oas-space-4` | 常用间距 | `16px` | 同亮色 |

圆角与间距 token 只有一套值，只有颜色 token 带 `html.dark` 暗色变体。

::: tip 骨架几何另有专属变量
顶栏高度、侧栏宽度等骨架几何是 `--docs-*` 前缀的另一组变量（如 `--docs-sidebar-width`，默认 `244px`），见下文「全站几何」。
:::

## 第 1 分钟：写 site.css

在浏览器里试出满意的颜色后，把它落成文件。在内容目录新建（或编辑）`assets/site.css`：

```css
:root {
  --oas-color-primary: #e11d48;
}
```

保存。dev 服务器监听这个文件，保存后自动刷新页面，无需手动刷新浏览器。`assets/site.css` 是站点样式覆写层，排在主题 token 与框架基线样式之后加载，所以同样的变量声明写在这里会赢得 cascade，成为正式生效值。

::: tip 什么保滚动、什么整页刷新
Markdown / HTML 内容文件保存时走原地热更新（保留滚动位置与焦点）；`site.css` 与配置文件变更则整页刷新。对换肤来说整页刷新反而直观——新主色下的首屏立刻可见。
:::

## 第 3 分钟：全站几何

颜色之外，全站的间距、栏宽与骨架形态由 `oaspress.config.ts` 的 `spacing` 与 `shellLayout` 控制。改配置同样保存即生效（dev 自动重载配置并刷新页面）：

```ts
export default {
  // ...
  shellLayout: 'sidebar-first',      // 通高侧栏骨架（默认 'topbar'）
  sidebarTreeLines: true,            // 侧栏分组竖向连接线（默认关闭）
  spacing: {
    maxWidth: '1320px',              // 全站版心最大宽度
    sidebarMainGap: '32px',          // 侧栏列与正文列间距
  },
}
```

保存后侧栏变为通高、分组之间出现竖向连接线、版心收紧到 1320px。`spacing` 共 6 个键（页边距 / 版心宽 / 侧栏宽 / 目录宽 / 两处列间距），每个键映射一个 `--docs-*` CSS 变量；非法值（如裸写 `'0'`、`var(...)`）会被忽略并在终端告警。连接线的颜色与间隙还可用 `--oas-sidenav-guide-color` / `--oas-sidenav-guide-pad` 变量微调。

全部键、默认值与校验规则见[配置参考](/guide/configuration)。

## 第 5 分钟：暗色一并生效

只覆写亮色组时，切到暗色主题会发现主色又变回默认蓝——暗色 token 的选择器 `html.dark` 比你的 `:root` 更具体，赢过了你的亮色覆写。所以换肤要亮暗各写一组：

```css
:root {
  --oas-color-primary: #0d9488;
  --oas-radius-lg: 14px;
}

html.dark {
  --oas-color-primary: #5eead4;
}
```

判断要点：

- **颜色 token**：亮色值写在 `:root`，暗色值写在 `html.dark`——两组都写，暗色才跟随你的品牌色；
- **圆角 / 间距等非颜色 token**：只有一套值，写在 `:root` 即可，亮暗共用；
- **变量写在哪一层**：写在 `assets/site.css`（最后加载，覆写必赢），不要改 `node_modules` 里的主题文件。

切换顶栏的主题控件（跟随系统 / 浅色 / 深色）逐态检查：两种主题下文字与底色都要可读，主色在暗色底上通常需要提亮一档。

## 再进一步

- **Tailwind v4 接入**：在 `assets/site.css` 引入 Tailwind 工具类、把 `--oas-*` 变量映射为 Tailwind 颜色，见[配置参考](/guide/configuration)的「使用 Tailwind CSS 定制样式」。
- **双主题分支的其他写法**（`data-theme` 属性、高对比主题）与主题三态持久化，见配置参考的主题一节。
- **token 全清单**：主题包 `@oas-ui/theme` 的 `index.css`（安装后在 `node_modules/@oas-ui/theme/index.css`），亮 / 暗 / 高对比三组变量都在这一个文件里。

## 下一步

- 阅读[配置参考](/guide/configuration)，查看 `spacing` 全部键、骨架形态与主题控件的完整说明。
- 阅读[页面编写](/guide/authoring)，了解 frontmatter、容器与 oas-ui 组件在正文中的用法。
