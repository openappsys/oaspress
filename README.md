# oaspress

[![CI](https://github.com/openappsys/oaspress/actions/workflows/ci.yml/badge.svg)](https://github.com/openappsys/oaspress/actions/workflows/ci.yml)
[![Docs](https://img.shields.io/badge/docs-oaspress.dev-2563eb)](https://oaspress.dev)

## 简体中文

中文 | [English](#english)

原生、框架无关的内容站框架，面向文档、博客与 API 参考类内容站。输入 markdown 与一份 `oaspress.config.ts`，
输出静态 HTML / CSS + 原生 Web Components（壳层由 [oas-ui](https://oas-ui.dev/) 组件构成），
**客户端零框架运行时**——页面里没有任何组件库以外的 JS 框架。支持 `oaspress build` 静态产出与 `oaspress serve` 按需 SSR 双模部署；博客已内置，OpenAPI 文档生成属后续规划。

### 核心特性

- **纯静态产出**：`oaspress build` 输出纯静态 `dist/`（含完整 SEO head），任何静态服务器或 Pages 服务可托管；`dev` / `preview` 内置；`oaspress serve` 提供服务端实时部署（内容监听秒级增量重建）；
- **Markdown 管线**：标题锚点与目录、`::: tip / warning / details` 容器（支持任意嵌套）、代码组、脚注、GitHub 式提示块、任务列表、构建期 Shiki 双主题高亮（前端零高亮器脚本）；
- **代码块增强**：行高亮 / 行聚焦 / diff 标记 / 行号 / 复制按钮，meta 与行尾注释两种写法、语法可组合；
- **正文图片点击预览**：渐进增强为全屏预览浮层——SSR 保留原生 `<img>`（无 JS 可见、爬虫友好），组件按需加载原位替换，无图页面零额外 JS；
- **站内搜索**：Pagefind 构建期索引 + `Ctrl/Cmd+K` 搜索弹层，dev 实时可用，多语言按 `html lang` 分语言检索，关键词 `<mark>` 高亮（白名单净化，无注入面）；
- **多语言与 RTL**：`locales` 目录约定路由、17 语种内置界面词表（`ui` 逐键覆写）、`dir` 按 `lang` 自动推导（ar / he / fa 等），语言切换走 SPA 换页；
- **多版本文档**：`versions` 让历史版本以本地目录或外链共存，顶栏版本切换下拉，版本页侧栏 / 上下页 / SEO 在版本空间内闭环；
- **SEO 与发现性**：canonical / Open Graph / Twitter card / JSON-LD / sitemap / robots.txt / hreflang 自动产出；llms 产出（`llms.txt` / `llms-full.txt` / 每页 `.md` 镜像）；SPA 换页同步 head 元信息；
- **无障碍内置**：skip link、landmark 可读名、键盘可达、代码 token 对比度构建期校验，Playwright + axe 全页门禁（本地 `pnpm test:a11y` 与 CI）；
- **dev 体验**：内容热更新原地替换（保留滚动位置与焦点）、配置热重载免重启、新增高亮语言自动补载；
- **可定制**：两种页面骨架（通栏顶栏 / 通高侧栏）、`spacing` 页面几何、主题三态与切换控件外观、自定义 HTML 页、页面级模块脚本、生命周期插件钩子；
- **构建门禁**：死链检查默认拦截坏链、全量导入门禁控制客户端体积、性能预算测试。

### 快速开始

要求 Node.js `^22.18.0 || ^24.0.0 || >=26.0.0`、pnpm >= 12。CLI 自带非交互脚手架（不读 stdin、可在 CI 中直接使用；`--force` 才允许覆盖已存在的目标文件）。`pnpm dlx` 免安装直接执行；想全局安装也可 `pnpm i -g oaspress`（之后裸 `oaspress` 命令可用）：

```bash
pnpm dlx oaspress init my-docs --title 我的文档站
cd my-docs
pnpm install
pnpm dev        # http://localhost:4180
```

### 文档

完整指南见文档站：

| 指南 | 内容 |
| --- | --- |
| [快速开始](https://oaspress.dev/guide/getting-started) | 安装、三种起步方式、CLI 参考与仓库开发测试 |
| [配置参考](https://oaspress.dev/guide/configuration) | `DocsConfig` 全部字段、骨架、间距、主题与多版本 |
| [页面编写](https://oaspress.dev/guide/authoring) | frontmatter、容器、代码块增强与页面脚本 |
| [构建与部署](https://oaspress.dev/guide/deployment) | 产物结构、SEO、静态托管、子路径部署、局域网访问与 dev 细节 |
| [站内搜索](https://oaspress.dev/guide/search) | Pagefind 索引、搜索弹层交互与多语言检索 |
| [多语言与 RTL](https://oaspress.dev/guide/i18n) | locales 路由、界面词表覆写与 RTL 推导 |
| [无障碍](https://oaspress.dev/guide/accessibility) | 内置无障碍设计与 axe 门禁口径 |
| [内置博客](https://oaspress.dev/guide/blog) | 文章 / 列表分页 / 标签归档 / RSS 2.0（`blog: {}` 即开启） |
| [图表与数学](https://oaspress.dev/guide/diagrams-math) | Mermaid / KaTeX / D2 / chart 四个官方插件接入 |
| [插件开发](https://oaspress.dev/guide/plugin-author) | 五钩子 + 三数据字段契约、示例插件全解 |
| [主题定制](https://oaspress.dev/guide/theming) | Design Token 覆写与站点样式注入 |
| [非目标与路线图](https://oaspress.dev/guide/roadmap) | 当前不做项、已知限制与后续里程碑 |

### 许可

MIT 或 Apache-2.0 双许可（任选其一，与 `oas-ui` 一致），见 `LICENSE`、`LICENSE-MIT`、`LICENSE-APACHE`。

---

## English

[中文](#简体中文) | English

A native, framework-agnostic content site framework for documentation, blogs, and API references. Write markdown and an `oaspress.config.ts`; the build outputs static HTML / CSS plus native Web Components (the page shell is composed of [oas-ui](https://oas-ui.dev/) components) with **zero client framework runtime** — no JS framework beyond the component library ever ships to the page. It supports both static output via `oaspress build` and on-demand SSR via `oaspress serve`; blogging is built in, with OpenAPI docs generation planned next.

### Features

- **Pure static output**: `oaspress build` emits a fully static `dist/` (complete SEO head included) that any static server or Pages service can host; `dev` / `preview` servers are built in; `oaspress serve` ships production real-time deployment (content-watched sub-second incremental rebuilds);
- **Markdown pipeline**: heading anchors and TOC, `::: tip / warning / details` containers (arbitrarily nestable), code groups, footnotes, GitHub-style alerts, task lists, and build-time Shiki dual-theme highlighting (zero highlighter scripts in the browser);
- **Code block enhancements**: line highlight / focus / diff markers / line numbers / copy button, via meta or end-of-line comments, with composable syntax;
- **In-page image click preview**: progressively enhanced into a fullscreen viewer — SSR keeps native `<img>` (visible without JS, crawler-friendly), the component lazy-loads and replaces in place, zero extra JS on pages without images;
- **Site search**: Pagefind build-time index + `Ctrl/Cmd+K` palette, live in dev, per-language search by `html lang`, keyword `<mark>` highlighting (sanitized via whitelist, no injection surface);
- **i18n & RTL**: `locales` directory-based routing, built-in UI strings in 17 languages (per-key `ui` overrides), `dir` derived automatically from `lang` (ar / he / fa, etc.), language switching via SPA navigation;
- **Multi-version docs**: `versions` lets historical releases coexist as local directories or external links; a version switcher dropdown in the top bar; version-scoped sidebar / pagination / SEO;
- **SEO & discoverability**: canonical / Open Graph / Twitter card / JSON-LD / sitemap / robots.txt / hreflang emitted automatically; llms outputs (`llms.txt` / `llms-full.txt` / a `.md` mirror per page); head metadata synced across SPA navigations;
- **Accessibility built in**: skip link, named landmarks, keyboard reachable, build-time code token contrast checks, Playwright + axe full-site gate (local `pnpm test:a11y` and CI);
- **Dev experience**: in-place content hot replacement (preserving scroll position and focus), config hot reload without restart, automatic loading of newly used highlighting languages;
- **Customizable**: two page shells (full-width top bar / full-height sidebar), `spacing` page geometry, three-state theme and switcher appearance, custom HTML pages, page-level module scripts, lifecycle plugin hooks;
- **Build gates**: dead-link checking blocks broken links by default, barrel-import gating controls client bundle size, performance budget tests.

### Quick Start

Requires Node.js `^22.18.0 || ^24.0.0 || >=26.0.0` and pnpm >= 12. The CLI ships a non-interactive scaffold (no stdin, CI-safe; `--force` is required to overwrite existing target files). `pnpm dlx` runs it without any prior install; alternatively `pnpm i -g oaspress` for a global `oaspress` command:

```bash
pnpm dlx oaspress init my-docs --title "My Docs"
cd my-docs
pnpm install
pnpm dev        # http://localhost:4180
```

### Documentation

Full guides live on the docs site:

| Guide | Contents |
| --- | --- |
| [Getting Started](https://oaspress.dev/guide/getting-started) | Installation, three ways to start, CLI reference, repo development & testing |
| [Configuration](https://oaspress.dev/guide/configuration) | Every `DocsConfig` field, shells, spacing, theme, multi-version |
| [Authoring](https://oaspress.dev/guide/authoring) | Frontmatter, containers, code block enhancements, page scripts |
| [Deployment](https://oaspress.dev/guide/deployment) | Output structure, SEO, static hosting, sub-path deployment, LAN access, dev details |
| [Site Search](https://oaspress.dev/guide/search) | Pagefind indexing, palette interactions, multilingual search |
| [i18n & RTL](https://oaspress.dev/guide/i18n) | locales routing, UI string overrides, RTL derivation |
| [Accessibility](https://oaspress.dev/guide/accessibility) | Built-in accessibility design and the axe gate |
| [Built-in Blog](https://oaspress.dev/guide/blog) | Posts, paginated lists, tag archives, RSS 2.0 (`blog: {}` turns it on) |
| [Diagrams & Math](https://oaspress.dev/guide/diagrams-math) | The four official plugins: Mermaid / KaTeX / D2 / chart |
| [Plugin Authoring](https://oaspress.dev/guide/plugin-author) | The five-hook + three-data-field contract, full example plugin |
| [Theming](https://oaspress.dev/guide/theming) | Design Token overrides and site style injection |
| [Non-goals & Roadmap](https://oaspress.dev/guide/roadmap) | Current non-goals, known limitations, upcoming milestones |

### License

Dual-licensed under MIT OR Apache-2.0 (your choice), the same as `oas-ui`. See `LICENSE`, `LICENSE-MIT`, `LICENSE-APACHE`.
