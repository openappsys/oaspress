# 更新日志

本文件记录 `oaspress` 的版本变更，遵循语义化版本。

## [未发布]

### 变更

- **文档**：en/ar 站内链接补 locale 前缀（点击不再跳默认语言页）；官方插件清单全部对齐四个包（插件开发指南 / 图表与数学 / CONTRIBUTING / 包 README）；部署文档结构化日志条目补 stdout/stderr 通道口径；包 README 插件章节合并去重、许可节归位、失效引用清理；RELEASE_NOTES 刷新至 v0.1.3。
- **修复**：`plainExcerpt` 完整源 frontmatter 判定放宽——键值行前的 YAML 注释不再阻断剥离。

## [0.1.3] - 2027-01-01

### 新增

- **内置博客体系（`blog` 配置，v0.1.3）**：`posts` 目录约定的文章 / 列表分页 / 标签归档 / RSS 2.0——`blog: {}` 即开启（未配置 = 关闭，`posts/` 目录按普通页面路由，行为不变）；frontmatter `date` 必填（缺失构建报错定位文件）、`draft` 在 build / serve 全链排除（dev 渲染 + 徽标 + noindex）、`tags` 去重保序、`slug` 覆写；路由 `/{dir}/{slug}`、`/{dir}/page/{n}`、`/{dir}/tags/{tag}`（Unicode 标签百分号编码）；文章页自动渲染标题 h1 + 日期 / 标签 meta 块 + 日期序上下页；RSS 2.0 按 locale 产出（`/rss.xml`、`/{locale}/rss.xml`，摘要制 item、全转义、默认 20 篇；需配置 `siteUrl`，缺省跳过并告警），配置 siteUrl 时全站 head 自动注入 feed autodiscovery；多语言正交（每 locale 独立列表 / 标签 / feed，无空壳路由）；列表 / 标签页不进 llms，分页页不进 sitemap；合成路由与既有页面冲突构建期报错；serve / build 同一渲染核（`createSiteRenderer` 单实现），dev 独立 Vite 管线但共享 collector / 公共函数（三态输出语义一致）。
- **`oaspress serve` 可观测性与运维面（v0.1.3）**：`/healthz` 健康检查端点（200 JSON：版本 / uptime / 代际 / 最近一次刷新状态，不随 base 偏移，K8s 双探针口径）；结构化日志 `--log-format json`（env `OASPRESS_LOG_FORMAT` 同义）——单行 JSON + 请求访问日志（method / path / status / durationMs），`/healthz` 探针不入访问日志防刷屏；站点自定义 500 页（contentDir 根 `500.md` 约定，serve 兜底链优先用、构建落盘 `500.html`，缺省回内置自包含页）；staging 目录改在途流引用计数删除（替代固定 2.5s 窗口，慢客户端跨重建读取不再截断，60s 强制上限防泄漏）。
- **md 内联 module script 构建期打包**：markdown 正文直接写 `<script type="module">`（可 import 依赖）→ 构建期 Vite 打包为外链 hash 产物（CSP `script-src 'self'` 兼容），依赖走全量导入门禁（禁 `@oas-ui/ui` barrel，报错定位页面）；抽取护栏——classic 内联不碰、代码围栏 / 缩进代码 / 行内代码 / `<pre>` / HTML 注释 / frontmatter 不误认（CommonMark 口径行内代码配对，与 markdown-it 渲染语义对拍常驻测试）、带 `src` 的 module script 交页面脚本管线改写、引号感知、未闭合原样放回；SPA 换页重执行 / dev 热更语义与既有页面脚本一致（dev 落 `node_modules/.oaspress-inline` 真实文件走 Vite 全管线 + `?v=` 内容指纹，与 `*-page.ts` 服务形态同构）；500.md 错误页同口径过本管线；`structuralSignature` 纳入内容指纹。

### 变更

- **`<oaspress-demo>` 示例块整体移除（含内核实现/文档/测试；组件库演示场景由站点自行用 `::: code-group` + 页面脚本实现）**：同步删除上一批抽离的官方插件包与发布清单条目、示例站插件接入与演示页、相关单测与 e2e，并移除图片预览守卫中的示例容器判断。
- **定位收敛**：定位为面向内容站（文档 / 博客 / API 参考）的框架无关内容站框架，支持 `build` 静态产出与 `serve` 按需 SSR 双模；博客体系已内置，OpenAPI 接口文档生成列入后续路线图。

## [0.1.2] - 2026-12-31

### 新增

- **`oaspress serve` 生产级按需 SSR 部署**：单渲染核双驱动——`createSiteRenderer` / `renderRoute` 进公共 API（build 全量驱动与 serve 按需驱动共用同一渲染管线，永不漂移）；页面请求逐请求新鲜渲染（含插件 head / html 钩子）+ 200 页 LRU 缓存、未知路由渲染 404 页；内容监听（contentDir + versions 本地版本目录递归）防抖 200ms → **A/B staging 原子切换**（资产 / pagefind / 页面快照 / SEO 全量自包含 staging，秒级上线，刷新失败保留旧版继续服务；staging 落系统临时目录按进程隔离，**绝不写 outDir**）；部署口径：HTML `no-cache`、`/assets/*` immutable 长缓存、`/pagefind/*` 短缓存，SIGINT / SIGTERM 优雅退出；serve 全站 e2e 覆盖（初始上线 / no-cache / assets immutable / 内容热更新 / 404 / llms）。
- **插件工厂选项**：`mermaid({ theme, autoDark, className })` 与 `katex({ macros, strict, trust })`——mermaid 主题透传 `mermaid.initialize`（缺省 `default`）、暗色跟随可关（`autoDark: false` 固定主题不重渲染，缺省开）、占位 div 附加类名；选项在构建期写进占位 div data 属性（`data-mermaid-theme` / `data-mermaid-auto-dark`）传给客户端脚本（框架 `clientScripts` 无参契约不变）。katex 三选项原生直通 katex 渲染（宏定义 / 严格模式 / 信任指令）。两工厂选项均带运行时校验（类型不符 / 未知键构建启动期抛错定位）。
- **官方插件包 `oaspress-plugin-d2`**（文本制图）：构建期 SSR 出 SVG（亮暗双份随站点主题切换，含图页零客户端 JS 增量）——与 mermaid 客户端按需形成第二种形态；依赖 d2（MPL-2.0，NOTICE 随包分发，未修改其源码）；语法错降级为错误块不中断构建；围栏行 `alt="…"` 注入 `<title>` + `role="img"` 同无障碍口径。
- **「编写你的第一个插件」指南页**（/guide/plugin-author，zh/en/ar）：契约八钩子两张表、五分钟最小插件、npm 包化四模式（clientScripts / pageHead(env) / publicAssets / markdownIt 透传）、作者须知（moduleResolution 坑、暗色约定、alt 约定、许可注意）。
- **官方插件包 `oaspress-plugin-chart`**（数据图表，纯语法适配层）：```chart 围栏写 oas-chart 组件方言 JSON（`type` / `data` / `options`），构建期输出 `<oas-chart>` 元素——插件零客户端代码、零第三方引擎，图表由站点 `@oas-ui/ui`（>=2.7.3）的自研 SVG 组件渲染（token 主题亮暗热跟随、内建 ARIA 可及名与空态，SPA 插入即升级，无图页面零请求）；围栏行 `alt="…"` 进 `aria-label` 同无障碍口径；`options.label: true` 一键开启常驻数据标签（默认关闭：坐标刻度读数不上屏数字）；坏 JSON 降级错误块不炸页。

### 修复

- **修复 SPA 导航后插件图表不渲染**：框架换页后派发 `oaspress:navigate` 事件（写进插件作者指南契约），mermaid 客户端监听并幂等初始化新占位（chart 为 `<oas-chart>` 元素适配层，SPA 插入即由 oas-ui 组件体系自动升级，无需 navigate 处理）；新增 e2e 回归（真实点击导航断言渲染）。
- 修复全新克隆下 `pnpm dev` 与 CI node-compat 作业缺官方插件包构建导致 `oaspress-plugin-*` 入口解析失败——CI 与发布通道的构建清单改为全量 workspace 构建（`pnpm --filter "./packages/*"`），新增官方插件不再需要手动同步清单。

## [0.1.1] - 2026-12-31

### 新增

- **plugins 统一扩展机制（`OaspressPlugin` 唯一契约）**：内容能力钩子（`markdownIt` / `clientScripts` / `head` / `pageHead(env)` / `publicAssets`）与生命周期钩子（`transformHead` / `transformHtml` / `buildEnd`）同一数组同一契约，npm 包契约对象与站点内联对象混排均可，一行接入（`plugins: [mermaid(), katex()]`）；执行顺序：内置规则 → 站点 `markdown.config` → plugins，head 次序「配置级 head → 插件静态 head → 插件按需 head（pageHead）→ 插件 transformHead → frontmatter head」。
- **官方插件包 `oaspress-plugin-mermaid` / `oaspress-plugin-katex`**（workspace 包，随框架同仓同版本线，peer 要求 `oaspress >=0.1.1`）：Mermaid 图表（客户端按需渲染，暗色跟随，围栏行 `alt="…"` 约定注入 svg 可及名）与 KaTeX 公式（纯 SSR 零客户端 JS，公式页按需加载 CSS）——指南页 `/guide/diagrams-math`（zh/en/ar）自身即活 demo，用户装一个包加一行配置即得同等能力。
- **「5 分钟换肤」快速指南**（`/guide/theming`，zh/en/ar 三语）：devtools 即时预览 → `assets/site.css` 覆写 → 全站几何 → 双主题分支写法，token 事实全部源码核实。

### Changed（依赖）

- 构建与运行时依赖升级：katex `^0.16` → `^0.19.4`（跨大版本，SSR 渲染与资产管线全量验证）、markdown-it `15.2.1` → `^15.2.2`、markdown-it-footnote `^4.1.0` → `^4.2.0`、shiki `4.8.2` → `^4.8.3`（含 `@shikijs/transformers`）、vite `8.4.5` → `^8.4.6`、`@types/node` `^26.0.0` → `^26.6.12`。

### 破坏性变更（0.x 线不承诺稳定，TS 用户改 import 即可）

- 扩展类型统一：`DocsPlugin` / `DocsPluginContext` / `DocsPluginBuildEndContext` 更名并入 `OaspressPlugin` / `OaspressPluginContext` / `OaspressPluginBuildEndContext`。

### 改进

- **示例块预览区不再干预内容布局**：基线样式移除「预览区每个直接子元素强制 `display: block` + 大内距」的旧规则，改为容器统一提供内距（`.demo-body` padding）、子元素保持自然 display——并排 / 行内布局交还作者，自带布局容器的 demo 不再需要多包一层绕行 div。视觉回归说明：示例块 chrome（标题栏 / 源码面板 / 页签）样式不变，仅预览区内多个块级子元素由纵向堆叠变为按自身 display 自然排布（原依赖纵向堆叠的既有 demo 观感可能变化）；内联 `<script>` 收进容器后仍保持 UA `display: none`（设为 block 会漏出源码文本）。

### 修复

- demo 块开标签与内联 script 正则引号感知（`title="…<use> 引用"` 不再截断）；dead-links 与 page-scripts 同款截断同法修复。
- `@oas-ui/*` 四个 peer 下限统一 `>=2.7.3`（只在 2.7.3 实测，未验证版本不声称可用）。

### 文档

- README 与 getting-started 三语：init 脚手架并列 `pnpm dlx` 与 `pnpm i -g` 两种姿势（CLI 运行期依赖 peer，pnpm 全局自动补装）；og-image 转 JPEG q85（343.8KB → 57KB）；roadmap 补两项方向与发版节奏承诺。
- `.gitattributes` 锁定 CNAME 逐字节形态（修 Windows runner 检出 CRLF 导致的 CI 红）。

## [0.1.0]

首个公开初始版本。

### 新增

- **核心与构建**：`oaspress dev` / `build` / `preview` CLI（`--config` / `--port` / `--host` 可调）；`init` 非交互项目脚手架（可在 CI 中直接使用）；文件路由（`.md` 页面与 `.html` 自定义页同一套路由、侧栏与上下页推导）；代码围栏构建期 Shiki 高亮（浅色 / 暗色双主题静态 HTML，行高亮 / 行聚焦 / diff 标记 / 行号可组合，顶部语言标签与复制按钮）；Pagefind 构建期静态搜索与 dev 站内实时搜索（多语言站点按每页 `html lang` 分语言检索，结果摘要关键词 `<mark>` 高亮走白名单净化）；SPA 路由（链接预取 + 同文档 View Transitions 过渡 + head SEO 元信息同步）与内容原地热更新（保留滚动位置与焦点）；配置热重载（支持函数式配置文件，写坏配置保留旧服务继续运行）。
- **写作与配置**：YAML frontmatter 页面元信息（多行 / 嵌套值，页面级 `head` / `prev` / `next` / `outline` / `sidebar` / `titleTemplate` / `editLink` / `lastUpdated` 等字段）；`layout: home` 首页布局（hero 与 features）；内置默认基线样式与客户端运行时（包内子路径导出 `oaspress/client` 与 `oaspress/styles.css`，站点零客户端文件起步）；`:::` 容器插件化与 `markdown.config` 自定义 markdown-it 钩子；脚注、`::: code-group` 代码组、GitHub 风格提示块、任务列表；正文图片点击预览、示例容器源码查看、标题锚点链接与页内目录；构建期默认死链检查与 `ignoreDeadLinks` 豁免；`base` 子路径部署前缀；品牌图标 `logo` 配置（两种骨架的品牌区升级为「图标 + 站点标题」，未配置时行为不变）；页面级脚本 `src` 改写升级为标签边界感知（只改写真实 `<script>` 开标签内属性并保留引号样式，围栏 / 行内代码 / HTML 注释 / 转义展示文本一律不动，文档中展示原始写法不再需要 `&quot;` 转义技巧）；`<oaspress-demo>` 示例块开闭标签支持三种形态（各自独占一行 / 同行成对 / 跨行混排，行内代码与代码围栏中的标签提及不误认）；`flatHtml` 扁平 HTML 产物可选开关（开启后 `build` 为每个路由在目录式 `index.html` 之外额外写一份 `<route>.html` 物理路径，默认关闭、产物布局一字不变）；markdown 标题行尾 `{#custom-id}` 自定义锚点（剥壳后直接用该 id 不再自动 slug，页内重复沿用 `-1` / `-2` 去重后缀，正文其他花括号内容不受影响）；表格表头单元格统一输出 `scope="col"`（简单表格读屏列语义增强，已有 `scope` 属性不覆盖）。
- **壳层与国际化**：`oas-ui` Web Components 壳层（顶栏 / 侧栏 / 页内目录 / 面包屑 / 返回顶部 / 移动抽屉等）；通栏顶栏与通高侧栏双骨架布局（间距与连接线可配置）；主题三态切换（跟随系统 / 浅色 / 深色，下拉与图标双控件外观，`switchTrigger` 可选点击 / 悬停展开）；顶栏语言切换；内置 17 种语言界面词表（复用 `@oas-ui/i18n`，支持 `locale.ui` 覆写）；RTL 布局支持（ar / he / fa 自动右到左，示例站含阿拉伯语 `/ar` 示例页）；窄屏（≤768px）社交链接自动隐藏。
- **多版本与扩展**：`versions` 多版本文档（本地目录版本与外链版本共存、语言与版本正交路由、顶栏版本切换下拉、版本上下文侧栏 / 上下页 / 面包屑闭环、sitemap / canonical 版本覆盖、llms 产出聚焦主版本）；`plugins` 生命周期钩子（`transformHead` / `transformHtml` / `buildEnd`）。
- **SEO 与发现性 / 可访问性**：每页 canonical、Open Graph、Twitter card、JSON-LD、多语言 hreflang；`sitemap.xml`、`robots.txt`、`llms.txt` / `llms-full.txt` 与每页 `.md` 镜像；404 页与 noindex；默认无障碍门禁与键盘可达（跳转正文 skip link、landmark 可读名称）。
- **工程与质量**：Node 引擎范围 `^22.18.0 || ^24.0.0 || >=26.0.0`；Vitest 纯函数单测层与 Playwright Test 标准 runner 驱动的 e2e 测试（全部 e2e 套件位于 `tests/e2e/` 标准 runner：workers 并行、CI 失败重试、list / HTML 报告，webServer 自动「构建示例站 + preview」；单套运行用 `pnpm test:e2e -- tests/e2e/<name>` 或对应 `test:*` 细分脚本）；Chromium / Firefox 跨浏览器冒烟；GitHub Actions 多平台 CI（Ubuntu / Windows、Firefox 冒烟、Node 22 / 24 兼容矩阵）。

### 文档

- 文档站重构：README 重写为中英双语对照；新增站内搜索、多语言与 RTL、无障碍、路线图四个指南页（中文、英文、阿拉伯语三语齐备）；补齐阿拉伯语快速开始 / 配置参考 / 页面编写 / 构建与部署四个基页，阿语站指南九页完整；路线图页已知限制随实现消减同步更新（三语）。

### 修复与改进（首个版本发布前的完善批次）

- **壳层**：未配置内容侧栏（`sidebar: []`）的站点不再渲染幽灵侧栏列与空抽屉入口；顶栏 / 抽屉按站点级侧栏存在性门控，SPA 换页壳层不重建不丢入口。
- **CLI 与 dev 健壮性**：`preview` 缺省仅绑 `127.0.0.1`（与文档「仅本机」口径对齐，显式 `host` / `--host` 仍可放宽）；端口占用与非法监听地址输出友好中文报错并以非零码退出（不再裸栈崩）；dev 配置热重载把 `host` 写坏时回滚保留旧服务继续运行（兑现「失败保留旧服务」承诺）；修复 dev 启动失败后进程因 Pagefind 子进程挂住不退出。
- **配置校验**：`normalizeUserConfig` 新增轻量字段类型校验，`title: 123` 这类类型错报「配置文件路径 + 字段 + 期望 / 收到类型」四要素，dev 热重载写坏走既有保留旧服务路径。
- **搜索产物**：pagefind 静态索引删去 7 个运行时未引用的 UI 变体文件（每站点索引产物约 435KB → 按需，核心搜索功能零变化）。
- **死链检查**：支持未加引号的裸值 `href`；Windows 平台对大小写不敏感命中追加精确复核（防大小写敏感部署平台 404）。
- **无障碍**：搜索空态区挂 `aria-live="polite"`；示例块「查看源码」开关补 `aria-expanded` / `aria-controls` 两态同步。
- **工程**：`devEngines.runtime` 声明 Node 范围（npm 侧出范围给出清晰报错）；e2e pack 冒烟对包管理器环境错误显式跳过并说明原因；`@oas-ui/*` 依赖使用 npm 正式版本 2.7.3（peer 保持 `>=2.7.0`），CI / release 单仓 fresh checkout 即装即用。
- **CLI**：新增 `--version` / `-v`；未知命令与未知选项（含带值选项缺值、多余位置参数）直接报错并指引 `--help`（不再静默忽略打错的选项）；`shellLayout` / `switchTrigger` / `langSwitch` / `themeSwitch` / `dir` 非法枚举值聚合为一条告警并回退缺省（不再静默）；配置加载与校验错误的 rethrow 补 `cause` 链保留原始栈。
- **无障碍修正**：示例块「查看源码」开关不挂 `aria-controls`——开关与源码容器分属不同 shadow 树，跨树 IDREF 阅读器不可解析（axe `aria-valid-attr-value`），WAI-APG disclosure 模式该属性本就可选；保留 `aria-expanded` 两态同步。

[0.1.0]: https://github.com/openappsys/oaspress/releases/tag/v0.1.0
