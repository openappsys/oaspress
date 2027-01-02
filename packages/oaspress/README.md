# oaspress

中文 | [English](#english)

原生、框架无关的内容站框架（面向文档、博客与 API 参考）：输入 Markdown 与一份 `oaspress.config.ts`，构建期输出静态 HTML / CSS 与原生 Web Components（壳层由 `@oas-ui/ui` 组件构成），**客户端零前端框架运行时**。支持 `oaspress build` 静态产出与 `oaspress serve` 按需 SSR 双模部署；博客体系已内置（`blog`），OpenAPI 文档生成列入后续路线图。

## 安装

```bash
pnpm add -D oaspress
```

环境要求：Node.js `^22.18.0 || ^24.0.0 || >=26.0.0`（支持 22 / 24 LTS 线与 26+）、pnpm `>=12`。

## 创建新站（init 脚手架）

框架 CLI 内置非交互脚手架（零客户端文件起步；不读 stdin，适配 CI）：

```bash
oaspress init my-docs --title 我的文档站
cd my-docs
pnpm install
pnpm dev        # http://localhost:4180
```

- `dir` 缺省为当前目录；`--title` 缺省取目标目录名；`--force` 才允许覆盖已存在的
  同名目标文件（不带 `--force` 时先整批检查，发现冲突直接报错退出、零落盘）。
- 生成的站点不含任何客户端文件：客户端运行时与基线样式由框架包内置；需要自定义
  外观时新建 `assets/site.css` 纯 CSS 覆写即可。

Peer 依赖（宿主需自行安装）：

- `@oas-ui/ui`（侧栏 SSR 渲染依赖 `oas-sidenav`，需使用包含该组件的正式版本，如 `>=2.7.3`）
- `@oas-ui/theme`、`@oas-ui/icons`、`@oas-ui/i18n`（`>=2.7.3`，主题 token、图标解析与组件内置文案语言同步）
- `typescript`（可选，`>=5.6`）

> 版本说明：`@oas-ui/ui` peer 下界在 `oas-ui@2.7.3` 发布时同步收紧至 `>=2.7.3`；若使用当前仓库本地未发布构建，请确保已先构建 `@oas-ui/ui` 的 `dist`。

## 客户端运行时与基线样式（内置分发）

安装后**无需任何客户端文件**：框架通过入口虚拟模块自动加载包内客户端运行时
（组件按需注册、SPA 路由、站内搜索、主题切换等，正文图片默认渐进增强为
`oas-image` 点击预览——SSR 保持原生 `<img>`，组件按需动态加载、不进首屏静态依赖图）
与基线样式（`oaspress/styles.css`，主题 token → 可选皮肤层 → 基线样式 →
可选站点覆写的加载顺序）。两个可选出口：

- **样式覆写**：放 `assets/site.css`（排在基线之后加载，纯 CSS 覆写，无需复制框架文件）；
- **高级自定义入口**：放 `assets/client.ts` 接管客户端 JS 启动逻辑（基线样式与 `assets/site.css` 仍由框架自动加载；可与包内启动函数组合）：

  ```ts
  import { bootDocsClient } from 'oaspress/client'

  await bootDocsClient()
  // 此处可继续注册站点自有扩展逻辑
  ```

## CLI

```bash
oaspress dev     [--config <path>] [--port <n>] [--host <addr>]                    # 开发服务器（默认端口 4180）
oaspress build   [--config <path>]                                                 # 构建静态站点到输出目录
oaspress serve   [--config <path>] [--port <n>] [--host <addr>] [--log-format <pretty|json>]   # 生产级实时部署：启动即构建 + 内容监听秒级重建（默认端口 4182）
oaspress preview [--config <path>] [--port <n>] [--host <addr>]                    # 预览构建产物（默认端口 4181）
oaspress init    [dir] [--title <标题>] [--force]                                  # 生成新站骨架（缺省当前目录，冲突需 --force）
```

- `--host <addr>`：监听地址，缺省绑定 `'127.0.0.1'`（仅本机回环，显式 `'localhost'` 同样归一）；`--host 0.0.0.0` 或裸 `--host` 开放局域网访问，`--host` 优先于配置的 `host`。
- `--log-format <pretty|json>`（仅 `serve`）：`json` 输出单行结构化 JSON（stdout 全行可解析，Loki / ClickHouse 直采），也可用环境变量 `OASPRESS_LOG_FORMAT` 设置。
- 在 `package.json` scripts 里配置好后直接用 `pnpm dev` / `pnpm build` / `pnpm serve` / `pnpm preview` 调用即可。

## 配置示例

`oaspress.config.ts`（经 Vite `loadConfigFromFile` 打包加载，支持标准 TypeScript 与本地相对模块 import；dev 下改配置或其本地依赖文件自动重建 server 并刷新页面，配置写坏时保留当前服务仅告警）：

```ts
import type { DocsConfig } from 'oaspress'

export default {
  title: '我的文档站',
  description: '框架无关的文档站',
  siteUrl: 'https://oaspress.dev',
  lang: 'zh-CN',
  // 品牌图标（public/ 下的静态资源）：品牌区升级为「图标 + 站点标题」（两种骨架均生效，
  // 地址自动带 base 前缀；与 favicon 可共用同一图标文件）
  logo: '/logo.svg',
  sidebar: [
    { text: '指南', items: [{ text: '介绍', link: '/' }] },
  ],
} satisfies DocsConfig
```

完整配置字段、页面骨架（`shellLayout`）、边距间距（`spacing`）、侧栏连接线（`sidebarTreeLines`）、顶栏切换外观（`langSwitch` / `themeSwitch` / `switchTrigger`）与多语言说明见仓库根 [README](https://github.com/openappsys/oaspress#readme)。

## 子路径部署（`base`）

站点挂在域名子路径下（如 GitHub Pages 项目地址）时配置 `base`（如
`base: '/oaspress/'`，写法自动归一）：产物仍平铺在 `outDir` 根，把产物目录整体
挂到服务器子路径即可；全部站内输出 URL（导航 / 侧栏 / SEO / sitemap / llms /
搜索索引等）自动带前缀，dev / preview 把带前缀请求剥回核心路由处理。与
`siteUrl` 的分工：`siteUrl` 只写协议 + 域名根，路径前缀由 `base` 表达。未配置
时为根路径部署，行为不变。详见仓库根 README「子路径部署（base）」。

## 构建期死链检查

`build` 在产物写完后默认扫描渲染产物的内部 `<a href>`（页面路由 / 静态文件 / 页内锚点；
外链与任何协议链接跳过；`<script>` / `<style>` / 注释内文本不误报），发现死链直接让
构建失败并逐条列出源页面、链接与原因。`ignoreDeadLinks` 可配置：`true` 完全跳过；
字符串数组为豁免名单（精确匹配完整 href 或路径部分，尾部 `*` 为前缀匹配）。

## 多版本文档（`versions`）

配置 `versions` 可让历史版本与当前版本共存：本地版本给 `label` + `prefix` + `dir`
（版本内容目录，相对配置文件目录），外链版本给 `label` + `href`（二选一）。顶栏
版本徽标升级为版本切换下拉（当前项打勾、缺页时按回退链取该版本真实存在的路由，
空版本目录不生成菜单项）；版本路由形如
`/v0.9/...` 与 `/en/v0.9/...`（版本前缀在语言前缀之后），版本页侧栏 / 上下页 /
面包屑在版本空间内闭环，sitemap / canonical 覆盖版本页，llms 与 `.md` 镜像聚焦
当前主版本。本地版本 `prefix` 不得与主内容顶层路径段（含各语言目录下的首段）
同名：build 或 dev 启动时同名冲突明确报错，dev 热重载遇到冲突保留当前运行的
服务并输出警告。未配置时保持原 `version` 文字徽标行为不变。详见仓库根 README
「多版本文档（versions）」。

## 插件（`plugins`，唯一扩展契约）

`plugins` 是 oaspress **唯一**的扩展机制：内容能力钩子（`markdownIt` / `clientScripts` /
`head` / `pageHead(env)` / `publicAssets`）与生命周期钩子（`transformHead` /
`transformHtml` / `buildEnd`）走同一数组同一契约（`OaspressPlugin`，按数组顺序串行执行）。
生命周期钩子语义：`transformHead` 注入 `<head>` 标签（配置级 `head` 之后、页级
frontmatter `head` 之前，SPA 换页自动同步、script 不重复执行）；`transformHtml` 改写整页
HTML（build 下发生在死链检查之前，插件注入的内部链接同样被死链检查覆盖）；`buildEnd`
仅 build 死链检查通过后执行一次（dev 不触发，适合产出 RSS 等附加文件）。钩子抛错使构建
失败且错误信息定位到插件名与原因；dev 下修改插件函数体保存自动热重载。官方插件包
`oaspress-plugin-mermaid`（Mermaid 图表，客户端按需）、`oaspress-plugin-d2`（D2 文本制图，
构建期 SSR）、`oaspress-plugin-katex`（KaTeX 公式，构建期 SSR）与 `oaspress-plugin-chart`
（chart 数据图表，零客户端代码）即以此契约一行接入：

```ts
import { mermaid } from 'oaspress-plugin-mermaid'
import { d2 } from 'oaspress-plugin-d2'
import { katex } from 'oaspress-plugin-katex'
import { chart } from 'oaspress-plugin-chart'
export default { plugins: [mermaid(), d2(), katex(), chart()] }
```

**插件作者提示**：TS `module: NodeNext` 下依赖 CJS 包（如 `@vscode/markdown-it-katex`）时 default import 类型会退化为模块 namespace 导出，需 `import katexPlugin from ...` 后显式取 `.default` 或开 `esModuleInterop`。完整契约与从零 authoring 指南见文档站 [/guide/plugin-author](https://oaspress.dev/guide/plugin-author)。

## 编程接口

包根导出 `DocsConfig` 等类型以及 `loadConfig`、`buildSite`、`startDevServer`、`startServeServer` / `startPreviewServer` 等接口（详见 `dist/types/index.d.ts`）。另有子路径导出：

- `oaspress/client`：客户端启动函数 `bootDocsClient()`（自定义入口用）；
- `oaspress/styles.css`：包内基线样式。

## 许可

MIT 或 Apache-2.0（任选其一），见 `LICENSE-MIT` 与 `LICENSE-APACHE`。


## English

[中文](#oaspress) | English

A native, framework-agnostic content site framework (for documentation, blogs, and API references): feed it Markdown and an `oaspress.config.ts`, and the build outputs static HTML / CSS plus native Web Components (the page shell is composed of `@oas-ui/ui` components) with **zero client framework runtime**. It supports both static output via `oaspress build` and on-demand SSR via `oaspress serve`; the blog system is built in (`blog`), with OpenAPI docs generation on the roadmap.

### Installation

```bash
pnpm add -D oaspress
```

Requirements: Node.js `^22.18.0 || ^24.0.0 || >=26.0.0` (the 22 / 24 LTS lines and 26+ are supported) and pnpm `>=12`.

### Creating a new site (init scaffold)

The framework CLI ships a non-interactive scaffold (zero client files to start from; reads no stdin, CI-friendly):

```bash
oaspress init my-docs --title "My Docs"
cd my-docs
pnpm install
pnpm dev        # http://localhost:4180
```

- `dir` defaults to the current directory; `--title` defaults to the target directory name; only `--force` allows overwriting existing target files of the same name (without `--force` the whole batch is checked up front, and any conflict aborts with an error before anything is written to disk).
- The generated site contains no client files: the client runtime and baseline styles are built into the framework package; to customize the look, just add an `assets/site.css` pure-CSS override.

Peer dependencies (install them in the host project yourself):

- `@oas-ui/ui` (sidebar SSR rendering depends on `oas-sidenav`; use a release that includes this component, e.g. `>=2.7.3`)
- `@oas-ui/theme`, `@oas-ui/icons`, `@oas-ui/i18n` (`>=2.7.3`, keeping theme tokens, icon resolution, and built-in component strings in sync with the site language)
- `typescript` (optional, `>=5.6`)

> Version note: the `@oas-ui/ui` peer lower bound was tightened to `>=2.7.3` together with the `oas-ui@2.7.3` release; if you use a local unreleased build from this repository, make sure `@oas-ui/ui`'s `dist` has been built first.

### Client runtime and baseline styles (built in)

After installation **no client files are needed**: the framework auto-loads the in-package client runtime through an entry virtual module (on-demand component registration, SPA routing, in-site search, theme switching, etc.; body images are progressively enhanced into `oas-image` click-to-preview by default — SSR keeps native `<img>`, the component loads dynamically on demand and stays out of the first-screen static dependency graph) together with the baseline styles (`oaspress/styles.css`, loaded in the order theme tokens → optional skin layer → baseline styles → optional site overrides). Two optional exits:

- **Style overrides**: put them in `assets/site.css` (loaded after the baseline; pure CSS overrides, no framework files to copy);
- **Advanced custom entry**: put an `assets/client.ts` in place to take over the client JS boot logic (the baseline styles and `assets/site.css` are still auto-loaded by the framework; it can be combined with the in-package boot function):

  ```ts
  import { bootDocsClient } from 'oaspress/client'

  await bootDocsClient()
  // Register your own site extension logic here
  ```

### CLI

```bash
oaspress dev     [--config <path>] [--port <n>] [--host <addr>]                    # dev server (default port 4180)
oaspress build   [--config <path>]                                                 # build the static site into the output directory
oaspress serve   [--config <path>] [--port <n>] [--host <addr>] [--log-format <pretty|json>]   # production live deploy: build on start + sub-second rebuild on content change (default port 4182)
oaspress preview [--config <path>] [--port <n>] [--host <addr>]                    # preview the build output (default port 4181)
oaspress init    [dir] [--title <title>] [--force]                                 # scaffold a new site (defaults to the current directory; conflicts need --force)
```

- `--host <addr>`: listen address, defaults to `'127.0.0.1'` (local loopback only; explicit `'localhost'` is normalized the same way); `--host 0.0.0.0` or a bare `--host` opens LAN access, and `--host` takes precedence over the configured `host`.
- `--log-format <pretty|json>` (serve only): `json` emits single-line structured JSON (every stdout line parses, ready for Loki / ClickHouse); the `OASPRESS_LOG_FORMAT` env var works the same way.
- Once configured in `package.json` scripts, run them as `pnpm dev` / `pnpm build` / `pnpm serve` / `pnpm preview`.

### Configuration example

`oaspress.config.ts` (bundled and loaded via Vite `loadConfigFromFile`; supports standard TypeScript and local relative module imports; under dev, changing the config or its local dependency files automatically restarts the server and refreshes the page, and a broken config keeps the current server running with a warning only):

```ts
import type { DocsConfig } from 'oaspress'

export default {
  title: 'My Docs',
  description: 'A framework-agnostic docs site',
  siteUrl: 'https://oaspress.dev',
  lang: 'zh-CN',
  // Brand icon (a static asset under public/): upgrades the brand area to "icon + site title"
  // (effective in both shells; URLs automatically get the base prefix; can share one icon file with the favicon)
  logo: '/logo.svg',
  sidebar: [
    { text: 'Guide', items: [{ text: 'Introduction', link: '/' }] },
  ],
} satisfies DocsConfig
```

For the full list of config fields, page shells (`shellLayout`), page geometry (`spacing`), sidebar tree lines (`sidebarTreeLines`), top-bar switch appearance (`langSwitch` / `themeSwitch` / `switchTrigger`), and i18n, see the repository root [README](https://github.com/openappsys/oaspress#readme).

### Sub-path deployment (`base`)

When the site lives under a sub-path of a domain (e.g. a GitHub Pages project URL), configure `base` (e.g. `base: '/oaspress/'`; the value is normalized automatically): the output still sits flat in the `outDir` root, and you mount the output directory as a whole under the server's sub-path; all site-internal output URLs (navigation / sidebar / SEO / sitemap / llms / search index, etc.) are automatically prefixed, and dev / preview strip the prefixed requests back to core routes. Division of labor with `siteUrl`: `siteUrl` only carries protocol + domain root, while path prefixes are expressed via `base`. When unset, deployment stays at the root path and behavior is unchanged. See the root README's "Sub-path deployment (base)".

### Build-time dead-link checking

After the output is written, `build` by default scans internal `<a href>` in the rendered output (page routes / static files / in-page anchors; external links and any protocol links are skipped; text inside `<script>` / `<style>` / comments produces no false positives) and, on finding a dead link, fails the build outright while listing the source page, link, and reason one by one. `ignoreDeadLinks` is configurable: `true` skips checking entirely; a string array is an exemption list (exact match against the full href or the path portion; a trailing `*` means prefix matching).

### Multi-version docs (`versions`)

Configure `versions` to let historical versions coexist with the current one: local versions take `label` + `prefix` + `dir` (the version content directory, relative to the config file directory), external versions take `label` + `href` (choose one of the two). The top-bar version badge upgrades into a version-switcher dropdown (the current item is checked; when a page is missing, the fallback chain resolves to a route that actually exists in that version; empty version directories generate no menu items); version routes look like `/v0.9/...` and `/en/v0.9/...` (the version prefix comes after the language prefix), and version pages keep sidebar / prev-next / breadcrumbs closed within the version space, sitemap / canonical cover version pages, and llms and the `.md` mirrors focus on the current main version. A local version's `prefix` must not collide with a top-level path segment of the main content (including first segments under each language directory): build or dev startup reports the name conflict explicitly, and dev hot reload keeps the currently running server and emits a warning when it hits a conflict. When unset, the previous plain `version` text badge behavior is kept unchanged. See the root README's "Multi-version docs (versions)".

### Plugins (`plugins`, the one extension contract)

`plugins` is oaspress's **only** extension mechanism: content-capability hooks (`markdownIt` / `clientScripts` / `head` / `pageHead(env)` / `publicAssets`) and lifecycle hooks (`transformHead` / `transformHtml` / `buildEnd`) share one array and one contract (`OaspressPlugin`, executed serially in array order). Lifecycle semantics: `transformHead` injects `<head>` tags (after config-level `head` and before page-level frontmatter `head`, synced automatically across SPA navigations with scripts not re-executed); `transformHtml` rewrites whole-page HTML (under build it runs before dead-link checking, and internal links injected by plugins are covered by dead-link checking too); `buildEnd` runs exactly once after the build's dead-link check passes (not triggered in dev; suitable for producing RSS and other extra files). A hook throwing makes the build fail with the error message pinpointing the plugin name and cause; under dev, editing a plugin function body hot-reloads on save. The official packages `oaspress-plugin-mermaid` (Mermaid diagrams, client-side on-demand), `oaspress-plugin-d2` (D2 text diagrams, build-time SSR), `oaspress-plugin-katex` (KaTeX math, build-time SSR) and `oaspress-plugin-chart` (chart data visuals, zero client code) all wire up in one line under this contract:

```ts
import { mermaid } from 'oaspress-plugin-mermaid'
import { d2 } from 'oaspress-plugin-d2'
import { katex } from 'oaspress-plugin-katex'
import { chart } from 'oaspress-plugin-chart'
export default { plugins: [mermaid(), d2(), katex(), chart()] }
```

**Note for plugin authors**: under TS `module: NodeNext`, the default-import type of a CJS dependency (such as `@vscode/markdown-it-katex`) degrades to a module namespace and breaks the `md.use()` typecheck — use `moduleResolution: 'bundler'` in the plugin package's tsconfig (matching the real consumption mode of the framework's `loadConfigFromFile`) plus a runtime `.default` unwrap (see plugin-katex). The full contract and the from-scratch authoring guide live at [/guide/plugin-author](https://oaspress.dev/guide/plugin-author).

### Programmatic API

The package root exports types such as `DocsConfig` as well as APIs like `loadConfig`, `buildSite`, `startDevServer`, and `startServeServer` / `startPreviewServer` (see `dist/types/index.d.ts` for details). There are also subpath exports:

- `oaspress/client`: the client boot function `bootDocsClient()` (for custom entries);
- `oaspress/styles.css`: the in-package baseline styles.

### License

MIT or Apache-2.0 (your choice), see `LICENSE-MIT` and `LICENSE-APACHE`.
