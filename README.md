# oaspress

[![CI](https://github.com/openappsys/oaspress/actions/workflows/ci.yml/badge.svg)](https://github.com/openappsys/oaspress/actions/workflows/ci.yml)

原生、框架无关的文档站框架。输入 markdown 与一份 `oaspress.config.ts`，
输出静态 HTML / CSS + 原生 Web Components（壳层由 [oas-ui](https://oas-ui.dev/) 组件构成），
**客户端零框架运行时**——页面里没有任何组件库以外的 JS 框架。

## M0 能力范围

- **CLI**：`oaspress dev | build | preview`（默认端口 4180 / 4181，`--config` / `--port` / `--host` 可调）；
- **配置**：`title` / `description` / `lang` / `nav` / `sidebar`（侧栏分组、当前页高亮、
  上一页 / 下一页按 sidebar 顺序推导）/ `shellLayout`（页面骨架：通栏顶栏 / 通高侧栏，
  见下方「页面骨架」）/ `footer`（页脚文案与链接）/ `locales`
  （多语言路由，见下方「多语言」）/ `version`（顶栏版本徽标）/ `ogImage`（社交分享图）/
  `markdown`（markdown 管线扩展：基础开关与自定义 markdown-it 插件钩子，见「配置字段」）；
- **markdown 管线**：标题自动加 id 锚点并收集 h2/h3 目录；h2/h3 悬停浮现
  「链接到本节」锚点链接（点击直达本节，键盘聚焦可见）；段落 / 列表 / 表格 / 行内代码 /
  引用；`::: tip / info / success / warning / danger / details 标题` 容器（渲染为
  oas-alert / oas-collapsible，标准 markdown-it 容器插件实现——**支持任意嵌套**，
  代码围栏内的 `:::` 原样保留）；`::: code-group` 代码组（多语言命令 / 代码切换，
  见下方「代码组」）；脚注（`[^1]` 引用 + 文末列表）；GitHub 式提示块
  （`> [!NOTE]` 等五种标记渲染为 oas-alert）；任务列表（`- [x]` / `- [ ]` 渲染
  禁用 checkbox）；代码围栏构建期 Shiki 高亮（浅色 / 暗色双主题静态 HTML，
  前端不加载 markdown-it / shiki）；
- **正文图片点击预览**：Markdown 图片与自定义 HTML 页的正文图片（`main.docs-content`
  内）默认渐进增强为 `oas-image` 点击放大预览——SSR 保留原生 `<img>`（无 JS 直接可见、
  首帧不空白、爬虫友好），客户端按需加载 `oas-image` 后原位替换（不进首屏静态依赖图，
  无图页面零额外 JS 下载），点击打开全屏预览浮层（缩放 / 旋转 / 翻转 / 下载，
  Esc / 遮罩关闭）；**包在链接里的图片**（`<a><img></a>`）与**示例块内的图片**
  （`<oaspress-demo>` 内）不接管、保持原有行为，首页 hero 横幅图同样不接管；
  无需任何配置；
- **代码块增强**（构建期注入类名 / 结构，交互由站点客户端事件委托承担，SPA 换页后同样生效）：
  - 顶部条：语言标签 + 复制按钮（`navigator.clipboard`，成功 / 失败文案反馈）；
  - 行高亮：meta `{1,3-5}` 或行尾注释 `// [!code highlight]`（独立成行的注释标记作用于下一行）；
  - 行聚焦：meta `focus={2,4-5}` 或注释 `// [!code focus]`（聚焦行加底色标注）；
  - diff 标记：meta `diff`（行首 `+` / `-` 渲染增 / 删底色，内容原样保留）、
    meta `add={1,3}` / `remove={2}`，或注释 `// [!code ++]` / `// [!code --]`（标记被移除）；
  - 行号：meta `line-numbers`（CSS counter 实现，构建期零 JS；**横向滚动时行号列固定可见**）；
  - 语法可组合：`​```ts diff line-numbers {1,3}`；
- **导航辅助**：面包屑（`oas-breadcrumb`，由 sidebar / nav 推导「首页 / 分组 / 页面」，
  随 SPA 内容区换页更新）；页脚（`config.footer`，静态壳层）；回到顶部（`oas-back-top`）；
  跳转到正文 skip link（body 首元素，键盘聚焦浮现）；顶栏导航支持**分组下拉**
  （`oas-dropdown`，见下方「顶栏导航与分组下拉」）；壳层 landmark 均带可读名称
  （无障碍门禁见「无障碍门禁」，RTL 见「RTL」）；
- **多版本文档**（`versions` 配置，见下方「多版本文档（versions）」）：历史版本以
  本地内容目录或外链共存，顶栏版本徽标升级为**版本切换下拉**（当前项打勾，
  对应页优先、缺页回退版本首页）；版本页侧栏 / 上下页 / 面包屑在版本空间内闭环；
  sitemap / canonical 覆盖版本页；llms 与 `.md` 镜像聚焦当前主版本；
- **站内搜索**：build 用 Pagefind 对产物建索引（`dist/pagefind/`，默认开启，`search: false`
  关闭）；dev 后台建轻量索引到临时目录并由 dev 中间件服务（内容变更后防抖重建，
  **dev 下搜索真实可用**）；顶栏搜索入口 + `oas-command` 搜索弹层（Ctrl/Cmd+K 唤起、
  ↑/↓ 选择、Enter 打开、Esc 关闭），索引运行时动态加载、不进客户端包；结果摘要带
  **关键词 `<mark>` 高亮**（白名单净化，无 HTML 注入面）；多语言站点按每页 `html lang`
  分语言检索（详见下方「站内搜索」）；
- **SEO 与发现性**：每页 head 补全 canonical / Open Graph / Twitter card /
  `generator` / JSON-LD（WebPage + WebSite，有面包屑时追加 BreadcrumbList）；配置
  `ogImage` 时输出 `og:image` / `twitter:image`（twitter card 升级 `summary_large_image`）；
  多语言时补 hreflang alternate（含 `x-default` 指向默认语言）；404 页输出
  `robots noindex` 且不进 sitemap；SPA 换页同步 head SEO 元信息；
  build 产出 `sitemap.xml`（需 `siteUrl`，含全部语言页面）、`robots.txt` 与 llms 产出
  （`llms.txt` / `llms-full.txt` / 每页 markdown 镜像，详见下方「SEO 与发现性」）；
- **404 页**：build 产出 `dist/404.html`（同壳层）；preview 对未知页面路由返回
  404 状态并回退该页；dev 同样返回同构 404 页；
- **自定义页面**：content 目录下的 `.html` 文件直接作为页面——可选 frontmatter
  （与 markdown 页同一套字段，见下方「Frontmatter 页面元信息」），正文原样放进
  `.docs-content`（可写原生元素与 `<script>`，SPA 换页后脚本重新执行），与
  markdown 页一视同仁：参与侧栏 active、上下页推导、面包屑与 SPA 路由（sidebar
  按 link 配置）；支持引用**页面级模块脚本**（见下文专节）；
- **Frontmatter 页面元信息**：头部 `---` 块按标准 YAML 解析。页面级字段：
  `title` / `description` / `titleTemplate`（标题模板，页级优先于配置级）/ `head`
  （本页额外 head 标签）/ `prev` / `next`（上下页覆写：`false` 隐藏、字符串改链接、
  对象逐字段覆盖）/ `outline`（目录：`false` 隐藏、数字或 `[min, max]` 收录层级）/
  `sidebar: false` / `footer: false`（本页隐藏侧栏或页脚，SPA 换页自动恢复）/
  `layout: 'home'`（首页布局：隐藏面包屑 / 上下页 / 目录，渲染 `hero` 与
  `features`）。未知键忽略、类型不符按规则回退，不会导致构建失败。
  站点级配套：`titleTemplate` / `head` / `socialLinks`（顶栏社交链接）/
  `editLink`（「编辑此页」）/ `lastUpdated`（最后更新时间），见「配置字段」表与
  指南「Frontmatter 页面元信息」章节；
- **`<oaspress-demo>`**：示例容器。构建期把示例块源码捕获并注入 `data-source`（base64,
  不依赖运行时序列化），示例块内的**内联脚本**同时抽取为脚本源码（`data-script-source`
  + 语言标记）；运行期提供标题栏 + 查看源码（`oas-code`，自带复制；同时含 HTML 与脚本
  时提供 HTML / TS(JS) 标签切换，支持点击与左右方向键），源码工具条提供「下载 HTML」
  按钮，一键下载含预览 HTML 与内联脚本的独立单文件，保存后双击即可离线运行（采用本地
  下载而非外部在线沙箱：零外网依赖、代码不外发）；脚本保留在预览区照常执行；
- **壳层**：`oas-app-bar` 顶栏、`oas-sidenav` 侧栏导航树（oas-ui 的 Light-DOM
  增强型 Web Component，构建期 SSR 直出 + 浏览器端按需注册原位接管，见「左侧边栏」）、
  `oas-drawer` 移动抽屉、
  `oas-anchor` 页内目录、
  `oas-breadcrumb` 面包屑、`oas-back-top` 回到顶部、
  主题三态切换控件（`oas-select`：跟随系统 / 浅色 / 深色，见下方「主题」）、
  版本徽标（`version` 配置，导航后搜索前，≤768px 自动隐藏；配置 `versions` 时
  升级为版本切换下拉，见「多版本文档（versions）」）、
  `oas-select` 语言切换（多语言时出现在顶栏 trailing 区，单语言自动隐藏）、
  搜索入口（顶栏 trailing 区，打开 `oas-command` 搜索弹层，见「站内搜索」）；
- **dev**：Vite dev server 中间件实时渲染 markdown 路由；**内容热更新**——md / 自定义
  HTML 变更通过 Vite HMR 自定义事件通知浏览器，当前页**原地换内容**（保留滚动位置与
  焦点，不整页刷新；路由已不存在或加载失败回退整页刷新）；`/robots.txt`、`/sitemap.xml`
  （需 `siteUrl`）、`/llms.txt`、`/llms-full.txt` 与每页 `*.md` 镜像按请求动态生成
  （与 build 静态产出一致）；dev 搜索见「站内搜索」；
- **build / preview**：产出 `dist`（每页 `index.html` + 带 hash 的 `assets/`，
  完整 SEO head 与发现文件，见「SEO 与发现性」），preview 用内置 Node 静态服务器。

## 快速开始

要求 Node.js `^22.18.0 || ^24.0.0 || >=26.0.0`（支持 22 / 24 LTS 线与 26+）、pnpm >= 12。

### 脚手架创建新站（推荐）

框架 CLI 自带 `init` 非交互脚手架（零客户端文件起步，客户端运行时与基线样式由
框架包内置；不读 stdin，可在 CI 中直接使用）：

```bash
# 本地构建出 CLI 后（仓库内 pnpm build 产出 packages/oaspress/dist）
node packages/oaspress/dist/cli.js init my-docs --title 我的文档站

cd my-docs
pnpm install
pnpm dev        # http://localhost:4180
```

- `dir` 缺省为当前目录；`--title` 缺省取目录名；`--force` 才允许覆盖已存在的同名
  目标文件（不带 `--force` 时先整批检查，发现冲突直接报错退出、零落盘）。
- 生成的站点含 `package.json` / `tsconfig.json` / `oaspress.config.ts` / 欢迎页与
  快速开始页 / `.gitignore` / README；依赖版本从框架包 `package.json` 的
  version 与 `peerDependencies` 派生（单一事实源）。
- 默认没有任何客户端文件：需要自定义外观时放 `assets/site.css` 纯 CSS 覆写即可。

框架包 peer 依赖：`@oas-ui/ui`、`@oas-ui/theme`、`@oas-ui/icons`、`@oas-ui/i18n`
（均 >= 2.7.0：侧栏 SSR 渲染、图标解析与组件内置文案语言同步用）与可选的
`typescript`。

> 依赖说明：框架 npm 包名为 **`oaspress`**（CLI 命令名仍是 `oaspress`，配置文件仍是
> `oaspress.config.ts`）。当前示例站通过 pnpm `link:` 链接相邻目录 `oas-ui` 的 `@oas-ui/ui`
>（`2.7.2`），以 dogfood 尚未发版的 `<oas-sidenav>` 组件与未发布修复。
> **待 `oas-ui` `v2.7.3` 发布后**：把两处 `link:` 改回正式版本 `2.7.3`、把框架包 `peerDependencies`
> 的 `@oas-ui/ui` 下界收紧至 `>=2.7.3`、更新 lockfile，并简化 CI 去掉同级 checkout `oas-ui` 步骤。
> `@oas-ui/icons` 与 `@oas-ui/theme` 仍走 npm 正式版本。

```bash
pnpm install
pnpm build      # 构建框架包 + 示例站（产出 docs/dist）
pnpm preview    # http://localhost:4181 预览构建产物
pnpm dev        # http://localhost:4180 开发模式（md 改动原地热更新，dev 搜索可用）
pnpm typecheck
pnpm test       # 构建 + 类型检查 + Vitest 纯函数单测（test:unit）+ 聚合 e2e 套件（test:e2e，单套件失败不中断）
pnpm test:a11y  # axe 全页无障碍门禁（light / dark 等）
```

### 测试分层

三层测试：

- **`pnpm test:unit`**：Vitest 纯函数单测（`tests/unit/`，Node 环境、毫秒级），
  覆盖配置归一 / frontmatter 与 markdown 管线 / SEO 产出 / slug 与多语言词表 /
  多版本路由 / 插件钩子 / 死链扫描 / 脚手架 / 聚合 runner 语义 / 跨平台卫生门禁
  （源码无机器相关硬编码路径、强杀调用带平台守卫）；
- **`pnpm test:e2e`**：Playwright Test（主流 e2e runner，配置在仓库根
  `playwright.config.ts`）：`webServer` 自动「构建示例站 + 起 preview」，25 个
  `tests/e2e/*.spec.ts` 套件按**套件级并行**（workers=2）执行，CI 下失败自动
  重试 1 次并 `forbidOnly` 守卫；任一用例失败即以非零码退出；报告为 list +
  HTML（`tests/tmp-preview-shots/playwright-report/`）；单跑某个套件用
  `pnpm test:e2e -- tests/e2e/<name>` 或 `npx playwright test tests/e2e/<name>.spec.ts`；
- **`pnpm test:firefox`**：Firefox 跨浏览器抽样冒烟（`tests/e2e/firefox-smoke.spec.ts`，
  `@playwright/test` 的 firefox 引擎，约 19 条跨引擎稳定的行为断言：壳层增强 /
  SPA 换页与后退 / 富内容页组件 / 搜索高亮 / 主题切换 / 移动抽屉 / 截图留档 /
  console 零告警）。需本机先 `playwright install firefox`；**不并入默认 `test`**
  （默认套件保持 Chromium 单浏览器，零 Firefox 依赖），由本命令与独立 CI job 跑。

主要 `test:*` 子命令（与 `tests/e2e/` 下 spec 一一对应，可单独跑）：
`test:hot`（dev 热更新）、`test:config-reload`（配置热重载）、`test:markdown`
（markdown 扩展语法）、`test:page-meta`
（页面元信息）、`test:dead-links`（死链）、`test:review`（审核回归）、
`test:i18n`（多语言）、`test:plugins`（生命周期插件）、`test:versions`
（多版本文档）、`test:pack`（npm pack 安装冒烟）、`test:node-compat`
（Node 版本兼容）、`test:perf`（性能预算）、`test:image`（图片预览）、
`test:host`（host 绑定）、`test:lang`（语言高亮）、`test:firefox`（Firefox
抽样冒烟）、`test:a11y`（无障碍门禁；webServer 已含构建前置，与其他套件同一 runner）。

### 持续集成矩阵

CI（`.github/workflows/ci.yml`）共 4 个 job：

| Job | 运行环境 | 内容 |
| --- | --- | --- |
| `verify` | Ubuntu · Node 26.x | 全量（build + typecheck + unit + Playwright 全量 e2e，含 axe 无障碍门禁） |
| `windows-verify` | Windows Server · Node 24.x | 同 verify 全量（Windows 平台全链路验证） |
| `firefox-smoke` | Ubuntu · Node 24.x | Firefox 跨浏览器抽样冒烟（`pnpm test:firefox`） |
| `node-compat` | Ubuntu · Node 22.18 / 24.21 | Node LTS 线兼容冒烟（无浏览器依赖） |


仓库结构：

```
packages/oaspress/   框架包（npm 包名 oaspress，bin 命令: oaspress）
  src/cli.ts         CLI 入口（dev / build / preview）
  src/config.ts      加载 oaspress.config.ts（Vite loadConfigFromFile 打包执行）
  src/markdown.ts    markdown-it + 容器插件 + 标题锚点 + Shiki 构建期高亮
  src/toc.ts         标题 slug 与去重
  src/demo-source.ts 构建期 <oaspress-demo> 源码捕获
  src/layout.ts      HTML 模板（壳层组件 + JSON 属性传参）
  src/ssg.ts         扫描内容 → 渲染 → Vite 产出客户端资源 → 写 dist
  src/dev.ts         Vite dev server + markdown 路由中间件
  src/preview.ts     内置静态 preview 服务器
  src/client/        包内客户端运行时（入口 / 路由 / 搜索 / 示例容器 / 懒加载），
                     经 exports 子路径 `oaspress/client` 分发
  src/client-plugin.ts dev 与 build 共用的客户端入口虚拟模块插件
  src/styles/base.css 包内基线样式，构建后经 exports 子路径 `./styles.css` 分发
docs/                自托管示例站与框架指南站：oaspress.config.ts + guide/ 指南（中英）+ 示例页
```

配置示例（`docs/oaspress.config.ts`）：

```ts
import type { DocsConfig } from 'oaspress'

export default {
  title: 'OASPress',
  description: '站点描述',
  // 部署时替换为真实域名；影响 canonical / og:url / sitemap / llms 绝对链接
  siteUrl: 'https://docs.example.com',
  nav: [{ text: '首页', link: '/' }],
  sidebar: [
    { text: '指南', items: [{ text: '介绍', link: '/' }] },
    { text: '示例', items: [{ text: '组件演示', link: '/components/demo' }] },
  ],
  footer: {
    text: '页脚文案',
    links: [{ text: '组件演示', link: '/components/demo' }],
  },
  // 侧栏分组竖向连接线（默认 false = 纯缩进；true 开启，两种骨架通用）
  sidebarTreeLines: true,
  // 页面边距与栏间距自定义（不写 = 保持各骨架原有默认几何；详见「页面边距与栏间距自定义（spacing）」）
  // spacing: { pageMargin: '32px', maxWidth: '1440px', sidebarMainGap: '40px', mainTocGap: '20px' },
  // 顶栏版本徽标（外链自动 target=_blank rel=noopener）
  version: { text: 'v0.1.0', href: 'https://example.com/releases' },
  // 社交分享图（public/ 下；有 siteUrl 时转绝对 URL，twitter card 升级大图）
  ogImage: '/og-image.png',
} satisfies DocsConfig
```

## 配置字段

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `title` | `string`（必填） | 站点标题（顶栏与页面 title 后缀）。 |
| `description` | `string` | 全局默认描述（页面无 frontmatter description 时回退；同时进 OG / Twitter / JSON-LD）。 |
| `lang` | `string` | 默认语言页面 html lang（root locale 缺省回退值），默认 `zh-CN`。 |
| `dir` | `'ltr' \| 'rtl'` | 站点默认文字方向（页面 html dir）。缺省按 `lang` 推导（ar / he / fa / ur 等 RTL 语言 → `rtl`，其余 `ltr`）；locale 可用自身 `dir` 覆盖。详见「RTL」。 |
| `nav` | `NavItem[]` | 顶部导航。单项给 `link`（渲染为链接，外链 http(s) 自动新窗口）；或给 `items`（非空数组）渲染为**分组下拉**（见「顶栏导航与分组下拉」），`link` 与 `items` 二选一。 |
| `sidebar` | `SidebarGroup[]`（必填） | 左侧边栏分组（决定页面顺序、上下页与 llms 分组）。分组与子项均可选 `icon`（内置图标名），见「左侧边栏」。 |
| `shellLayout` | `'topbar' \| 'sidebar-first'` | 页面骨架结构，默认 `'topbar'`（通栏顶栏：上层顶栏，下层左导航 / 中正文 / 右目录）；`'sidebar-first'` 为通高侧栏（左栏通高：上品牌链接、下导航树；右栏：上吸顶顶栏、下正文与右目录）。站点级配置、不按语言分别覆写；非法值构建期静默回退 `'topbar'`；移动端两种骨架都隐藏桌面侧栏、统一走顶栏汉堡钮 + 抽屉导航。详见「页面骨架（shellLayout）」。 |
| `sidebarTreeLines` | `boolean` | 侧栏分组竖向连接线，默认 `false`（分组子项纯缩进、无竖线）；设 `true` 时桌面与移动抽屉里的 `<oas-sidenav>` 均输出 `tree-lines` 属性开启竖向连接线（纯样式驱动、无 JS 时同样生效）。两种 `shellLayout` 骨架均适用；站点级配置、不按语言分别覆写。示例站默认关闭。 |
| `spacing` | `DocsSpacing` | 页面边距与栏间距自定义：`pageMargin`（整体左右页边距）/ `maxWidth`（整体版心最大宽度）/ `sidebarMainGap`（正文左侧边距）/ `mainTocGap`（正文右侧边距）/ `sidebarWidth`（侧栏列宽）/ `tocWidth`（右目录列宽）。值写「数字 + 单位」（如 `'24px'` / `'2rem'` / `'5%'`），非法值构建期忽略并告警；未配置时保持各骨架原有默认几何。站点级配置、不按语言分别覆写；两种骨架均适用。详见「页面边距与栏间距自定义（spacing）」。 |
| `langSwitch` | `'dropdown' \| 'icon'` | 顶栏语言切换控件外观，默认 `'dropdown'`（无边框文字下拉 `oas-select`）；`'icon'` 为语言图标按钮 + 下拉菜单（`oas-dropdown`）。站点级配置、不按语言分别覆写；非法值构建期静默回退 `'dropdown'`；与 `themeSwitch` 独立配置。多语言站点才渲染该控件。详见「顶栏切换控件外观（langSwitch / themeSwitch）」。 |
| `themeSwitch` | `'dropdown' \| 'icon'` | 顶栏主题模式控件外观，默认 `'dropdown'`（无边框文字下拉 `oas-select`）；`'icon'` 为太阳 / 月亮图标按钮 + 下拉菜单（`oas-dropdown`），点开仍是「跟随系统 / 浅色 / 深色」三态菜单。站点级配置、不按语言分别覆写；非法值构建期静默回退 `'dropdown'`；与 `langSwitch` 独立配置。示例站设为 `'icon'`。详见「顶栏切换控件外观（langSwitch / themeSwitch）」。 |
| `switchTrigger` | `'click' \| 'hover'` | 顶栏图标下拉菜单的展开触发方式，默认 `'click'`（仅点击开合）。`'hover'` 为悬停 + 点击混合：鼠标移入触发图标按内置 `hover-delay`（默认 150ms）自动展开，移出触发区与面板后按 `hover-hide-delay`（默认 100ms）关闭，点击同样可开合（悬停展开后首次点击被组件吸收回声、不反手关闭）；触屏（`pointer: coarse`）下自动改为点按切换，键盘聚焦 + Enter / Escape 可达。仅作用于 `'icon'` 外观的 `langSwitch` / `themeSwitch` 下拉菜单，文字 `'dropdown'` 外观的 `oas-select` 下拉不受影响（始终点击展开）。站点级配置、不按语言分别覆写；非法值构建期静默回退 `'click'`；dev 下修改自动热重载并刷新页面，build / preview 产物需重新 build 后查看。详见「顶栏切换控件外观（langSwitch / themeSwitch）」。 |
| `footer` | `string \| FooterConfig` | 可选页脚（渲染为每页底部静态页脚）：**不配置则不渲染**；字符串等价于 `{ text }`，`{ text?, links? }` 可同时配置文案与链接；单页可用 frontmatter `footer: false` 隐藏。 |
| `locales` | `Record<string, LocaleOption>` | 多语言：key 是 URL 前缀段，`root` = 默认语言（无前缀），其余 key 对应 `/{key}/...`；每 locale 可覆盖 `label` / `lang` / `dir` / `title` / `description` / `nav` / `sidebar` / `footer` / `ui`（界面文案覆写），缺省回退顶层配置。显式声明 `root` 才启用多语言；不声明（含旧格式 `{ 'zh-CN': { label } }`）为单语言站点，行为不变。详见「多语言」。 |
| `contentDir` | `string` | 内容目录（相对配置文件目录），默认 `.`。 |
| `outDir` | `string` | 输出目录（相对配置文件目录），默认 `dist`。 |
| `host` | `string` | dev / preview 服务器监听地址，默认 `'localhost'`（Vite 默认，仅本机访问）；局域网 / 手机 / 其他机器访问设为 `'0.0.0.0'`（或 `'::'`）；也可指定具体 IP。CLI `--host` 优先级高于配置；dev 下修改配置 `host` 会自动关闭旧 server 并按新地址重建监听（preview 需重启生效）。详见「局域网访问（`host` / `--host`）」。 |
| `siteUrl` | `string` | 站点规范根 URL（如 `https://docs.example.com`），末尾斜杠自动归一化。存在时产出 canonical / `og:url` / `sitemap.xml` / robots.txt Sitemap 行与 llms 绝对链接；缺省时跳过依赖绝对 URL 的输出。与 `base` 的分工：`siteUrl` 只写协议 + 域名根，部署路径前缀由 `base` 表达（两者不重复写路径）。 |
| `base` | `string` | 子路径部署前缀（站点级），如 `'/oaspress/'`；缺省 `undefined` 表示根路径部署（行为一字不变）。写法自动归一（`'oaspress'` / `'/oaspress'` / `'/oaspress/'` 等价）；只接受站内路径前缀，完整 URL（域名写 `siteUrl`）、`.` / `..` 相对段、反斜杠、控制字符、`?` / `#` 一律配置期报错。启用后产物仍平铺在 `outDir` 根（把产物目录整体挂到服务器子路径即可，如 GitHub Pages 项目地址），全部站内输出 URL（导航 / 侧栏 / pager / SEO / sitemap / robots / llms / 搜索索引等）统一加前缀，dev / preview 把带前缀请求剥回核心路由处理、根 `/` 302 到 `<base>/`。详见「子路径部署（base）」。 |
| `llms` | `boolean \| { title?, description? }` | llms 产出开关，默认开启；`false` 关闭全部 llms 输出；对象可覆盖 `llms.txt` / `llms-full.txt` 头部的标题与描述。 |
| `author` | `string` | 作者（可选，写入页面 JSON-LD 的 `author` 字段）。 |
| `search` | `boolean` | 站内搜索（Pagefind 静态索引）开关，默认开启；`false` 时 build 跳过索引且不渲染顶栏搜索入口。详见「站内搜索」。 |
| `favicon` | `string` | 站点图标：写入每页 head 的 `<link rel="icon" href="...">`（值原样转义），如 `'/favicon.svg'`。图标文件放 `public/` 下，见「静态资源目录 public/」。 |
| `logo` | `string` | 品牌图标（站点级，第 36 个字段）：品牌区升级为「图标 + 站点标题」——`sidebar-first` 骨架渲染在左栏品牌链接（28×28 图标 + 文字），`topbar` 骨架经顶栏 `slot="title"` 富标题插槽渲染（组件检测到插槽内容后自动隐藏 heading 文字，页面只显示一份标题）。地址经 `withBase` 自动拼 `base` 子路径前缀；`img` 输出 `alt=""`（装饰性图标，可读名称由旁侧品牌文字提供）；SPA 换页随壳层品牌区同步、不丢失；与 `favicon` 独立配置、可共用同一图标文件。图标文件放 `public/` 下，见「静态资源目录 public/」。未配置时各骨架保持原纯文字品牌区不变。 |
| `version` | `string \| { text, href? }` | 版本标识：顶栏导航链接之后、搜索入口之前渲染版本徽标（纯文本 pill；带 `href` 时为链接，外链 http(s) 自动 `target="_blank" rel="noopener noreferrer"`，站内路由走 SPA）。≤768px 自动隐藏防顶栏拥挤。 |
| `ogImage` | `string` | 社交分享图：写入每页 head 的 `og:image` 与 `twitter:image`；站内相对路径（如 `'/og-image.png'`）在有 `siteUrl` 时转绝对 URL，外链原样输出。有值时 `twitter:card` 升级为 `summary_large_image`，缺省 `summary`。图片文件放 `public/` 下。 |
| `allowBarrelImport` | `boolean` | 允许客户端入口与页面级模块脚本全量导入 `'@oas-ui/ui'`（跳过构建门禁），默认 `false`。仅适合需要整库注册全量组件的站点（如组件库自己的文档站）；代价是客户端包包含全部组件、体积显著增大。详见「页面级模块脚本」。 |
| `titleTemplate` | `string \| false` | 全局页面标题模板：`false` / `''` 只显示页面标题；含 `%s` 的字符串把 `%s` 替换为页面标题（如 `'%s · 我的站'`）；不含 `%s` 的非空字符串为完整自定义标题；缺省 = `页面标题 · 站点标题`。页级 frontmatter `titleTemplate` 优先于本值（含 `false`）。 |
| `head` | `HeadTag[]` | 全局额外 head 标签（每页注入，页级 frontmatter `head` 追加在后）：元组 `[tag, attrs?, content?]`，tag 限 `meta` / `link` / `style` / `script`（其它标签忽略），属性名与内容构建期清洗转义。`script` 仅在页面首次直接加载时执行一次——SPA 换页不重复注入、不重复执行（适合全局统计脚本）；非 script 标签随换页同步。 |
| `socialLinks` | `SocialLink[]` | 顶栏社交链接（导航之后、版本徽标与搜索入口之前；一律新窗口打开）：`{ icon?, text, link, label? }`。`icon` 命中内置键 `github` / `gitlab` / `x` / `discord` 渲染原创几何 SVG 图标，缺省或未命中渲染文字链接；`label` 为无障碍可读名称（缺省取 `text`）。≤768px 窄屏顶栏默认隐藏社交链接避免拥挤（可在站点样式覆写恢复显示）。 |
| `editLink` | `EditLinkConfig` | 「编辑此页」链接：`{ pattern, text? }`。`pattern` 为完整 http(s) URL 或站内相对地址，`:path` 与 `{path}` 占位符替换为**相对配置文件目录**的源文件 POSIX 路径（URL 编码，如 `guide/usage.md`）；`text` 缺省用内置词表「编辑此页」。markdown 与自定义 HTML 页均渲染在分页区下方，404 页不渲染。 |
| `lastUpdated` | `boolean` | 显示「最后更新」时间（源文件的 git 最后一次提交时间），默认 `false`；与 `editLink` 同排两端对齐展示。需要 git 环境（非 git 仓 / 取不到时间静默不显示，绝不影响构建）。 |
| `ignoreDeadLinks` | `boolean \| string[]` | 构建期内部死链检查，默认开启（见下方「构建期死链检查」）：`true` 完全跳过检查；字符串数组为豁免名单——每个模式与链接完整 `href` 或其去掉 hash / query 的路径部分精确相等，以 `*` 结尾则做前缀匹配（如 `'/archive/*'` 豁免 `/archive/` 下全部链接），空字符串模式被过滤。发现死链时 `build` 失败并逐条列出源页面、链接与原因（exit 1）。 |
| `markdown` | `{ options?, config? }` | markdown 管线扩展（站点级）。`options.html` / `options.linkify` 覆盖底层 markdown-it 基础开关（缺省均为 `true`）；`config(md)` 钩子拿到管线内部的 markdown-it 实例，可注册自定义插件、覆写渲染规则或追加 core 规则——在框架全部内置规则（表格、标题锚点、容器、代码组、脚注、提示块、任务列表、代码高亮）**之后**执行，方便覆写。dev 下修改 `config` 函数体保存会自动触发重建重载（函数型配置不走 JSON 相等的去重判断）。 |
| `plugins` | `DocsPlugin[]` | 站点生命周期插件数组（按数组顺序串行执行）：`transformHead(ctx)` 返回追加到 `<head>` 的标签（渲染在配置级 `head` 之后、页级 frontmatter `head` 之前；经白名单清洗转义；非 script 标签 SPA 换页自动同步、script 不重复执行）；`transformHtml(html, ctx)` 接收完整 HTML 返回新 HTML（返回非字符串视为不变更；build 下发生在写文件与死链检查之前，插件注入的内部 `<a>` 链接同样被死链检查覆盖）；`buildEnd(ctx)` 仅 `oaspress build` 全部产物落盘且死链检查通过后执行一次（dev 不触发），适合产出 RSS / 附加静态文件。某个钩子抛错 → 构建失败（exit 1），错误信息含插件名（`name` 缺省用 `plugin-<序号>` 占位）与原始原因。dev 下修改插件函数体保存自动热重载。与 `markdown.config` 的分工：markdown-it 插件走 `markdown.config`，HTML / head / 构建收尾扩展走 `plugins`。详见「插件与生命周期钩子（plugins）」。 |
| `versions` | `VersionsConfig` | 多版本文档（站点级，第 34 个字段）：历史版本以本地内容目录（`dir` + `prefix`）或外链（`href`，二选一）共存，顶栏版本徽标升级为版本切换下拉（当前项打勾）。路由规则：版本前缀在语言前缀之后（`/v0.1/...`、`/en/v0.1/...`）；版本页侧栏 / 上下页 / 面包屑在版本空间内闭环；sitemap / canonical 覆盖版本页；llms 与 `.md` 镜像聚焦当前主版本。未配置（或缺省 / `items` 为空）时保持原 `version` 文字徽标行为一字不变。详见「多版本文档（versions）」。 |

## 构建期死链检查

`build` 在全部产物（页面 HTML、404、静态资源、Pagefind 索引等）写完后，默认对
渲染产物执行一次内部死链检查（毫秒级纯 Node 扫描）：

- **扫描范围**：`outDir` 内全部 `.html`（跳过 `pagefind/` 与 `.vite/` 目录）中的
  `<a href>`；`<script>` / `<style>` / HTML 注释内的文本不会误报（如代码示例里的
  假链接、脚本字符串里的标签）。
- **校验规则**：
  - 目标页面路由真实存在（含 404 页对应路由与 `/x/index`、`/x.html` 别名形态），
    相对路径（`./b`、`../c`）与根绝对路径按浏览器 URL 语义解析；
  - 页内 `#锚点` 在目标页真实存在（支持 URL 编码锚点与 `&amp;` 等 HTML 实体）；
  - 指向静态文件的链接（`public/` 拷贝的 `/favicon.svg`、`.md` 镜像、PDF 等）真实存在；
  - 外链（`https:` / `mailto:` / `tel:` 等任何协议）与协议相对 `//` 链接跳过。
- **失败行为**：发现死链时构建失败并逐条列出 `[源页路由] href → 原因`（最多列
  100 条），进程退出码 1——在 CI / 部署前拦住坏链上线。
- **dev 服务不受影响**：死链检查只在 `build` 期执行，dev 下自由编写与预览。

多语言站建议每个 locale 配齐真实存在的 sidebar 链接（locale 侧栏回退产生的未
翻译页死链会被本检查直接拦截）；确需保留的例外用 `ignoreDeadLinks` 精确豁免，
不建议直接 `true` 全关。

## 插件与生命周期钩子（`plugins`）

`plugins` 数组给站点挂生命周期插件，**按数组顺序串行执行**；适合注入 head 标签
（统计 / 字体预加载 / 验证 meta）、改写产出 HTML（横幅 / 装饰 / 结构调整）、
构建收尾产出附加文件（RSS / JSON feed / 重建索引通知）。

```ts
import type { DocsConfig, DocsPlugin } from 'oaspress'

// 插件就是一个普通对象：name 用于报错定位，三个钩子全部可选
const analytics: DocsPlugin = {
  name: 'analytics',
  // 返回追加到 <head> 的标签（可 async；经 tag 白名单清洗与 script 防闭合转义）
  transformHead(ctx) {
    return [
      ['meta', { name: 'plausible-site', content: 'docs.example.com' }],
      // script 仅在页面首次直接加载时执行一次，SPA 换页不重复注入、不重复执行
      ['script', { defer: '' }, '/* 统计脚本 */'],
    ]
  },
}

const banner: DocsPlugin = {
  name: 'banner',
  // 接收完整 HTML 返回新 HTML（可 async；返回非字符串视为不变更）
  transformHtml(html, ctx) {
    // ctx.route：正常页是页面规范路由（如 /guide/a），404 页固定 '/404'
    const notice = `<div class="site-banner">维护公告</div>`
    return html.replace('</main>', `${notice}\n</main>`)
  },
}

const feed: DocsPlugin = {
  name: 'feed',
  // 仅 oaspress build 全部产物落盘且死链检查通过后执行一次（dev 不触发）
  async buildEnd(ctx) {
    const { writeFile } = await import('node:fs/promises')
    const { join } = await import('node:path')
    await writeFile(
      join(ctx.outDir, 'feed.json'),
      JSON.stringify({ pages: ctx.routes, generatedAt: new Date().toISOString() }),
      'utf8',
    )
  },
}

export default {
  // ...
  plugins: [analytics, banner, feed],
} satisfies DocsConfig
```

### 执行时机与顺序

| 钩子 | 执行时机 | dev | build |
| --- | --- | --- | --- |
| `transformHead` | 每页渲染时，产物插在配置级 `head` 之后、页级 frontmatter `head` 之前 | ✅ | ✅ |
| `transformHtml` | 每页 layout 产出的完整 HTML 上，按数组顺序串行（前一个的输出是后一个的输入） | ✅ | ✅（在写文件与死链检查**之前**） |
| `buildEnd` | 全部产物落盘且死链检查**通过后**执行一次 | ❌ 不触发 | ✅ |

- **顺序可组合**：后一个插件 `transformHtml` 拿到的是前一个改写后的 HTML（可依赖前序插件插入的占位符继续替换）。
- **死链检查覆盖插件注入的链接**：`transformHtml` 发生在写文件与死链检查之前，插件往正文注入的内部 `<a>` 链接同样被默认死链检查校验——注入坏链会让构建失败（这正是想要的门禁效果）。
- **错误定位**：某个插件钩子抛错 → 构建失败（exit 1），错误信息含插件名（`name` 缺省用 `plugin-<序号>` 占位，序号从 0 开始）与原始原因，如 `插件 bad-plugin 的 transformHtml 执行失败：boom`（原始错误经 `cause` 保留）。
- **dev 热重载**：dev 下修改插件函数体保存会自动触发热重载（函数型配置不走 JSON 相等的去重判断），无需重启。

### SPA 换页同步边界（诚实边界）

- 插件 `transformHead` 产出的**非 script 标签**（meta / link / style）带同步标记，SPA 换页随新页 HTML 自动同步；**script 仅页面首次直接加载时执行一次**，换页不重复注入、不重复执行（与配置级 / 页级 head script 同一安全规则）。
- 插件 `transformHtml` 对服务端输出的完整 HTML 生效：dev 下浏览器 SPA 换页 / 内容热更新重新 fetch 页面 HTML 时同样已应用（客户端按既有范围同步内容区 / TOC / 上下页 / 页脚 / head 元信息）。
- 注入节点建议放进 `<head>` 或 `main.docs-content` **内部**（SPA 换页同步范围）——如上例把横幅插在 `</main>` 之前，换页后新页同样带有横幅。往 body 壳骨架之外插入的常驻节点不在同步范围内，仅整页直载一致；这类需求请优先考虑注入 head 样式或内容区内部节点。

### 与 `markdown.config` 的分工

- markdown-it 插件 / 渲染规则覆写（改 **markdown 源 → 正文 HTML** 的管线）走 `markdown.config(md)`；
- **产出 HTML / head / 构建收尾**的扩展（改 layout 之后的最终 HTML、追加 head 标签、构建后产出文件）走 `plugins`。
两者可并存：先 `markdown.config` 改正文管线，再 `plugins.transformHtml` 改整页产物。

## 左侧边栏

`sidebar` 为分组数组：`{ text, icon?, items: [{ text, link, icon? }] }`——链接写相对路由即自动加该语言前缀（root 不加），外链 http(s) 原样输出。

侧栏使用 oas-ui 的 **`<oas-sidenav>`** Web Component（Light-DOM 增强型自定义元素，
`@oas-ui/ui/navigation/sidenav` 按需注册；目录导航不用菜单组件的 `role="menu"` 形态）：

- **SSR 直出 + 原位接管**：构建期经 `@oas-ui/ui/navigation/sidenav/render` 的
  `renderSidenavHtml` 直出 `<oas-sidenav>` 内部 DOM（`<nav aria-label>` + `<ul>`
  + 分组 `<button aria-expanded aria-controls>` 紧邻其后子列表面板 + 叶子真实
  `<a href>`），`<head>` 中由 `renderSidenavStyleTag()` 输出唯一一份组件样式
  （`style[data-oas-sidenav-style]`）。**无 JS 时全部链接可见可点**（SSR 不写
  `inert`、面板不折叠）；浏览器加载组件后**原位接管**已有 DOM（保留节点身份、
  不重建子树），升级类 `.is-enhanced` 启用折叠动画与 chevron 旋转，收起面板以
  `inert` 收敛焦点（不可聚焦、不进读屏树）。
- **交互与语义**：链接留在原生 Tab 顺序内；当前页 `<a>` 带 `aria-current="page"`
  （至多一个），且不只靠颜色区分（字重加重 + 淡底胶囊与胶囊内左侧短指示条）；分组由各自标题
  按钮**独立开合**（无全收起总开关）；叶子链接鼠标点击由站点路由接管走 SPA，
  键盘 Enter / 中键 / 新标签是原生锚点行为；外链自动
  `target="_blank" rel="noopener noreferrer"`。分组 / 子项图标为组件查图标运行时
  渲染的内联 SVG（未知图标名不渲染图标位）。
- **桌面（≥769px）**：当前页所在分组初始展开（`expanded` 属性只含首个命中的
  分组键 `__g_<下标>`）；SPA 换页 / 语言切换时客户端只同步 `<oas-sidenav>` 的
  公开属性（`items` / `label` / `value` / `expanded`，组件原地增量更新；`items`
  签名未变不重建 DOM），展开集合取「旧展开 ∪ 新页初始展开」（用户手动展开的分组
  跨页保留）。
- **移动端（≤768px）**：桌面侧栏列隐藏，同一渲染函数输出的 `<oas-sidenav>` 进
  `oas-drawer` 抽屉（body 级单例，`data-docs-nav="drawer"`）——顶栏汉堡钮开合
  （RTL 站点抽屉从右滑出），Esc / 遮罩 / ✕ 关闭由组件内置，SPA 换页前自动收起
  （`oaspress:before-leave`）；抽屉内触控目标与字号经组件公开定制变量
  `--oas-sidenav-link-min-height: 36px` / `--oas-sidenav-link-font-size: 14px`
  / `--oas-sidenav-group-font-size: 14px` / `--oas-sidenav-group-pad-block: 8px`
  加大到移动端舒适档。站点样式不写组件内部类名，只给宿主设公开 CSS 变量。
- `sidebar[].icon` / `sidebar[].items[].icon`（可选）：`@oas-ui/icons` 内置
  图标名，作为分组 / 子项的前导图标（构建期与运行期均查注册表渲染内联 SVG；
  未知名字静默省略；不配置时渲染纯文字标题）。
- **分组竖向连接线**（`sidebarTreeLines`，默认 `false`）：设 `true` 时构建期在
  桌面与移动抽屉两棵 `<oas-sidenav>` 宿主上输出 `tree-lines` 布尔属性，分组子项
  沿逻辑起点绘制 1px 连接细线（RTL 自动镜像），样式由组件属性选择器驱动、无 JS
  时同样生效；SPA 换页只同步 `items` / `label` / `value` / `expanded`，该属性保留。
  开启后连接线颜色 / 间隙可用组件公开变量 `--oas-sidenav-guide-color` /
  `--oas-sidenav-guide-pad` 定制。

```ts
sidebar: [
  { text: '指南', items: [{ text: '介绍', link: '/' }] },
  {
    text: '示例',
    items: [
      { text: '组件演示', link: '/components/demo' },
      { text: '自定义页面', link: '/custom-page' },
    ],
  },
]
```

## 页面骨架（`shellLayout`）

`shellLayout` 选择页面骨架结构，两种骨架共用同一套壳层组件、主列、目录与路由逻辑：

```
通栏顶栏骨架（'topbar'，框架默认，向后兼容）：

+------------------------------------------------------+
| 顶栏：品牌标题 / 导航 / 版本 / 搜索 / 语言 / 主题     |
+--------------+------------------------+--------------+
| 左侧栏导航    | 正文 + 上下页 + 页脚    | 本页目录      |
+--------------+------------------------+--------------+
```

```
通高侧栏骨架（'sidebar-first'）：

+--------------+----------------------------------------+
| 品牌链接      | 顶栏：导航 / 版本 / 搜索 / 语言 / 主题   |
+--------------+------------------------+--------------+
| 左侧栏导航    | 正文 + 上下页 + 页脚    | 本页目录      |
|（通高吸顶）   |                        |              |
+--------------+------------------------+--------------+
```

- `'topbar'`：上层通栏顶栏（fixed 定位），下层 `.docs-shell` 三列（左导航 / 中正文 / 右目录）。
- `'sidebar-first'`：左栏通高吸顶（上品牌链接、下导航树），右栏上层吸顶顶栏、
  下层正文与右目录。品牌区与顶栏的 1px 底线在同一水平线（y≈56）贯通；侧栏竖
  分隔线画在导航宿主 `.docs-sidenav` 的右边（不是通高列容器），自横线下方起笔，
  与横线形成干净的 **T 形接头**（不交叉、品牌行上方不出头；RTL 自动镜像到左侧）。
- 示例站 `docs/oaspress.config.ts` 当前设为 `'sidebar-first'`，改回 `'topbar'`
  即切回通栏顶栏骨架；框架默认值仍是 `'topbar'`。
- 站点级配置：不按语言分别覆写；非法值构建期静默回退 `'topbar'`。
- 移动端（≤768px）：两种骨架都隐藏桌面侧栏，统一走顶栏汉堡钮 + `oas-drawer` 抽屉导航。
- 页脚 / 上下页 / 页内目录 / SPA 换页 / 语言切换（含品牌链接文案与首页地址）/ 路由行为
  两种骨架一致。
- 顶栏底线恒定 1px（站点样式关闭组件的滚动投影），不随滚动变化、浅暗观感一致。
- 宽屏居中与间距稳定：两种骨架都把各自整组列放进版心内整体居中——`'topbar'` 默认
  `--docs-max-width`（1280px），`'sidebar-first'` 默认
  `--docs-sidebar-layout-max-width`（1440px，桌面作用于 `.docs-app-layout`）；
  `spacing.maxWidth` / 统一变量 `--docs-layout-max-width` 可同时覆盖两者（见下节）。
  左栏与正文、正文与目录的内部间距不随屏幕变宽拉大，外侧留白在宽屏下左右对称。

## 页面边距与栏间距自定义（`spacing`）

`spacing` 一次性配置页面边距与栏间距（站点级配置，不按语言分别覆写；两种
`shellLayout` 骨架均适用）。也可以不写配置、直接覆写下表的公开 CSS 变量（写在
站点样式 / 内联 `<style>` / `document.documentElement.style` 均可）；配置与变量
叠加时由 cascade 决定先后，变量通道不依赖构建期产物。

| `spacing` 字段 | 公开 CSS 变量 | 含义 | 未配置默认 |
| --- | --- | --- | --- |
| `pageMargin` | `--docs-page-gutter` | 整体左右页边距（壳层左右内距；顶栏内行同步跟随） | 桌面 `24px`、移动 `16px`（移动端顶栏行起侧取一半） |
| `maxWidth` | `--docs-layout-max-width` | 整体版心最大宽度（两种骨架同时生效，宽屏下版心外左右留白自动均分） | `'topbar'` 1280px、`'sidebar-first'` 1440px |
| `sidebarMainGap` | `--docs-sidebar-main-gap` | 正文左侧边距（左栏分隔线到正文左缘；`'sidebar-first'` 下同时是右顶栏内行左内距） | `'topbar'` 28px、`'sidebar-first'` 24px |
| `mainTocGap` | `--docs-main-toc-gap` | 正文右侧边距（正文右缘到右目录左缘） | `28px` |
| `sidebarWidth` | `--docs-sidebar-width` | 侧栏列宽 | `244px` |
| `tocWidth` | `--docs-toc-width` | 右目录列宽 | `220px` |

- 取值写「数字 + 单位」（`px` / `rem` / `em` / `%` / `vw`，如 `'24px'`、`'2rem'`、
  `'5%'`）；非法值构建期忽略并输出一条告警，不会进入页面。
- 未配置的字段不输出任何覆盖，各骨架保持原有默认几何（逐像素不变）。
- 配置生效时页面 `<head>` 输出 `<style data-docs-spacing>`（只含已配置且合法的键）；
  纯 CSS 变量通道不需要该标签。
- 顶栏对齐与响应式由框架保持：顶栏内行的左右内距跟随页边距 / 正文侧间距——`'topbar'`
  的 Logo 与侧栏左缘、右侧控件与目录右缘对齐，`'sidebar-first'` 的右顶栏首项与正文
  左缘、trailing 与目录右缘对齐，品牌底线与顶栏底线仍贯通成 T 形接头。
- 移动端（≤768px）`pageMargin` 同样生效（`.docs-shell` 左右内距与顶栏行内距同步按
  页边距计算）；侧栏与目录列宽在移动端隐藏不参与布局，无横向溢出。

```ts
import type { DocsConfig } from 'oaspress'

export default {
  // ...其余配置（title / sidebar 等）
  spacing: {
    pageMargin: '32px', // 整体左右页边距（--docs-page-gutter）
    maxWidth: '1440px', // 整体版心最大宽度（--docs-layout-max-width）
    sidebarMainGap: '40px', // 正文左侧边距（--docs-sidebar-main-gap）
    mainTocGap: '20px', // 正文右侧边距（--docs-main-toc-gap）
    // sidebarWidth: '260px', // 侧栏列宽（--docs-sidebar-width）
    // tocWidth: '200px', // 右目录列宽（--docs-toc-width）
  },
} satisfies DocsConfig
```

## 局域网访问（`host` / `--host`）

dev 与 preview 默认只监听本机 `localhost`（Vite 默认，安全默认）：其他机器或手机
用**本机局域网 IP**（如 `http://<本机局域网IP>:4180/`）访问会连不上——因为该地址
不在监听范围内，并非防火墙或路由问题（若本机 `localhost` 解析到 IPv6 回环 `::1`，
连 `127.0.0.1` 也可能访问不通，见下表）。

两种开启方式（CLI 优先级高于配置）：

```bash
# 方式一：配置文件
# docs/oaspress.config.ts
export default {
  // ...
  host: '0.0.0.0', // 监听全部网卡，局域网可访问；默认仅本机可删去此行
}

# 方式二：CLI（临时覆盖配置）
oaspress dev --port 4180 --host 0.0.0.0
oaspress dev --port 4180 --host          # 裸 --host 等价于 0.0.0.0
oaspress preview --port 4181 --host 0.0.0.0
```

- `'0.0.0.0'`（或 `'::'`）为通配监听：dev 会额外打印 Vite 的 Local + Network 地址
  列表（含 `Network: http://<本机局域网IP>:4180/`），preview 会打印本机局域网 IPv4
  地址提示；也可指定具体 IP（如 `'127.0.0.1'`）只绑该网卡。
- **dev 下改 `host` 自动重建监听**：dev 下修改配置文件 `host` 会自动关闭旧 server 并按新监听地址重建（CLI `--host` 显式传入时始终优先）；若监听地址变化导致原浏览器地址不可达，请打开终端打印的最新地址。preview 修改配置后需重启，影响构建的配置还需先重新 `build`。
- 其他机器访问不通时，除确认已开放 `host` 外，还需检查**系统防火墙**是否放行对应
  端口（如 4180 / 4181）的入站连接。
- 默认行为不变：不写 `host`、不传 `--host` 时仍是仅本机监听。

监听地址与可访问地址对照：

| 监听地址（`host`） | `http://localhost:<p>/` | `http://127.0.0.1:<p>/` | `http://<本机局域网IP>:<p>/` |
| --- | --- | --- | --- |
| 缺省（`'localhost'`） | 可访问 | 视本机 `localhost` 解析而定（解析到 `::1` 时不通） | 不通 |
| `'127.0.0.1'` | 视本机 `localhost` 解析而定 | 可访问 | 不通 |
| `'0.0.0.0'` / `'::'` | 可访问 | 可访问 | 可访问 |

## 顶栏导航与分组下拉

`nav` 项二选一：

- **单链接项** `{ text, link }`：渲染为顶栏链接；外链（http(s)）自动
  `target="_blank" rel="noopener noreferrer"`；当前页命中 `link` 时带
  `aria-current="page"`；
- **分组项** `{ text, items }`（`items` 为非空数组时生效，此时忽略 `link`）：
  渲染为 `oas-dropdown` 分组下拉（oas-ui 真实组件），触发器为原生按钮；气泡箭头
  恒带 `arrow-point-at-center`，精确指向触发按钮中心。子项 `{ text, link }` 沿用
  nav 语义：链接写相对路由即自动加语言前缀（root 不加），外链 http(s) 新窗口打开
  （`noopener`）。

```ts
nav: [
  { text: '首页', link: '/' },
  {
    text: '示例',
    items: [
      { text: '组件演示', link: '/components/demo' },
      { text: '自定义页面', link: '/custom-page' },
    ],
  },
  { text: 'GitHub', link: 'https://github.com/example/repo' },
]
```

交互与无障碍由 `oas-dropdown` / `oas-menu` 组件内置：点击开合、↑/↓/Home/End 键盘
导航、Enter 选中、Esc 关闭并把焦点还给触发器、点击外部关闭、`aria-haspopup` /
`aria-expanded` 自动同步；菜单子项为 `role="menuitem"`（站内项渲染为真实 `<a>`，
点击走站点 SPA 路由）。SPA 换页 / 语言切换后顶栏整体同步（分组结构与文案随
locale 生效配置重建），当前页在组内时触发器与面板内对应子项均标注
`aria-current="page"`。≤768px 分组下拉与单链接一并隐藏（导航由侧栏抽屉承担），
保证顶栏不溢出。

约定：分组子项必须提供 `link`（缺 link 的子项在渲染期丢弃）；`link` 与 `items`
同时给出时按分组处理。

## 主题（跟随系统 / 浅色 / 深色）

顶栏渲染主题三态控件（默认 `oas-select` 紧凑 small 档无边框文字下拉，选项按界面语言出「跟随系统 / 浅色 / 深色」或「Auto / Light / Dark」；外观可用 `themeSwitch: 'icon'` 切为太阳 / 月亮图标按钮 + 菜单，见「顶栏切换控件外观（langSwitch / themeSwitch）」），模式持久化在 localStorage `oaspress:theme`：

- **`auto`（缺省）**：跟随系统偏好 `prefers-color-scheme`，系统切换深浅色时实时响应；
- **`light` / `dark`**：固定浅色 / 深色。

主题以根元素 `dark` 类表达（遵循 oas-ui 主题约定，组件与站点 token 均带暗色变体）；
首帧由 layout 内联防闪烁脚本按「存储值 + 系统偏好」提前应用，无闪白。
历史存储值 `'dark'` / `'light'` 与三态值一致，升级无需迁移。
构建期页面 HTML 不预知客户端偏好，控件当前值由客户端启动与 SPA 换页后回填。
颜色覆写：站点样式引用 `@oas-ui/theme` 的 CSS 变量 token（含 `html.dark` 暗色变体），
不要写死色值。

## 顶栏切换控件外观（`langSwitch` / `themeSwitch`）

顶栏的语言切换与主题切换控件各有两种外观，站点级配置、互相独立：

| 外观 | 语言切换（`langSwitch`） | 主题切换（`themeSwitch`） |
| --- | --- | --- |
| `'dropdown'`（默认） | 无边框文字下拉（`oas-select`），直接显示当前语言名称 | 无边框文字下拉（`oas-select`），显示当前模式名称 |
| `'icon'` | 语言图标按钮（「文A」翻译字形）+ 下拉菜单（`oas-dropdown`），菜单列出各语言名称；气泡箭头自动指向触发图标中心 | 太阳 / 月亮图标按钮 + 下拉菜单（`oas-dropdown`），点开仍是「跟随系统 / 浅色 / 深色」三态菜单（保留 `auto` 入口，当前项打勾；图标随深浅切换）；气泡箭头自动指向触发图标中心 |

- 两种外观共享同一份数据与交互：语言菜单项与文字下拉复用同一份语言选项与路由清单，
  切换仍按「有翻译 → SPA 前缀互换；无翻译 → 跳目标语言首页」处理；主题图标菜单选中
  仍写入 localStorage `oaspress:theme` 并应用 `dark` 类。
- 图标外观下拉的气泡箭头带 `arrow-point-at-center`、精确指向触发图标中心；展开方式由
  `switchTrigger` 控制（默认 `'click'` 仅点击；`'hover'` 为悬停 + 点击混合——鼠标移入
  按 `hover-delay`（默认 150ms）自动展开，移出触发区与面板后按 `hover-hide-delay`
  （默认 100ms）关闭，点击同样可开合，悬停展开后首次点击不反手关闭；触屏
  `pointer: coarse` 下自动停用悬停、改为点按切换；键盘聚焦 + Enter / Escape 可达）。
  `'hover'` 仅作用于 `'icon'` 外观的 `langSwitch` / `themeSwitch` 下拉菜单，文字
  `'dropdown'` 外观的 `oas-select` 下拉始终点击展开；非法值构建期静默回退 `'click'`：

  ```ts
  langSwitch: 'icon',
  themeSwitch: 'icon',
  switchTrigger: 'hover', // 'click'（默认，仅点击）| 'hover'（悬停 + 点击混合，触屏自动点击）
  ```
- 可独立配置成四种组合（`dropdown` + `dropdown` / `icon` + `dropdown` /
  `dropdown` + `icon` / `icon` + `icon`）；非法值构建期静默回退 `'dropdown'`；
  与 `shellLayout`、`sidebarTreeLines`、`switchTrigger` 自由组合。
- 示例站 `docs/oaspress.config.ts` 当前两项都设为 `'icon'` 并设 `switchTrigger: 'hover'`
  便于查看图标外观与悬停展开；想恢复文字下拉把对应项改回 `'dropdown'` 即可，想改为
  纯点击展开把 `switchTrigger` 设为 `'click'` 或删除该行（dev 下自动热重载并刷新页面；preview 需重新 build 后查看）。
- 页面 `<body>` 带 `data-lang-switch` / `data-theme-switch` 标记当前外观模式。

## 多语言

在 `locales` 里显式声明 `root` 即启用多语言路由：

```ts
locales: {
  root: { label: '简体中文', lang: 'zh-CN' }, // 默认语言：无 URL 前缀，内容取 contentDir 顶层
  en: {
    label: 'English',
    lang: 'en',
    // 以下全部可省，省略时回退顶层配置
    title: 'OASPress',
    description: '...',
    nav: [{ text: 'Home', link: '/' }],
    sidebar: [{ text: 'Guide', items: [{ text: 'Introduction', link: '/' }] }],
    footer: { text: '...', links: [] },
  },
}
```

**路由与内容归属**：contentDir 顶层（除 locale 目录外）的 `*.md` / `*.html` 属 root；
`<locale>/**` 目录属对应 locale——`en/index.md` → `/en`、`en/components/demo.md` →
`/en/components/demo`。locale 内 sidebar 推导页面顺序、上下页 pager（不跨语言）、
面包屑与侧栏高亮。

**链接前缀**：nav / sidebar / footer 里的链接写站点相对路由（如 `/components/demo`）
即可，构建期自动加该 locale 前缀（root 不加；已带前缀或外链原样保留）。

**语言切换**：顶栏 trailing 区出现语言切换控件（默认 `oas-select` 文字下拉，可用 `langSwitch: 'icon'` 切为图标按钮 + 菜单；单语言自动隐藏）。
切换时：当前路由在目标语言存在对应翻译页 → 前缀互换走 SPA 换页（不整页刷新）；
不存在 → 跳目标语言首页。换页后同步 `<html lang>`、侧栏 `<oas-sidenav>` 公开属性
（items / label / value / expanded，含高亮）、顶栏
（标题 / 导航链接 / 语言控件当前值 / 主题控件当前值与选项文案 / 版本徽标）、
页脚与回到顶部 tooltip。

**界面文案（内置词表 + `ui` 覆写）**：框架内置词表按 locale 的 `lang` 跟随组件库
`@oas-ui/i18n` 支持 17 个语种——zh-CN、zh-Hant（含 `zh-TW` / `zh-HK` 别名）、en、ja、
ko、de、fr、es、pt、pt-BR、ru、ar、hi、th、uk、he、fa；其中部分界面词条（上一页 /
下一页、回到顶部、面包屑、复制、浅色 / 深色、搜索）与组件库语言包同名语义词条
精确复用（同一 key 同一值），其余界面词条由文档专属翻译提供。未覆盖的语言一律
回落**英文**；每个 locale 可用 `ui` 键逐条覆写界面文案（优先级最高），
缺失键回退内置值（内置表为底 → locale.ui 覆盖）：

```ts
locales: {
  root: { label: '简体中文', lang: 'zh-CN' },
  ar: {
    label: 'العربية',
    lang: 'ar',
    // 内置词表已含阿拉伯语；ui 覆写用于站点级逐键微调（缺失键回退内置值）
    ui: {
      tocHeading: 'محتويات الصفحة',
      backTop: 'العودة إلى الأعلى',
      searchLabel: 'بحث',
      // …其余键见下表
    },
  },
}
```

`UiStrings` 全部键与 zh / en 内置值（`searchNoResults` 支持 `{query}` 占位符，
客户端替换为当前搜索词；其余键为纯文案。其余 15 语种的内置值按上节口径生成，
此处不再逐语种罗列）：

| 键 | zh 内置 | en 内置 |
| --- | --- | --- |
| `tocHeading` | 本页目录 | On this page |
| `pagerPrev` / `pagerNext` | 上一页 / 下一页 | Previous / Next |
| `themeLabel` | 主题模式 | Theme mode |
| `themeAuto` / `themeLight` / `themeDark` | 跟随系统 / 浅色 / 深色 | Auto / Light / Dark |
| `versionRelease` | 查看版本发布 | View releases |
| `headingAnchorLabel` | 链接到本节 | Link to this section |
| `backTop` | 回到顶部 | Back to top |
| `notFoundTitle` | 页面不存在 | Page not found |
| `notFoundText` | 页面不存在或已被移动。 | Page not found or has been moved. |
| `backHome` | 返回首页 | Back to home |
| `home` | 首页 | Home |
| `breadcrumbLabel` | 面包屑 | Breadcrumb |
| `footerLinksLabel` | 页脚链接 | Footer links |
| `skipToContent` | 跳转到正文 | Skip to content |
| `sidebarNavLabel` | 站点导航 | Site navigation |
| `pagerNavLabel` | 上一页 / 下一页 | Previous / next pages |
| `copy` / `copyCodeLabel` | 复制 / 复制代码 | Copy / Copy code |
| `langSwitchLabel` | 切换语言 | Switch language |
| `searchLabel` | 搜索 | Search |
| `searchTooltip` | 搜索文档（Ctrl K） | Search docs (Ctrl K) |
| `searchPrompt` | 输入关键词，搜索站内文档 | Type keywords to search the docs |
| `searchNoResults` | 未找到与「{query}」相关的内容 | No results for "{query}" |
| `searchPreparing` | 搜索索引准备中，请稍候… | Preparing the search index, please try again… |
| `searchUnavailable` | 搜索仅在构建产物（oaspress build / preview）中可用 | Search is only available in the built site (oaspress build / preview) |
| `searchLoadFailed` | 搜索加载失败，请稍后重试 | Failed to load search, please try again later |
| `otherGroup` | 其他 | Other |

覆写对全部壳层文案生效：右侧目录标题、上下页、主题三态控件选项、语言切换
aria-label、搜索入口与弹层空态词表（`data-search-strings`）、代码块复制按钮、
回到顶部 tooltip、404 页（root locale 的 `ui` 同样生效）、skip link 等。
`searchTooltip` 建议以 `searchLabel` 的可见文案开头（无障碍规则要求可访问名称
包含可见文本）。

**SEO 与发现性**：`sitemap.xml` 含全部语言页面；每页 markdown 镜像按语言路由落盘
（`/en` → `en/index.md`）；`llms.txt` / `llms-full.txt` 按语言分节（默认语言在前，
`## 简体中文 (zh-CN)` / `## English (en)`，组标题降级为 `###`）；配置 `siteUrl` 时
每页输出 hreflang alternate（各语言互指 + `x-default` 指向默认语言）。


## RTL

页面文字方向（`<html dir>`）按 locale 自动推导，无需为 RTL 语言做额外配置：

```ts
locales: {
  root: { label: '简体中文', lang: 'zh-CN' },
  ar: {
    label: 'العربية',
    lang: 'ar', // dir 省略 → 自动推导为 rtl
    nav: [{ text: 'الرئيسية', link: '/' }],
    sidebar: [{ text: 'الدليل', items: [{ text: 'مقدمة', link: '/' }] }],
  },
}
```

**推导规则**：`dir` 显式声明优先（站点级 `dir` 与 locale 级 `dir` 均可声明）；
缺省按该 locale 的 `lang` 主子标签推导——`ar` / `he` / `fa` / `ur` / `ps` / `sd` /
`ug` / `yi` / `dv` / `ckb` / `ks` → `rtl`，其余 → `ltr`。root locale 缺省先回退
站点级 `dir`，再按 `lang` 推导；前缀 locale 缺省直接按自身 `lang` 推导。

**生效位置**：构建期每页 `<html lang dir>`（404 页用默认语言）；SPA 换页时客户端
路由同步 `document.documentElement.dir`（跟随新文档），语言切换往返 LTR / RTL
页面时布局自动翻转。oas-ui 组件自带 `:dir(rtl)` 支持，站点无需干预。

**样式约定**：站点样式一律使用 CSS 逻辑属性（`padding-inline-*` /
`border-inline-*` / `text-align: start | end` / grid 列序），RTL 下由浏览器自动
翻转。代码块例外——`.docs-code pre` 固定 `direction: ltr`（代码文本与行号顺序
不镜像），页面其余部分不受影响。

**发现性产出**：`sitemap.xml` / `llms.txt` / `llms-full.txt` / 每页 markdown 镜像
与 hreflang alternate 自动包含 RTL locale（示例站的 `ar` 首页 → `ar/index.md`，
hreflang 值 `ar`）。

内置界面词表跟随组件库 `@oas-ui/i18n` 支持 17 个语种（阿拉伯语 / 希伯来语 /
波斯语均有内置词表），未覆盖语言回落英文（与「多语言」的未知语言回落规则
一致）；RTL 语言若需调整措辞，可用 locale 的 `ui` 键覆写为该语言文案（见
「界面文案覆写」）；oas-ui 组件内置文案经 `@oas-ui/i18n` 动态加载，缺失时
保持英文。内容文案由站点自行负责。


## 多版本文档（`versions`）

配置 `versions` 后历史版本与当前版本共存于同一站点：本地版本来自**内容目录**
（不自动拉取 git 分支构建；基于 git 分支自动构建归档版本不在当前内置范围，
需要时可在 CI 里 checkout 后把目录交给 `dir` 配置——翻案路径清晰），外链版本
指向任意外部地址。顶栏版本徽标升级为**版本切换下拉**（当前项打勾）：
菜单第一项固定为当前主版本，其后按 `items` 顺序列出；点击站内项走 SPA 换页，
外链项新窗口打开。

```ts
import type { DocsConfig } from 'oaspress'

export default {
  // ...
  // version 徽标仍在（未配 versions 的站点保持原样）；配了 versions 后它
  // 作为下拉里当前主版本的缺省显示名
  version: { text: 'v1.2.0' },
  versions: {
    // 当前主版本在下拉中的显示名；缺省回退 version 的 text，再回退 'latest'
    currentLabel: 'v1.2',
    items: [
      // 本地目录版本：dir 与 prefix 必填（二选一规则：有 href 时不给 dir/prefix）
      {
        label: 'v0.9',
        prefix: 'v0.9',
        dir: './versions/v0.9',
        // 可选：该版本专属侧栏（站内链接写核心路径）；缺省回退顶层 sidebar
        // sidebar: [{ text: '指南', items: [{ text: '介绍', link: '/' }] }],
      },
      // 外链版本：不在本地构建路由，菜单点击新窗口打开
      { label: '旧版站点', href: 'https://v0.example.com/' },
    ],
  },
} satisfies DocsConfig
```

### 路由规则：版本前缀在语言前缀之后

| 页面 | root 语言 | 非 root 语言（版本目录含 `en/` 子目录时） |
| --- | --- | --- |
| 当前版本 | `/guide/a`（不变） | `/en/guide/a`（不变） |
| 本地版本（prefix = `v0.9`） | `/v0.9`、`/v0.9/guide/a` | `/en/v0.9`、`/en/v0.9/guide/a` |

版本目录结构与普通 `contentDir` 相同：放 `.md` / `.html`，顶层为默认语言、
`en/` 等为各语言子目录；目录内的非页面目录（如 `assets/`）不扫描为页面；
静态资源走全站共享的 `contentDir/public/`（历史版本页直接引用 `/xxx.png` 即可，
不需要每个版本单独 public）。本地 `prefix` 不得与任何 locale key（含 `root`）
或其他版本 prefix 重复，也**不得与主内容顶层路径段同名**（含各语言目录下的
首段，如主内容有 `guide/` 目录时 prefix 不能叫 `guide`）——前者冲突在配置
加载期抛错；后者在 build 或 dev 启动时明确报错（dev 热重载遇到冲突则保留
当前运行中的服务并输出警告，修正保存后自动重载）。

### 版本页的壳层与 SEO

- **侧栏 / 上下页 / 面包屑在版本空间内闭环**：版本页侧栏链接自动套版本前缀
  （再按语言加语言前缀），上下页按版本侧栏顺序推导，面包屑与品牌链接指向
  **版本首页**；顶栏 `nav` 与页脚保持原样指向主站页面（用户随时可回主站）；
- **版本切换下拉**：菜单项目标地址按「同语言对应页 → 同语言版本首页 → root
  语言版本首页 → 该版本真实存在的第一个路由」回退链计算，每一级都经路由集合
  校验、全部落在真实路由上（版本缺该页时逐级回退，空版本目录不生成菜单项，
  零死链）；SPA 换页后客户端按当前路由重算勾选态与触发器文字；
- **SEO**：版本页正常产出 canonical / og:url（带版本前缀路径）、进入
  `sitemap.xml`、参与 Pagefind 搜索索引；404 页仍只有根 `404.html` 一个；
- **llms 与 `.md` 镜像聚焦当前主版本**：本地历史版本页不进 `llms.txt` /
  `llms-full.txt`，也不写每页 `.md` 镜像（避免旧版内容混入主版 llms 干扰
  AI 检索）——head 同样不给 markdown alternate 链接；
- **构建期死链检查覆盖版本页**：版本侧栏 / 面包屑等渲染出的内部链接全部校验
  （版本 sidebar 配置链接指向该版本真实存在的页即 0 死链）；
- **dev 全支持**：版本路由实时渲染，版本目录（即使在 `contentDir` 外）里的
  `.md` / `.html` 变更走同一内容热更新链路（原地换内容不整页刷新）；配置
  热重载增删 `versions.items` 自动生效；
- **主扫描排除**：本地版本目录子树（无论放在 `contentDir` 外还是嵌套在其中）
  都会从主内容扫描中剔除——历史版本只按 `/<prefix>/...` 路由构建一次，不会
  出现 `/versions/v0.9/...` 或 `/legacy-v0/...` 之类的重复页面。

配置校验规则（加载期抛清晰中文错误）：每个 item 须有非空 `label`；`dir` 与
`href` 二选一（同时提供或都没有都报错）；`prefix` 须匹配
`/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/` 且不与 locale key / 其他版本重复；外链
`href` 须以 `http(s)://` 开头或以 `/` 开头且不重复。`versions` 未配置、
非对象或 `items` 为空时视为未启用，站点行为与历史版本一字不差。此外本地
版本 `prefix` 不得与主内容顶层路径段（含各语言目录下的首段）同名——同名
冲突在 build 或 dev 启动时报错；dev 热重载遇到冲突保留当前运行中的服务并
输出警告。


## SEO 与发现性

**每页 head（构建期生成，SPA 换页时由客户端路由同步）**：

- `<link rel="canonical" href="{siteUrl}{route}">`（配置了 `siteUrl` 时）；
- Open Graph：`og:type=website`、`og:site_name`、`og:title`、`og:description`、`og:url`（需 `siteUrl`）；
  配置 `ogImage` 时输出 `og:image`（站内相对路径有 `siteUrl` 转绝对 URL，外链原样）；
- Twitter card：`twitter:card=summary`（配置 `ogImage` 时 `summary_large_image`）、
  `twitter:title`、`twitter:description`、`twitter:image`（配置 `ogImage` 时）；
- `<meta name="generator" content="oaspress">`；
- JSON-LD（`application/ld+json`）：schema.org `@graph` 含 `WebSite` + `WebPage`
  （name / description / url，`isPartOf` 以 `@id` 引用 website）；页面有面包屑
  （非 locale 首页且能在 sidebar/nav 定位）时追加 `BreadcrumbList`
  （`position` 从 1 起，`item` 有 `siteUrl` 时为绝对 URL，最后一项为当前页可省略）；
  配置了 `author` 时带作者；内容做 JSON 安全转义（`<` → `\u003c` 等，防 `</script>` 注入）；
- `<link rel="alternate" type="text/markdown" href="{镜像路径}">`（llms 开启时，指向每页
  镜像，路径与源文件一致——`/` → `index.md`、`/components` → `components/index.md`）；
- **404 页**：`<meta name="robots" content="noindex">`（不进 sitemap、无 markdown
  镜像 alternate）；SPA 正常页换页后该 meta 不残留（客户端 head 同步缺失即移除）。

SPA 换页只替换内容区，客户端路由会把新文档的 description / canonical / OG /
twitter（含 og:image / twitter:image）/ JSON-LD 同步到当前 head（新页缺失则移除对应标签）。

**静态发现文件（build 写入 dist）**：

| 文件 | 条件 | 内容 |
| --- | --- | --- |
| `sitemap.xml` | 需 `siteUrl` | 全部页面（含自定义 `.html` 页；404 不纳入），根路由规范为 `{siteUrl}/`。 |
| `robots.txt` | 总是 | `User-agent: *` + `Allow: /`；配置了 `siteUrl` 时追加 `Sitemap:` 行。 |
| `llms.txt` | `llms !== false` | llmstxt.org 风格：站点标题 + 描述 + 按 sidebar 分组的页面列表（`- [标题](链接)：描述`；有 `siteUrl` 用绝对链接，否则相对路由；不在 sidebar 的页面进「其他」组）。多语言时按语言分节，组标题降级为 `###`（见「多语言」）。 |
| `llms-full.txt` | `llms !== false` | 全部 markdown 页原文拼接（frontmatter 已剥离），每页带标题与 `Source:` 来源分隔。 |
| `每页 .md 镜像` | `llms !== false` | markdown 页原文按**源文件路径**写到对应位置（`/` → `index.md`、`components/demo` → `components/demo.md`、目录式路由 `/components` → `components/index.md`、locale 首页 `/en` → `en/index.md`），与 head alternate 严格一致；`.html` 自定义页无镜像、不进 `llms-full.txt`。 |

dev 模式下这些文件按请求动态生成（内容与 build 一致），便于本地核对。

## 子路径部署（base）

示例站主域为 `https://oaspress.dev` 根路径部署（默认不配 `base`）。仅当站点挂在域名子路径下
（如未绑自定义域名的 GitHub Pages 项目地址 `https://<user>.github.io/<repo>/`）时配置 `base`：

```ts
export default {
  // 主站根路径部署默认写法（canonical 如 https://oaspress.dev/guide）：
  siteUrl: 'https://oaspress.dev',
  // 子路径回退部署时改为：siteUrl: 'https://<user>.github.io', base: '/oaspress/'
  // ...
} satisfies DocsConfig
```

- **产物平铺挂载模型**：`build` 产物仍平铺在 `outDir` 根（`dist/index.html`、
  `dist/guide/a/index.html`，**不在产物里再嵌一层 base 目录**），把整个产物目录
  挂到服务器的 `/oaspress/` 路径下即可，与 GitHub Pages 项目站点、Nginx
  `location /oaspress/ { alias ... }` 等部署模型一致。
- **生成侧**：全部站内输出 URL 统一加前缀——顶栏导航 / 侧栏 / 上下页 / 面包屑 /
  Hero 与特性卡 / favicon / 版本徽标 / 社交链接 / 页脚、客户端脚本与 CSS、搜索
  索引入口、canonical / og:url / og:image / hreflang / markdown 镜像 alternate、
  `sitemap.xml` `<loc>`、`robots.txt` Sitemap 行、`llms.txt` / `llms-full.txt` 链接、
  自定义 `head` 标签里 `/` 开头的 `link[href]` / `script[src]`。内部核心路由
  （语言前缀、版本前缀、pager 推导、面包屑定位、`aria-current` 匹配）不带 base，
  行为与根路径部署完全一致。
- **服务侧**：`dev` 与 `preview` 把带前缀请求剥回核心路由后再走原有逻辑（页面、
  `/docs.css`、`/sitemap.xml`、`.md` 镜像、`/pagefind/*` 全部可用）；访问 `/` 或
  `/oaspress`（无尾斜杠）302 到 `<base>/`，不在 base 下的页面类请求 302 归位到
  带前缀路径（本机预览防迷路）；Vite 内部路径（`/@vite/` 等）不受影响。
- **客户端**：每页 `<html data-base="/oaspress/">` 携带前缀，SPA 路由、语言切换、
  版本切换、搜索结果跳转全部落在带前缀的真实路由上；懒加载组件 chunk、Pagefind
  索引在子路径下正常加载（无 404）。
- **死链检查**：构建期检查对带前缀链接先剥 base 再校验路由 / 锚点 / 静态文件，
  产物平铺模型下带前缀与不带前缀两种写法都能对上真实产物。
- **markdown 正文自动补前缀**：正文里的站内**根绝对**链接与图片 `src`（如
  `/guide/x`、`/img.png`）由构建期渲染规则自动补 base 前缀，正文按根路径习惯
  书写即可；外链 `https:`、协议相对 `//`、相对路径 `./x` / `x`、`#hash` 锚点
  原样不变。自定义 `.html` 页为原样输出 HTML，站内引用请写相对路径或自行带前缀。
- **自定义域名根路径部署**：绑定独立域名（CNAME）时站点挂在根路径，`base` 留空
  即可，行为与未配置一字不变。

## 静态资源目录 public/

contentDir 下的 `public/` 目录是**纯静态资源目录**（沿用 Vite 的 publicDir 约定）：

- **dev**：`/xxx.svg` 这类带扩展名的请求由 Vite 直接从 `public/` 直出（页面路由
  中间件不拦截资源请求）；
- **build**：`public/` 内文件按原目录结构复制进 `dist/`（在页面与发现文件写入
  之前完成；若与生成物同名——如 `sitemap.xml`、`llms.txt`——以生成物为准）；
- **preview**：`dist/` 内文件自然可访问；
- `public/` 里的 `.md` / `.html` **不会被当成内容页**（页面扫描跳过该目录）；
  也不要把 `index.html` 放进 `public/`（会覆盖生成的页面）。

favicon 等站点图标放这里，并用 `favicon` 配置写入每页 head：

```ts
export default {
  // ...
  favicon: '/favicon.svg',
}
```

品牌图标（站点 logo）同样放这里，用 `logo` 配置后品牌区升级为「图标 + 站点标题」
（两种页面骨架均生效；示例站的 favicon / logo / OG 分享图已统一使用新品牌视觉）：

```ts
export default {
  // ...
  logo: '/logo.svg',
}
```

## dev 体验：内容热更新

dev 下 markdown / 自定义 HTML 内容变更**不整页刷新**：

- dev watcher 把内容变更合并（120ms）后通过 Vite HMR 自定义事件
  `oaspress:content-changed` 推送给浏览器（`import.meta.hot` 监听，仅 dev 生效，
  构建产物中该代码被 Vite 静态消除）；
- 客户端对当前路由重新 fetch（带 cache-bust 查询串）并**原地替换**内容区 / TOC /
  上下页 / 壳层文案——不滚动、不移动焦点、不写 history，阅读位置完整保留；
  内容里的内联脚本与页面级模块脚本照常重新执行（页内计数器等状态会复位）；
- 当前路由已不存在（文件被删除）或加载失败 → 回退整页刷新兜底；
- 站点样式（`assets/site.css`）变更仍走整页刷新；
- **新增高亮语言免重启自动补载**：dev 启动时按初始内容预扫并加载围栏语言；此后内容
  文件引入新的围栏语言时，dev 在推送内容热更新前自动检测并对新语言动态
  `loadLanguage` 补载（Shiki 内置语言表内的语言，含别名归一），随后客户端拉到的
  HTML 直接就是高亮结果——无需改配置、无需重启 dev；不在 Shiki 内置语言表内的
  语言保持纯文本降级、不报错；
- **配置文件自动热重载（同进程内关闭并重建 server，与主流文档框架一致）**：修改 `oaspress.config.ts`（含其 `import` 的本地依赖文件）后先经 Vite `loadConfigFromFile` 重新加载配置；解析失败仅输出告警、**保留当前 server 与页面不动**，修正保存后自动恢复；解析成功则合并并发触发、关闭旧 server 并按新配置全新创建监听——侧栏、导航、骨架、外观、间距乃至 `contentDir`、`host` 变更都自动生效，无需手动重启进程（CLI `--host` 始终优先）；新配置存在本地版本 prefix 与主内容路由段同名冲突时同样保留当前 server 并输出警告（修正后自动重载），不破坏正在运行的服务；
- TOC / 侧栏 active / title / head SEO 元信息随热更新一并同步（复用 SPA 换页
  的同一套替换逻辑）。

## 站内搜索

`search` 配置默认开启（`search: false` 关闭）。搜索由两半组成：

**构建期（索引）**：`oaspress build` 在写完全部页面与发现文件后，用 Pagefind
（构建期 Node API，随 oaspress 依赖安装）对 dist 建索引，产出 `dist/pagefind/`
（`pagefind.js` 入口 + 分语言索引 + wasm）。索引内容由页面里的声明式属性控制，
框架自动写入：

- 每页正文区带 `data-pagefind-body`（只索引 `.docs-content`，顶栏 / 侧栏 / 目录 /
  页脚 / 上下页不进索引）；
- `404.html` 整页 `data-pagefind-ignore`（不进索引）；
- 每页 `.md` 镜像与静态资源为非 HTML，天然不参与。

**客户端（搜索 UI）**：顶栏搜索入口（trailing 区，`Ctrl K` / macOS `⌘K` 快捷键标注）
打开 `oas-command` 搜索弹层（oas-ui 组件）：键盘 ↑/↓ 选择、Enter 打开、Esc 关闭、
Ctrl/Cmd+K 全局唤起与焦点归还均由组件内置。输入防抖 150ms 调 Pagefind 检索
（`/pagefind/pagefind.js` 由客户端在**运行时动态 import**，不进客户端包），结果取前
8 条（标题 + 摘要），点击走现有 SPA 路由（不整页刷新）并关闭弹层。

**摘要关键词高亮**：结果摘要优先使用 Pagefind 的 `excerpt`（关键词带
`<mark>` 标记），无 `excerpt` 回退纯文本摘要。`<mark>` 以主题 token 着色
（`--oas-color-primary` 半透明底 + `--oas-color-primary-text`，明暗自适应）。
安全实现：oas-command 组件的 description 只按纯文本渲染，站点客户端在结果行
渲染后对描述节点做 **DOM 增强**——Pagefind 摘要先解码 HTML 实体，再按**精确
匹配**的 `<mark>` / `</mark>` 标记切分，其余一切内容一律作为文本节点写入
（text node 天然惰性，任何标记都不会被解析）——全程不经过 innerHTML，
`<img onerror=…>` 之类的查询词不会产生任何注入元素。

**dev 搜索**：dev 启动时后台把全部路由渲染成轻量 HTML（os.tmpdir 临时目录，
不落 dist / 不污染内容目录）并用 Pagefind Node API 建索引，dev 中间件服务
`/pagefind/*`（no-store）；内容变更（md / 自定义 HTML）后防抖 500ms 重建，
已打开的页面下次检索自动命中新内容。启动建索引有短暂窗口期：就绪前打开弹层
显示「准备中」提示，再次输入即重试（dev 页面带 `data-search-dev`，索引加载
失败不作永久失败）。进程退出时清理临时目录。

**多语言**：索引按每页 `<html lang>` 自动分语言（`zh-CN` 站点内容与 `en` 目录各自
成索引）；检索语言跟随当前页 `html lang`——中文页搜中文、英文页搜英文；SPA 切换
语言后客户端自动按新语言重建检索（无需整页刷新）。中文按词分割（Pagefind 对
CJK 的分词支持），搜索 `每個` / `月` 等分词均可命中。

约定：`dist/pagefind/` 里除索引外还会带 Pagefind 自带的可选 UI 文件
（`pagefind-ui.js` 等），本框架不使用也不会被页面加载，仅占用少量产物体积；
站点客户端无需额外注册组件（框架客户端运行时已按需加载 `oas-command`），
只要 `data-search-src` 属性不被移除。

## 页面级模块脚本

内容页（markdown 内嵌 HTML 或自定义 `.html` 页）除了内联 `<script>`，还可以引用
**页面级模块脚本**：content 目录下的独立 `.ts` / `.mts` / `.js` / `.mjs` 文件——
可使用 `import`（内联脚本不行，构建后内联脚本不过 Vite 处理）：

```html
<script type="module" src="/assets/scripts/counter.ts"></script>
```

**规则**：

- `src` 必须是**内容根绝对路径**（`/` 开头、非协议相对），指向 contentDir 下的
  `.ts` / `.mts` / `.js` / `.mjs` 文件；文件不存在或扩展名不支持的绝对 src 原样
  保留（交给浏览器报错）；
- 脚本可 `import` 任意依赖（包括 `@oas-ui/ui/<子路径>` 按需引入的 helper），但
  **禁止全量入口 `import '@oas-ui/ui'`**——与客户端入口同一道构建门禁，命中即拒绝
  构建（门禁按源码扫描，注释里也不要出现该导入写法）；
- 确需整库注册全量组件的站点（如组件库自己的文档站要展示全库组件）可在配置里开启
  `allowBarrelImport: true` 跳过该门禁：客户端入口与页面级模块脚本都允许全量导入，
  代价是客户端包包含组件库全部组件、首屏体积显著增大，按需导入站点不要开启；
- 同一脚本被多页引用只打包一次（入口去重）。

**dev / build / SPA 行为**：

- dev：脚本由 Vite 直接服务（原生 ESM + 实时转译），页面 HTML 保留原始
  `src="/..."` 标签即可；脚本变更由 Vite 模块图自动整页刷新；
- build：脚本作为与 `client` 并列的打包入口，产物带 hash 进 `dist/assets/`；
  每页正文里的 `src` 被改写为该页相对路径（`relPrefix(route)` + 产物 file，
  与客户端脚本同策略）；脚本若抽取了 css（manifest entry.css），对应 stylesheet
  自动并入该页样式；站点无任何页面脚本时构建行为与之前完全一致；
- SPA：换页后脚本随内容区重建执行（外链 module script 会带 `?oas-revive=N`
  查询串绕过「模块顶层代码每 document 只执行一次」的缓存，classic 外链脚本本就
  每次插入都执行）。

示例站的 `docs/custom-page.html` 演示了内联脚本与页面级模块脚本并存
（`docs/assets/scripts/counter.ts`）。注意：构建改写按正文里的确切 `src="..."` 文本
替换，正文文档片段若要展示原始写法，引号请写成 `&quot;` 实体，避免被一并改写。

**`<oaspress-demo>` 内的内联脚本**：示例块内的内联 `<script>`（有标签体的）在预览区
照常执行，同时构建期把标签体抽取为脚本源码——「查看源码」面板在 HTML 源码块之外
再渲染一个代码块（语言标记 `ts` / `js`：script 标签 `lang="ts"` 或 `type` 含
typescript 判 ts，默认 js；多个脚本按出现顺序合并展示；`src=` 外链脚本标签原样
保留在 HTML 源码里）。脚本随 SPA 换页随内容区重建执行。示例站的
`docs/components/demo.md` 有完整样例（「带脚本的示例」点击计数）。

约定：`contentDir`（默认 `.`）下每个 `*.md` 是一个页面——`index.md` → `/`，
`components/demo.md` → `/components/demo`；**任意目录下的 `index.md` / `index.html`
一律归一为目录式路由**（`components/index.md` → `/components`，
`en/components/index.md` → `/en/components`，与目录访问 `/components` 前后一致）；
每个 `*.html`（自定义页，跳过 `dist` / `node_modules` / `public` 等目录）同理——
`custom-page.html` → `/custom-page`，正文原样进入
`.docs-content`，可写原生元素与 `<script>`（SPA 换页后重新执行）；
`assets/client.ts` 是可选的高级自定义客户端入口
（自定义时框架仍自动加载包内基线样式与可选 `assets/site.css`，仅客户端 JS 启动编排交给你；
缺省时框架自动加载包内客户端运行时：按需注册 oas-ui 组件、载入
`@oas-ui/theme` token 与包内基线样式、主题切换与壳层交互；侧栏导航由
`@oas-ui/ui/navigation/sidenav` 接管的 `<oas-sidenav>` SSR 直出子树自治）。
站点自定义入口文件必须用**子路径按需导入**（如 `import '@oas-ui/ui/basic/button'`），
禁止全量入口 `import '@oas-ui/ui'`——build 有门禁会拒绝构建。

## 代码块语法速查

写在围栏语言名后面（空格分隔），可组合：

| 语法 | 效果 |
| --- | --- |
| ```` ```ts {1,3-5} ```` | 行高亮（也可行尾 `// [!code highlight]`；独占一行时作用于下一行） |
| ```` ```ts focus={2,4-5} ```` | 行聚焦，聚焦行加底色标注（也可行尾 `// [!code focus]`） |
| ```` ```ts diff ```` | 行首 `+` / `-` 的行渲染增 / 删底色，内容原样保留 |
| ```` ```ts add={1,3} remove={2} ```` | 按行号标增 / 删（也可行尾 `// [!code ++]` / `// [!code --]`，标记被移除） |
| ```` ```ts line-numbers ```` | 显示行号（CSS counter，构建期零 JS；横向滚动时行号列固定可见） |

语言名也可以直接用 `diff`（Shiki diff 语法着色 + 增 / 删底色）。

## 代码组（`::: code-group`）

把多个代码围栏放进 `::: code-group` 容器，渲染为 `oas-tabs` 代码切换组
（组件客户端按需加载，SPA 换页后同样生效）：

````md
::: code-group
```bash [pnpm]
pnpm install
```
```bash [npm]
npm install
```
````

- 围栏 info 末尾的 `[标签]` 作为面板标签（剥离后不会传给代码高亮，meta 增强
  `{1}` / `diff` / `line-numbers` 等照常可用）；无标签的面板回退为规范化语言名
  （如 `sh` → `bash`）。
- 组内只渲染代码围栏；混入的其它内容会被忽略（请只在组内放围栏）。
- 每个面板复用普通代码块的完整能力：Shiki 双主题高亮、行高亮 / 聚焦 / diff、
  行号与复制按钮。

## Markdown 扩展语法

除容器与代码组外，管线还内置三组常用语法：

**脚注**：`[^1]` 引用 + `[^1]: 内容` 定义（文末自动生成脚注列表，同一脚注可
重复引用，返回锚点可跳回引用位）：

```md
正文带脚注[^1]。

[^1]: 脚注内容。
```

**GitHub 式提示块**（blockquote 扩展，渲染为 `oas-alert`）：首行 `[!TYPE]`
标记，可接自定义标题；不匹配标记的普通引用保持原生 `<blockquote>`：

| 标记 | 渲染 | 默认标题 |
| --- | --- | --- |
| `> [!NOTE]` | `oas-alert type="info"` | Note |
| `> [!TIP]` | `oas-alert type="success"` | Tip |
| `> [!IMPORTANT]` | `oas-alert type="warning"` | Important |
| `> [!WARNING]` | `oas-alert type="warning"` | Warning |
| `> [!CAUTION]` | `oas-alert type="error"` | Caution |

```md
> [!NOTE] 自定义标题
> 正文支持 **粗体**、链接等 markdown。
```

**任务列表**：`- [x]` / `- [ ]` 前缀渲染为带禁用 checkbox 的列表项
（`aria-label` 标注已完成 / 未完成，键盘不聚焦；列表去圆点对齐）：

```md
- [x] 已完成事项
- [ ] 待办事项
```

## 无障碍门禁

`pnpm test:a11y`（= 跑 `tests/e2e/a11y-check.spec.ts`，webServer 自动先构建示例站）
用 Playwright chromium + `@axe-core/playwright` 对构建产物做真实浏览器扫描，
作为提交前的无障碍门禁：

- **规则集**：`wcag2a` / `wcag2aa` / `wcag21a` / `wcag21aa` / `wcag22aa`；
- **扫描范围**：
  - **桌面（1280×720）**：`/`、`/guide/getting-started`、`/guide/configuration`、
    `/guide/authoring`、`/guide/deployment`、`/components/demo`、`/custom-page`、`/en`、
    `/en/guide/getting-started`、`/en/guide/configuration`、`/en/guide/authoring`、
    `/en/guide/deployment`、`/en/components/demo`、`/ar` 与未知路由（404 页），每页 light / dark
    （根元素 `dark` 类，与站点主题约定一致）各一遍；另扫 `/components/demo`
    上搜索弹层打开态（light + dark），以及 `/` 上**顶栏导航分组下拉打开态**
    （light + dark，扫描展开后的菜单面板）；
  - **移动端（390×844）**：`/`、4 个中文指南页（`/guide/getting-started`、`/guide/configuration`、
    `/guide/authoring`、`/guide/deployment`）与 `/components/demo` light / dark 各一遍，附带
    **横向溢出门禁**（全页 `scrollWidth` 不得超过视口宽，顶栏拥挤即失败）；并扫描
    移动抽屉打开态（面板 + 遮罩，light）与关闭验证（Esc）；
  - **主题 auto 态**：独立 context（`colorScheme: dark`、不注入 localStorage）验证
    防闪烁脚本首帧自动进入深色后再扫描 `/components/demo`；
- **判定**：任何 violation、横向溢出或 auto 态首帧失败 → exit 1；
  全部通过 → exit 0。输出按页面 × 主题 × 视口列出 id / impact / 描述 / targets，
  并按 impact 汇总。规则忽略必须逐条写进脚本内 `IGNORED_RULES` 并注明原因；
  **当前忽略清单为空（0 忽略）**——侧栏采用 `oas-sidenav` 组件（Light DOM
  链接语义、无 `role="menu"` / `aria-haspopup="menu"` 形态），历史菜单组件
  shadow 内 `aria-label` 与可见文本不一致触发的 `label-content-name-mismatch`
  误报已根除；移动抽屉为
  `oas-drawer`：关闭态面板 `visibility:hidden` 由组件自带，可聚焦项天然不进
  Tab 序，无需站点侧兜底规则；
- **服务器**：脚本用 `node:net` 找空闲端口自起 `oaspress preview`，结束只
  kill 自己启动的进程（绝不按端口杀进程）。

**站点侧已做的无障碍设计**（扫描全部通过的前提）：

- 壳层 landmark 均带可读名称（侧栏 / 目录 / 上下页 / 页脚链接 aria-label
  按 locale 词表），顶栏当前页导航项带 `aria-current="page"`，body 首元素
  为「跳转到正文」skip link（`#docs-main`，键盘聚焦浮现）；顶栏语言 / 主题
  控件均为带 `aria-label` 的 `oas-select`；
- 正文链接除颜色外带下划线（非颜色线索，WCAG 1.4.1）；标题锚点链接默认淡显，
  heading 悬停 / 键盘聚焦（focus-within）浮现，焦点态有可见轮廓；
- **代码块 token 色对比度构建期门禁**：Shiki 主题个别 token 色（参数橙 /
  注释灰等）对代码区背景达不到 AA，构建期按 WCAG 公式校验并自动加深 / 提亮
  （目标 5.6:1，为行高亮 / diff 底色留余量），浅色深色双主题分别处理；
- 行聚焦用「聚焦行加底色」而非「非聚焦行降透明度」（降透明度会等比压低
  文字对比度）；diff 增 / 删底色为半透明叠加（叠在代码区背景上），保留
  视觉提示且不压低 token 色对比度；
- **嵌套提示容器对比度**：容器嵌套渲染出 alert 套 alert 时，内层半透明底色
  叠加外层底色会把文字对比度压到 AA 之下——站点样式把内层 alert 的 box 换成
  「类型色 10% + 页面背景色」的**不透明**等效底色（视觉与顶层一致、不叠加）；
- 顶栏导航分组下拉打开态纳入门禁扫描（展开后的菜单面板 light / dark 各一遍，
  键盘可达性与 `aria-current` 由组件与站点客户端同步逻辑保证）。

## 非目标（M0 不做）

npm 插件包市场与版本化插件（已支持基础生命周期钩子 `plugins`：
transformHead / transformHtml / buildEnd，以及 `markdown.config` 钩子）、
MDX/组件式 markdown 扩展、基于 git 分支自动构建的归档版本
（多版本内容目录与顶栏版本切换已支持，见「多版本文档（versions）」；
历史版本内容由本地目录或外链提供，git 分支自动拉取构建不在当前内置范围）。
这些属于后续里程碑。

## 已知限制（当前实现）

- `<oaspress-demo>` 的开标签与闭标签需各独占一行（内容行不限；行内正文提及该标签不受影响）；
- 版本徽标 ≤768px 隐藏（防顶栏拥挤）；移动端抽屉入口统一为顶栏汉堡钮；
  多版本 `prefix` 段避免与主内容顶层路由重名（如主内容里已有 `v0.9.md` 或
  `v0.9/` 目录时，同名版本路由按版本目录解析优先）；
- 顶栏汉堡钮不再携带 `aria-controls`（多语言 + 移动抽屉架构下 `menu-controls`
  指向的宿主在抽屉打开时面板经 portal 搬空，会被 axe 判 aria-controls 无效）；
  开合状态由 `aria-expanded` 表达；
- 配置热重载若更改了 `host` 监听地址导致原浏览器 URL 不再可达，请按终端打印的最新访问地址打开（端口不变且改向通配地址 `0.0.0.0` 时原地址仍可直接访问）；
- dev 搜索索引在启动时后台构建（秒级窗口期，就绪前弹层给「准备中」提示并允许
  重试）；搜索入口的快捷键标注按根元素 `data-platform` 呈现（macOS 显示 ⌘K），
  由站点客户端启动时检测；
- 搜索摘要高亮按精确 `<mark>` 标记切分：若页面正文本身包含字面 `<mark>` 文本
  且恰好出现在搜索摘要里，会被当作高亮标记渲染（仅外观差异，无安全影响）；
- 容器解析为标准 markdown-it block 容器插件（token 流）：**代码围栏内的 `:::`
  原样保留**、不会当作容器标记；嵌套按栈配对（闭标记冒号数 ≥ 当前最内层开标记冒号数即闭合最内层；内外层同写 3 个冒号也能正常嵌套，外层写更多冒号如 `::::` 套 `:::` 同样支持）；
  未闭合容器在所属块结束 / 文末优雅闭合（不吞后续文档）；未知容器名与孤立的
  `:::` 按普通文本保留；
- 多语言：前缀 locale 的 sidebar 若缺省回退顶层配置（链接加前缀后指向该语言，
  未翻译的页面会是失效链接），建议每个 locale 显式配置自己的 sidebar；
  **构建期死链检查默认会在 `build` 时拦截这类失效链接**（确需保留回退可用
  `ignoreDeadLinks` 豁免，见「配置字段」）；
  当前路由无对应翻译页时，语言切换落到目标语言首页；
  框架内置界面词表跟随组件库 `@oas-ui/i18n` 支持 17 个语种（zh-CN、zh-Hant、en、
  ja、ko、de、fr、es、pt、pt-BR、ru、ar、hi、th、uk、he、fa；部分词条与组件库
  同名语义词条精确复用），未覆盖语言回落英文（可用 locale 的 `ui` 覆写），
  内容文案由站点自行负责；
- 构建产物资源为页面相对路径，页面间路由为站点根绝对路径——通过 `oaspress preview`
  或任意静态服务器访问；`file://` 直接双击打开时静态 HTML 可见，但组件脚本与路由跳转
  需要一个 http 服务（浏览器对 file:// 下 module script 的 CORS 限制）；
- dev 模式首帧样式由 `/docs.css` 合成承担（主题 token → 可选的 fallback / skins /
  glass 皮肤样式（theme 包提供该子路径导出则拼入，缺省跳过）→ 包内基线样式 →
  可选站点 `assets/site.css`），与 build 的 stylesheet 产物同顺序同内容。
- 页面级模块脚本的 src 改写按正文确切文本匹配：正文文档片段展示原始写法时，
  引号需写成 `&quot;` 实体，否则会和真实标签一起被改写为产物路径。

## 许可

MIT 或 Apache-2.0 双许可（任选其一，与 `oas-ui` 一致），见 `LICENSE`、`LICENSE-MIT`、`LICENSE-APACHE`。
