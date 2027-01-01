/** 站点配置与页面数据的公共类型。 */

import type { MarkdownIt } from 'markdown-it'

/** 顶部导航项。`link` 与 `items` 二选一：给 `items`（非空数组）时渲染为分组下拉，`link` 忽略；子项沿用 text/link（子项 link 必填，外链 http(s) 自动新窗口打开）。 */
export interface NavItem {
  text: string
  link?: string
  /** 分组子项（一层）：非空数组时该项渲染为下拉分组。 */
  items?: NavItem[]
}

/** 侧栏分组内的页面链接。 */
export interface SidebarLink {
  text: string
  link: string
  /** 可选：内置图标名（走 @oas-ui/icons 注册表）。构建期内联为子链接前导 SVG，未注册的名字静默省略。 */
  icon?: string
}

/** 侧栏分组。 */
export interface SidebarGroup {
  text: string
  items: SidebarLink[]
  /** 可选：内置图标名（走 @oas-ui/icons 注册表）。构建期内联为分组按钮前导 SVG，未注册的名字静默省略。 */
  icon?: string
}

/**
 * 语言配置。`locales` 的 key 是 URL 前缀段：`root` = 默认语言（无前缀，
 * 内容取 contentDir 顶层）；其余 key（如 `en`）对应 `/<key>/...` 路由，
 * 内容取 contentDir 下同名目录。每个 locale 可覆盖站点级字段，缺省回退顶层。
 */
export interface LocaleOption {
  /** 语言切换控件里显示的名称（如「简体中文」/「English」）。 */
  label: string
  /** 页面 html lang（如 'zh-CN' / 'en'；root 缺省回退顶层 lang，前缀 locale 缺省取 key）。 */
  lang?: string
  /**
   * 文字方向（页面 html dir）。显式声明优先；缺省按该 locale 的 lang 推导
   * （ar / he / fa / ur 等 RTL 语言 → rtl，其余 ltr）。root 缺省先回退顶层 dir。
   */
  dir?: 'ltr' | 'rtl'
  /** 覆盖站点标题（页面 title 后缀 / 顶栏标题）。 */
  title?: string
  /** 覆盖默认描述（页面无 frontmatter description 时回退）。 */
  description?: string
  /** 覆盖顶部导航（链接写相对路由即自动加该 locale 前缀）。 */
  nav?: NavItem[]
  /** 覆盖侧栏（决定该语言内的页面顺序、上下页与 llms 分组）。 */
  sidebar?: SidebarGroup[]
  /** 覆盖页脚。 */
  footer?: string | FooterConfig
  /**
   * 界面文案覆写：内置词表（按 locale.lang 提供组件库支持的 17 个语种，
   * 未覆盖语言回落英文）为底，此处给出的键逐个覆盖；缺失键回退内置值。
   * 值支持 `{query}` 等占位符（见 UiStrings 字段说明）。404 页等壳层同样
   * 生效（用 root locale 的 ui）。
   */
  ui?: Partial<UiStrings>
}

/**
 * 壳层与产出物里框架自带的界面文案词表（公开类型，供 `LocaleOption.ui` 覆写）。
 * 内置词表跟随组件库 `@oas-ui/i18n` 支持 17 个语种（zh-CN、zh-Hant、en、ja、ko、
 * de、fr、es、pt、pt-BR、ru、ar、hi、th、uk、he、fa；部分界面词条与组件库同名
 * 语义词条精确复用），未覆盖语言回落英文。
 */
export interface UiStrings {
  /** 右栏目录标题。 */
  tocHeading: string
  /** 上一页 / 下一页标签。 */
  pagerPrev: string
  pagerNext: string
  /** 顶栏主题三态控件：aria-label 与三个选项文案。 */
  themeLabel: string
  themeAuto: string
  themeLight: string
  themeDark: string
  /** 版本徽标为链接时的 aria-label 后缀（完整 aria-label = `{版本号} · {此文案}`）。 */
  versionRelease: string
  /** 标题锚点链接的 aria-label（链接到本节）。 */
  headingAnchorLabel: string
  /** 回到顶部 tooltip。 */
  backTop: string
  /** 404 页标题 / 正文 / 返回首页。 */
  notFoundTitle: string
  notFoundText: string
  backHome: string
  /** 面包屑根节点与 aria-label。 */
  home: string
  breadcrumbLabel: string
  /** 页脚链接 aria-label。 */
  footerLinksLabel: string
  /** 跳转到正文 skip link 可见文案。 */
  skipToContent: string
  /** 左侧栏 aside aria-label（站点导航）。 */
  sidebarNavLabel: string
  /** 上一页 / 下一页 nav aria-label。 */
  pagerNavLabel: string
  /** 代码块复制按钮（初始文案与 aria-label）。 */
  copy: string
  copyCodeLabel: string
  /** 语言切换控件 aria-label。 */
  langSwitchLabel: string
  /** 顶栏搜索入口可见文案与 aria-label。 */
  searchLabel: string
  searchTooltip: string
  /**
   * 搜索弹层空态文案：初始提示 / 无结果（含 `{query}` 占位符，客户端替换为
   * 当前搜索词）/ 索引准备中（dev 后台建索引时）/ 加载失败。
   */
  searchPrompt: string
  searchNoResults: string
  searchPreparing: string
  searchUnavailable: string
  searchLoadFailed: string
  /** llms 产出里「不在 sidebar 的页面」分组名。 */
  otherGroup: string
  /** 「编辑此页」链接可见文案（`editLink.text` 未配置时的默认文案）。 */
  editLink: string
  /** 「最后更新」标签可见文案（`lastUpdated: true` 时显示在时间前）。 */
  lastUpdated: string
  /** 任务列表已完成 checkbox 的读屏 aria-label。 */
  taskCompletedLabel: string
  /** 任务列表未完成 checkbox 的读屏 aria-label。 */
  taskIncompleteLabel: string
}

/** 页脚链接。 */
export interface FooterLink {
  text: string
  link: string
}

/** 页脚配置（`footer` 也可直接给字符串，等价于只设 text）。 */
export interface FooterConfig {
  text?: string
  links?: FooterLink[]
}

  /** llms 产出配置：`true` / 省略 = 开启（站点 title/description 作头部）；`false` = 关闭；对象可覆盖头部文案。 */
export interface LlmsOptions {
  /** llms.txt / llms-full.txt 头部标题（缺省用站点 title）。 */
  title?: string
  /** llms.txt / llms-full.txt 头部描述（缺省用站点 description）。 */
  description?: string
}

/**
 * 页面边距与栏间距自定义（`DocsConfig.spacing`）：整体左右页边距、整体版心最大宽度、
 * 正文左右侧间距与侧栏 / 目录列宽。各键均为 CSS 长度字符串（如 `'24px'`、`'2rem'`、
 * `'5%'`），写法须为「数字 + 单位」（`px` / `rem` / `em` / `%` / `vw`）；非法值构建期
 * 忽略并告警。未配置的键保持各骨架原有默认几何。站点级配置，不按语言分别覆写；
 * 两种 `shellLayout` 骨架均适用（移动端同样生效）。
 */
export interface DocsSpacing {
  /**
   * 整体左右页边距（壳层左右内距；顶栏内行同步跟随以保持对齐），映射 CSS 变量
   * `--docs-page-gutter`。默认桌面 `24px`、移动 `16px`（移动端顶栏行起侧取一半）。
   */
  pageMargin?: string
  /**
   * 整体版心最大宽度，映射 CSS 变量 `--docs-layout-max-width`：设置后两种骨架的
   * 版心 `max-width` 都取它，宽屏下版心外的左右剩余留白自动均分。未设置时沿用
   * 各骨架默认：`'topbar'` 1280px、`'sidebar-first'` 1440px。
   */
  maxWidth?: string
  /**
   * 正文左侧边距（左栏分隔线到正文左缘），映射 CSS 变量 `--docs-sidebar-main-gap`。
   * 默认 `'topbar'` 下 `28px`、`'sidebar-first'` 下 `24px`；顶栏内行左内距同步跟随，
   * 顶栏对齐不被破坏。
   */
  sidebarMainGap?: string
  /**
   * 正文右侧边距（正文右缘到右目录左缘），映射 CSS 变量 `--docs-main-toc-gap`。
   * 默认 `28px`；右顶栏 trailing 右缘仍与目录右缘对齐。
   */
  mainTocGap?: string
  /** 侧栏列宽，映射 CSS 变量 `--docs-sidebar-width`，默认 `244px`。 */
  sidebarWidth?: string
  /** 右目录列宽，映射 CSS 变量 `--docs-toc-width`，默认 `220px`。 */
  tocWidth?: string
}

/**
 * 额外 head 标签（站点级 `head` 配置或页级 frontmatter `head`）：
 * 元组 `[tag, attrs?, content?]`。
 * - `tag` 仅允许 `meta` / `link` / `style` / `script`（其它标签忽略）；
 * - `attrs` 属性名须匹配 `/^[a-zA-Z_:][a-zA-Z0-9_:.-]*$/`（防注入），值一律转字符串转义输出；
 * - `content`：`script` 内容转义 `<` 防 `</script>` 逃逸；`style` 拒绝 `</style`；
 *   其它标签按文本转义输出。
 *
 * SPA 安全规则：`script` 标签仅在页面**首次直接加载**时执行——站点级 script
 * （如统计脚本）SPA 换页绝不重复注入/执行；页级 script 同样只在直接打开该页时
 * 执行一次。非 script 标签（meta / link / style）随 SPA 换页同步为新页内容。
 */
export type HeadTag = [tag: string, attrs?: Record<string, string | number | boolean>, content?: string]

/**
 * 页级上下页覆写（frontmatter `prev` / `next`），三种形态：
 * - `false`：隐藏该方向（渲染为空）；
 * - 非空字符串：作为该方向的**链接地址**（默认侧栏顺序推导的文案保留；原方向
 *   没有页面时以该字符串同时作为文案与链接）；
 * - 对象 `{ text?, link? }`：逐字段覆盖（未给的字段沿用默认推导值）。
 */
export type PagerOverride = false | string | { text?: string; link?: string }

/** Hero 主标题上方/下方的品牌小标题。 */
export interface HeroAction {
  /** 按钮文案。 */
  text: string
  /** 链接（站内路由走 SPA，外链 http(s) 自动新窗口）。 */
  link: string
  /** 外观：`'brand'`（默认，主色填充）/ `'alt'`（次级描边）。 */
  theme?: 'brand' | 'alt'
}

/** 首页 Hero 区配置（frontmatter `layout: home` 时渲染在正文之前）。 */
export interface HeroConfig {
  /** 品牌小标题（主标题上方的小字，主色）。 */
  name?: string
  /**
   * Hero 主标题（渲染为页面唯一的 `<h1>`）。缺省回退 `hero.name`，
   * 再回退页面标题；`layout: home` 页正文无需再写一级标题。
   */
  text?: string
  /** 副标题（柔和色段落）。 */
  tagline?: string
  /** 可选配图（`<img src>` 原样转义输出；站内路径或完整 URL 均可）。 */
  image?: string
  /** 行动按钮组。 */
  actions?: HeroAction[]
}

/** 首页特性卡片（`features` 数组项）。 */
export interface FeatureItem {
  /** 卡片标题（必填；带 `link` 时整卡成为链接覆盖区）。 */
  title: string
  /** 卡片描述段落（可选）。 */
  details?: string
  /** 前导图标：emoji 或短字符（可选，纯文本转义输出）。 */
  icon?: string
  /** 卡片链接（可选，站内路由走 SPA；外链自动新窗口）。 */
  link?: string
  /** 链接指示文案（可选，缺省不渲染；标题链接已明确时无需再写）。 */
  linkText?: string
}

/** 顶栏社交链接（`socialLinks` 数组项）。 */
export interface SocialLink {
  /**
   * 内置图标名：`'github' | 'gitlab' | 'x' | 'discord'`（原创简洁几何 SVG）；
   * 缺省或未命中内置键时渲染文字链接。
   */
  icon?: string
  /** 链接文案（icon 缺省时显示；也作为 title）。 */
  text: string
  /** 链接地址（一律新窗口打开）。 */
  link: string
  /** 无障碍可读名称（缺省取 `text`）。 */
  label?: string
}

/** 「编辑此页」链接配置。 */
export interface EditLinkConfig {
  /**
   * 链接模板：完整 http(s) URL 或站内相对地址；`:path` 与 `{path}` 占位符都会被
   * 替换为**相对配置文件目录**的 POSIX 源文件路径（URL 编码，如 `guide/x.md`）。
   */
  pattern: string
  /** 链接可见文案（缺省用内置词表 editLink）。 */
  text?: string
}

/**
 * 页面 frontmatter（markdown / 自定义 HTML 页头部 `---` 块）。真 YAML 解析；
 * 未知键忽略；类型不符的字段按白名单规则忽略或回退默认（详见各字段说明）。
 */
export interface Frontmatter {
  /** 页面标题（`<title>` 与 og:title；缺省取正文首个 h1，再回退路由）。 */
  title?: string
  /** 页面描述（meta description / og:description；缺省回退站点描述）。 */
  description?: string
  /** 发布日期（blog 文章必填；ISO 日期字符串或 YAML date，构建期校验）。 */
  date?: string | Date
  /** 草稿：build / serve 排除（页面 / 列表 / feed / sitemap / llms）；dev 照常渲染 + 徽标 + noindex。 */
  draft?: boolean
  /** 标签（blog 文章；构建期去重保序）。 */
  tags?: string[]
  /** 路由 slug 覆写（blog 文章；缺省取文件名去扩展名）。 */
  slug?: string
  /**
   * 标题模板：`false` 或 `''` = 只显示页面标题；含 `%s` 的字符串 = `%s` 替换为
   * 页面标题；不含 `%s` 的非空字符串 = 完整自定义标题；缺省 = 页面级 > 配置级 >
   * 默认 `页面标题 · 站点标题`。页级优先于配置级。
   */
  titleTemplate?: string | false
  /** 额外 head 标签（仅本页；script 仅首次直接加载时执行，见 `HeadTag`）。 */
  head?: HeadTag[]
  /** 上页覆写（见 `PagerOverride`）。 */
  prev?: PagerOverride
  /** 下页覆写（见 `PagerOverride`）。 */
  next?: PagerOverride
  /**
   * 右侧目录控制：`false` = 隐藏目录；数字 = 只收录该层级标题；
   * `[min, max]` = 收录层级范围（越界标题忽略，空结果同样隐藏目录）。
   */
  outline?: boolean | number | [number, number]
  /** `false` = 隐藏本页左侧栏（仅本页生效，SPA 换页自动恢复）。 */
  sidebar?: boolean
  /** `false` = 隐藏本页页脚（仅本页生效，SPA 换页自动恢复）。 */
  footer?: boolean
  /** `'home'` = 首页布局：隐藏面包屑 / 上下页 / 目录，渲染 `hero` 与 `features`。 */
  layout?: 'doc' | 'home'
  /** Hero 区配置（`layout: home` 时生效）。 */
  hero?: HeroConfig
  /** 特性卡片网格（`layout: home` 时生效）。 */
  features?: FeatureItem[]
}

/**
 * markdown 管线基础选项（`markdown.options`）：底层 markdown-it 实例的两个
 * 基础开关。缺省均为 `true`（与历史版本行为一致）。
 */
export interface MarkdownPipelineOptions {
  /** 允许正文直接写 HTML 标签（markdown-it `html` 选项），默认 `true`。 */
  html?: boolean
  /** 自动识别正文中的裸链接 URL（markdown-it `linkify` 选项），默认 `true`。 */
  linkify?: boolean
}

/**
 * markdown 管线扩展（`DocsConfig.markdown`）：覆盖底层 markdown-it 基础开关，
 * 或注册自定义 markdown-it 插件 / 规则。框架内置的全部规则（表格滚动容器、
 * 标题锚点、`:::` 容器、代码组、脚注、GitHub 式提示块、任务列表、代码块
 * 高亮渲染器）挂载完成后才调用用户钩子——钩子里的覆写与新增规则排在
 * 内置规则之后生效。
 */
export interface MarkdownPipelineConfig {
  /** 基础开关（`html` / `linkify`），缺省均为 `true`。 */
  options?: MarkdownPipelineOptions
  /**
   * 自定义 markdown-it 钩子：拿到管线内部的 markdown-it 实例，可
   * `md.use(插件)` 注册插件、改写 `md.renderer.rules` 或追加 core 规则。
   * 在框架全部内置规则之后、首次渲染前调用；`build` 每次构建调用一次，
   * dev 每次按配置重建管线时调用——**dev 下修改本函数体保存会自动触发
   * 配置热重载并生效**（函数型配置不走 JSON 相等的去重判断）。
   */
  config?: (md: MarkdownIt) => void
}

/**
 * 生命周期钩子的上下文（`transformHead` / `transformHtml` 共用）。
 */
export interface OaspressPluginContext {
  /** 站点生效配置（归一后）。 */
  config: DocsConfig
  /** 配置文件所在目录。 */
  configDir: string
  /**
   * 当前渲染页面的规范路由：正常页为页面路由（如 `/guide/a`），
   * 404 页固定为 `'/404'`。
   */
  route: string
}

/**
 * `buildEnd` 钩子的上下文：仅在 `oaspress build` 全部产物落盘且死链检查
 * 通过后触发一次（dev 不触发）。
 */
export interface OaspressPluginBuildEndContext {
  /** 站点生效配置（归一后）。 */
  config: DocsConfig
  /** 配置文件所在目录。 */
  configDir: string
  /** 构建输出目录绝对路径。 */
  outDir: string
  /** 正常构建页数（不含 404）。 */
  pageCount: number
  /** 全部正常页面规范路由列表（不含 404）。 */
  routes: readonly string[]
}

/**
 * 版本项（`VersionsConfig.items` 数组项）：本地目录版本（`dir` + `prefix`）或
 * 外链版本（`href`）**二选一**——两者同时提供或都没有视为非法配置（加载期抛错）。
 */
export interface VersionItem {
  /** 版本切换下拉里的显示名（如 `'v0.1.x'`）。非空字符串必填。 */
  label: string
  /**
   * 本地版本的 URL 前缀段（不含斜杠，如 `'v0.1'`；须匹配
   * `/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/`，且不得与任何 locale key（含 `root`）
   * 或其他本地版本 prefix 重复）。提供 `dir` 时必填；提供 `href` 时忽略。
   */
  prefix?: string
  /**
   * 本地历史版本内容目录（相对配置文件目录解析）。目录结构与普通 `contentDir`
   * 相同：放 `.md` / `.html`，顶层为默认语言、`en/` 等为各语言子目录
   * （语言前缀在版本前缀**之前**：`/en/v0.1/guide/a`）；目录内的非页面目录
   * （如 `assets/`）不扫描为页面；静态资源走全站共享的 `public/`（历史版本页
   * 直接引用 `/xxx.png` 即可，不需要每个版本单独 public）。
   */
  dir?: string
  /**
   * 外链版本地址（`http://` / `https://` 开头或以 `/` 开头）。配置该项则该版本
   * 是外链版本：不在本地构建路由，菜单点击新窗口打开。`dir` 与 `href` 二选一。
   */
  href?: string
  /**
   * 该版本专属侧栏分组（站内链接写核心路径如 `/`、`/guide/a`，运行时自动套
   * 版本前缀与语言前缀）。缺省回退顶层 `config.sidebar` 并同样套版本前缀。
   */
  sidebar?: SidebarGroup[]
}

/**
 * 多版本文档配置（`DocsConfig.versions`）。配置后顶栏版本徽标升级为
 * **版本切换下拉**（当前项打勾），历史版本以本地内容目录或外链形式共存：
 * - 本地版本路由：版本前缀在语言前缀**之后**——root 语言 `/v0.1`、`/v0.1/guide/a`，
 *   非 root 语言 `/en/v0.1`、`/en/v0.1/guide/a`；
 * - 版本页侧栏 / 上下页 / 面包屑与品牌链接全部在版本空间内闭环；
 * - 版本页正常进入 HTML、`sitemap.xml`、canonical 与 Pagefind 搜索；
 *   `llms.txt` / `llms-full.txt` 与每页 `.md` 镜像聚焦当前主版本内容
 *   （避免旧版内容混入主版 llms 干扰 AI 检索）；
 * - 未配置（或缺省 / `items` 为空）时保持原 `version` 文字徽标行为不变。
 */
export interface VersionsConfig {
  /**
   * 当前主版本在下拉中的显示名。缺省回退顺序：`config.version` 的 text
   * （string 或 `{ text }`）→ `'latest'`。
   */
  currentLabel?: string
  /**
   * 历史 / 其它版本列表（顺序即菜单顺序；当前主版本固定显示在菜单第一项，
   * 其后按本数组顺序列出）。
   */
  items: VersionItem[]
}

/**
 * 站点插件（`DocsConfig.plugins` 数组项）：内容能力钩子与生命周期钩子的**唯一**
 * 扩展契约——npm 包导出契约对象（或工厂返回契约对象）与站点内联对象走同一数组，
 * 按数组顺序串行执行。执行顺序与语义：
 *
 * 1. **markdown 管线**：`markdownIt` 在站点 `markdown.config` 之后、首次渲染之前
 *    按 plugins 数组序执行（可注册插件 / 覆写规则——排在用户配置之后，插件的覆写生效）；
 * 2. **head 组装（每页）**：`config.head` → plugins[].`head`（全站静态）→
 *    plugins[].`pageHead(env)`（按需动态）→ plugins[].`transformHead` →
 *    frontmatter `head`（声明式 head 在编程钩子之前，transformHead 保有最终调整机会）；
 * 3. **客户端 bundle**：基线样式 → plugins[].`clientScripts`（保序去重）→
 *    站点入口（默认 boot 或自定义 assets/client.ts）；
 * 4. **静态资产（build）**：Vite `public/` 拷贝之后整目录拷贝 `publicAssets`，
 *    目标文件冲突直接报错不静默覆盖；dev 下由中间件按同一 `to` 路径直接服务。
 * 5. **生命周期**：`transformHead` / `transformHtml` 在 build 与 dev 全链路一致
 *    生效（dev 修改插件函数体保存会触发热重载）；`buildEnd` 仅 `oaspress build` 触发。
 *
 * 某个插件抛错 → 构建失败（exit 1），错误信息含插件名（`name` 缺省用
 * `plugin-<序号>` 占位，序号从 0 开始）与原始原因。
 */
export interface OaspressPlugin {
  /** 插件名（devWarn / 报错信息定位用；可选，缺省报错用 `plugin-<序号>` 占位）。 */
  name?: string
  /**
   * markdown-it 扩展：在站点 `markdown.config` 之后、渲染之前执行（按 plugins
   * 数组序）；可 `md.use(插件)` 注册插件或覆写 `md.renderer.rules`。插件可在
   * core 规则里给 `state.env` 置标（如「本页含公式」），配合 `pageHead`
   * 实现「公式页才注入 CSS」——env 对象由框架按页创建、贯穿整次渲染并存活到
   * 渲染之后。
   */
  markdownIt?: (md: MarkdownIt) => void
  /**
   * 客户端脚本（包内模块说明符，如 `'math-pkg/dist/client.js'`）：构建期并入
   * client bundle（dev 同口径），跨插件保序去重；排在站点入口之前加载。
   * 无相关内容的页面是否零额外请求由脚本自身 no-op 保证（loader 形态——脚本
   * 启动时探测页面特征，无命中不产生 DOM / 网络副作用）。
   */
  clientScripts?: string[]
  /** 全站 head 标签（元组形态，同 `config.head` 白名单清洗），每页注入。 */
  head?: HeadTag[]
  /**
   * 按需 head：每次页面渲染后框架以该页 env 调用（`null` / `undefined` /
   * 非数组返回值视为本页不注入；返回值经 head 白名单清洗）。典型搭配：
   * `markdownIt` 插件给 env 置标，本钩子按标记决定是否加载资产。
   * 渲染位置在 plugins[].`head` 之后、plugins[].`transformHead` 之前。
   */
  pageHead?: (env: Record<string, unknown>) => HeadTag[] | null | undefined
  /**
   * 静态资产：构建期把 `from` 目录（相对配置文件目录解析，或绝对路径）整目录
   * 拷贝到产物根的 `to` 子路径（`to` 归一化去首尾斜杠，拒绝 `..` 段 / 反斜杠）；
   * 目标文件已存在（与 `public/` 产物或其他插件冲突）时报错不静默覆盖。
   * dev server 由中间件按同一 `to` 路径直接服务 `from` 目录（无需拷贝）。
   */
  publicAssets?: Array<{ from: string; to: string }>
  /**
   * 返回追加到 `<head>` 的标签列表（可 async）。渲染位置在配置级 `head` 与
   * plugins[].`head` / `pageHead` 之后、页级 frontmatter `head` 之前；返回值经
   * head 白名单清洗与 script 内容防闭合转义；非 script 标签 SPA 换页自动同步、
   * script 不重复执行。
   */
  transformHead?(ctx: OaspressPluginContext): HeadTag[] | undefined | void | Promise<HeadTag[] | undefined | void>
  /**
   * 接收完整 HTML 返回新 HTML（可 async）。返回非字符串视为不变更；
   * 按 plugins 数组顺序串行执行。build 下发生在写文件与死链检查之前——
   * 插件注入的内部 `<a>` 链接同样被默认死链检查覆盖。
   */
  transformHtml?(html: string, ctx: OaspressPluginContext): string | void | Promise<string | void>
  /**
   * 仅 `oaspress build` 全部产物落盘且死链检查通过后执行一次（dev 不触发），
   * 适合产出 RSS / 附加静态文件；抛错使构建失败（exit 非零）。
   */
  buildEnd?(ctx: OaspressPluginBuildEndContext): void | Promise<void>
}

/** 兼容别名：`plugins` 数组项统一为 `OaspressPlugin` 后保留的旧类型名（纯类型，结构完全一致，0.1.0 生命周期插件对象天然兼容）。 */

/** oaspress.config.ts 的 default 导出类型。 */
/**
 * 博客配置（**用户输入态**：全部字段可选，归一后补默认值——文档口径 `blog: {}` 即开启）。
 * 内部归一形态见 `NormalizedBlogConfig`。
 */
export interface BlogConfig {
  /** posts 目录名（相对 contentDir；多语言站点每 locale 独立 `<locale>/<dir>/`）。缺省 'posts'。 */
  dir?: string
  /** 列表页每页文章数。缺省 10（正整数）。 */
  postsPerPage?: number
  /** 是否产出 RSS 2.0 feed。缺省 true；`siteUrl` 缺省时自动跳过并告警（与 sitemap 同口径）。 */
  rss?: boolean
  /** feed 收录最新 N 篇。缺省 20（正整数）。 */
  rssLimit?: number
}

/** 博客配置（**归一后形态**：全字段有缺省值）；`blog` 未配置 = 功能关闭。 */
export interface NormalizedBlogConfig {
  dir: string
  postsPerPage: number
  rss: boolean
  rssLimit: number
}

/**
 * 归一化后的完整配置（`normalizeUserConfig` 返回态）：`title` 必有（兜底），
 * `blog` 为归一后形态（`NormalizedBlogConfig`）。下游链路（ssg / dev / serve）
 * 以此类型消费——`blog.dir` / `blog.postsPerPage` 等全字段可直接取用。
 */
export type ResolvedDocsConfig = Omit<DocsConfig, 'blog'> & { title: string; blog?: NormalizedBlogConfig }

export interface DocsConfig {
  /**
   * 站点标题（顶栏与页面 title 后缀）。配置缺省时由 `normalizeUserConfig`
   * 兜底为 `'文档站'`；经配置加载链（`loadConfig` / `normalizeUserConfig`）得到的
   * 配置 title 必为字符串（类型收窄为 `DocsConfig & { title: string }`）。
   */
  title?: string
  /** 全局默认描述（页面无 frontmatter description 时回退）。 */
  description?: string
  /** 页面 html lang，默认 zh-CN。 */
  lang?: string
  /**
   * 站点默认文字方向（页面 html dir），默认按 lang 推导（ar / he / fa / ur 等
   * RTL 语言 → rtl，其余 ltr）。locale 可用自身 dir 覆盖。
   */
  dir?: 'ltr' | 'rtl'
  /** 顶部导航。 */
  nav?: NavItem[]
  /** 左侧边栏分组（决定页面顺序与上下页推导）。 */
  sidebar: SidebarGroup[]
  /**
   * 页面骨架结构，默认 `'topbar'`（向后兼容）：
   * - `'topbar'`（通栏顶栏）：上层通栏顶栏，下层左导航 / 中正文 / 右目录；
   * - `'sidebar-first'`（通高侧栏）：左栏通高（上品牌链接、下导航树），
   *   右栏上层吸顶顶栏、下层正文与右目录。
   *
   * 站点级配置，不按语言分别覆写；非法值构建期静默回退 `'topbar'`；
   * 移动端（≤768px）两种骨架都隐藏桌面侧栏，统一走顶栏汉堡钮 + `oas-drawer`
   * 抽屉导航。
   */
  shellLayout?: 'topbar' | 'sidebar-first'
  /**
   * 侧栏分组竖向连接线（对应 `oas-sidenav` 的 `tree-lines` 布尔属性），默认 `false`：
   * 分组子项纯缩进、无竖线；设 `true` 时桌面与移动抽屉里的 `<oas-sidenav>` 均开启
   * `tree-lines` 竖向连接线（纯样式属性选择器驱动，无 JS 时同样生效）。两种
   * `shellLayout` 骨架均适用；站点级配置，不按语言分别覆写。
   */
  sidebarTreeLines?: boolean
  /**
   * 页面边距与栏间距自定义（见 `DocsSpacing`）：整体左右页边距、整体版心最大宽度、
   * 正文左右侧间距、侧栏 / 目录列宽。未配置时两种骨架的几何与原有默认完全一致；
   * 非法长度值构建期忽略并告警；站点级配置，不按语言分别覆写。
   */
  spacing?: DocsSpacing
  /**
   * 顶栏语言切换控件外观，默认 `'dropdown'`：
   * - `'dropdown'`：无边框文字下拉（`oas-select`，直接显示当前语言名称）；
   * - `'icon'`：语言图标按钮（「文A」翻译字形，内置 translate 图标）+ 下拉菜单（`oas-dropdown`，菜单列出各语言名称）。
   *
   * 站点级配置，不按语言分别覆写；非法值构建期静默回退 `'dropdown'`；
   * 与 `themeSwitch`、`shellLayout`、`sidebarTreeLines` 自由组合。多语言站点才渲染该控件。
   */
  langSwitch?: 'dropdown' | 'icon'
  /**
   * 顶栏主题模式控件外观，默认 `'dropdown'`：
   * - `'dropdown'`：无边框文字下拉（`oas-select`，显示当前模式名称）；
   * - `'icon'`：图标按钮（浅色太阳 / 深色月亮）+ 下拉菜单（`oas-dropdown`），
   *   点开仍是「跟随系统 / 浅色 / 深色」三态菜单（保留 `auto` 入口，当前项打勾）。
   *
   * 站点级配置，不按语言分别覆写；非法值构建期静默回退 `'dropdown'`；
   * 与 `langSwitch`、`shellLayout`、`sidebarTreeLines` 自由组合。
   */
  themeSwitch?: 'dropdown' | 'icon'
  /**
   * 顶栏下拉菜单的展开触发方式，默认 `'click'`：
   * - `'click'`：仅点击开合（`oas-dropdown` 不设 `trigger` 属性，保持组件缺省的点击语义）；
   * - `'hover'`：悬停 + 点击混合（`oas-dropdown` 设 `trigger="click hover"`）——鼠标移入
   *   触发器按组件内置 `hover-delay`（默认 150ms）自动展开，移出触发区与面板后按
   *   `hover-hide-delay`（默认 100ms）关闭；点击同样可开合（悬停展开后首次点击被组件
   *   吸收回声、不反手关闭）；触屏（`pointer: coarse`）下组件自动停用悬停、改为 tap
   *   切换开合；键盘聚焦 + Enter / Escape 可达。
   *
   * 作用于顶栏导航分组下拉与 `'icon'` 外观的 `langSwitch` / `themeSwitch` 下拉菜单
   * （均为 `oas-dropdown`）；文字 `'dropdown'` 外观的 `oas-select` 下拉不受影响
   * （始终点击展开）。站点级配置，不按语言分别覆写；非法值构建期静默回退 `'click'`；
   * dev 下修改自动热重载并刷新页面，build / preview 产物需重新 build 后查看。
   */
  switchTrigger?: 'click' | 'hover'
  /** 页脚：字符串或 { text, links }。渲染为每页底部的静态页脚。 */
  footer?: string | FooterConfig
  /**
   * 站点规范根 URL（如 `https://docs.example.com`，末尾斜杠自动归一化）。
   * 存在时产出 canonical / og:url / sitemap.xml / robots.txt Sitemap 行与
   * llms.txt 绝对链接；缺省时跳过依赖绝对 URL 的输出（canonical、og:url、sitemap）。
   * 与 `base` 的分工：`siteUrl` 只写协议 + 域名根（不含部署路径），路径前缀由
   * `base` 表达，两者不重复写路径——canonical = `siteUrl + base + 路由`。
   */
  siteUrl?: string
  /**
   * 子路径部署前缀（站点级，第 15 个配置字段），如 `'/oaspress/'`。缺省
   * `undefined` 表示根路径 `/` 部署（行为与历史版本一字不变）。
   *
   * 写法自动归一：`'oaspress'` / `'/oaspress'` / `'/oaspress/'` 都归一为
   * `'/oaspress/'`；多级子路径 `'/docs/v2'` → `'/docs/v2/'`。只接受站内路径
   * 前缀，不接受完整 URL（域名部分写 `siteUrl`）、`.` / `..` 相对段、反斜杠、
   * 控制字符与 `?` / `#`——非法值配置加载期抛清晰中文错误。
   *
   * 部署模型与常规静态站点一致：`build` 产物**平铺**在 `outDir` 根（不在产物里
   * 再嵌一层目录），把整个产物目录挂到服务器子路径下即可（如 GitHub Pages 默认项目
   * 地址 `https://<user>.github.io/<repo>/` 配
   * `siteUrl: 'https://<user>.github.io'` + `base: '/<repo>/'`）。启用后：
   * - 生成侧：全部站内 URL（顶栏 / 侧栏 / pager / 面包屑 / SEO / sitemap /
   *   robots / llms / 搜索索引入口等）统一加前缀；
   * - 服务侧：`dev` / `preview` 把带前缀请求剥回核心路由处理，访问根 `/` 或
   *   base 无尾斜杠形态 302 到 `<base>/`，不在 base 下的页面类请求 302 到带
   *   base 的路径（本机预览防迷路）。
   *
   * 注意：markdown 正文里的站内**根绝对**链接与图片 `src`（`/guide/x`、
   * `/img.png`）由构建期渲染规则自动补 base 前缀（外链 `https:`、协议相对 `//`、
   * 相对路径 `./x` / `x`、`#hash` 锚点原样）；自定义 `.html` 页为原样输出 HTML，
   * 站内引用请写相对路径或自行带前缀。
   */
  base?: string
  /** llms 产出（llms.txt / llms-full.txt / 每页 .md 镜像），默认开启；`false` 全部关闭。 */
  llms?: boolean | LlmsOptions
  /** 作者（可选，写入页面 JSON-LD 的 author 字段）。 */
  author?: string
  /**
   * 站内搜索（Pagefind 静态索引），默认开启：build 在写完全部页面后对 dist
   * 建索引（产出 `dist/pagefind/`，客户端运行时动态加载，不进客户端包）；
   * dev 后台建轻量索引到临时目录并由 dev 中间件服务 `/pagefind/*`（内容变更
   * 后防抖重建）；`false` 跳过索引并隐藏顶栏搜索入口。
   */
  search?: boolean
  /**
   * 博客体系（v0.1.3）：posts 目录约定的文章 / 列表分页 / 标签归档 / RSS 2.0。
   * 未配置 = 关闭（`{dir}/` 目录按普通页面路由）；配置对象即开启，字段全可选
   * （用户输入态 `BlogConfig`，归一后补默认值，见 `NormalizedBlogConfig`）。
   * draft 文章在 build / serve 全链排除、dev 渲染加徽标。三态（build / serve / dev）
   * 经单渲染核一致可用。
   */
  blog?: BlogConfig
  /**
   * 扁平 HTML 产物开关（站点级，默认 `false` 关闭）：开启后 `build` 写页时为
   * 每个路由在目录式 `index.html` 之外**额外**写一份扁平文件（`/guide/a` →
   * `dist/guide/a.html`），内容与目录式产物逐字节一致（同一 HTML 字符串双写，
   * 与目录式同级深度，页面相对资源地址同样成立）。根路由 `/` 的产物本就是
   * `index.html`（扁平形态）、`404.html` 天然扁平，两者均不重复写；dev 动态
   * 服务不产扁平文件（本开关只影响 build 产物）。默认关闭时产物布局与历史
   * 版本一字不变。典型用途：外部工具（e2e 直访、CI 链接检查器等）按
   * `/<route>.html` 物理路径取页，不依赖静态托管的默认索引规则。
   */
  flatHtml?: boolean
  /**
   * 允许客户端入口与页面级模块脚本全量导入 '@oas-ui/ui'（跳过构建门禁），
   * 默认 false（命中全量入口即拒绝构建）。仅适合需要整库注册全量组件的站点
   * （如组件库自己的文档站）；代价是客户端包包含组件库全部组件，体积显著增大。
   */
  allowBarrelImport?: boolean
  /** 站点 favicon：写入每页 head 的 `<link rel="icon" href="...">`（值原样转义），如 '/favicon.svg'。 */
  favicon?: string
  /**
   * 品牌图标（站点级，第 21 个配置字段）：站点 logo 图片地址（如 `'/logo.svg'`），
   * 一般把图标文件放在内容目录的 `public/` 下。配置后两种骨架的品牌区升级为
   * 「图标 + 站点标题」：
   * - `'sidebar-first'` 骨架：左栏顶部品牌链接 `.docs-brand` 渲染 28×28 图标 + 标题文字；
   * - `'topbar'` 骨架：顶栏 `oas-app-bar` 标题区改用 `slot="title"` 富标题插槽渲染
   *   图标 + 标题文字（组件检测到插槽内容后自动隐藏 heading 属性文字，不会重复显示）。
   * 输出时地址经 `withBase` 自动拼 `base` 子路径前缀（如 `base: '/docs/'` 时
   * `/logo.svg` 输出为 `/docs/logo.svg`）；SPA 换页随壳层品牌区同步、不丢失。
   * `img` 输出 `alt=""` 作为装饰性图标，可读名称由旁侧品牌文字（站点标题）提供。
   * 与 `favicon` 独立配置，两者可共用同一图标文件。未配置时各骨架保持原纯文字
   * 品牌区不变（行为一字不改）。
   */
  logo?: string
  /**
   * 版本标识：顶栏导航链接之后、搜索入口之前渲染一枚版本徽标。
   * 字符串 = 纯文本徽标；对象可给 `href`（外链 http(s) 自动
   * `target="_blank" rel="noopener noreferrer"`，站内路由走 SPA）。
   * ≤768px 自动隐藏（防顶栏拥挤）。
   */
  version?: string | { text: string; href?: string }
  /**
   * 社交分享图：写入每页 head 的 `og:image` 与 `twitter:image`。
   * 站内相对路径（如 '/og-image.jpg'）在有 `siteUrl` 时转绝对 URL，
   * 外链（http(s): / 协议相对 //）原样输出；有值时 `twitter:card`
   * 升级为 `summary_large_image`，缺省 `summary`。
   */
  ogImage?: string
  /**
   * 多语言：key 是 URL 前缀段；`root` = 默认语言（无前缀，内容取 contentDir 顶层），
   * 其余 key 对应 `/{key}/...` 路由（内容取 contentDir 下同名目录）。
   * 显式声明 `root` 才启用多语言；缺省或不带 root（含旧格式 `{ 'zh-CN': { label } }`）
   * 为单语言站点，字段仅保留、行为不变。
   */
  locales?: Record<string, LocaleOption>
  /** 内容目录（相对配置文件目录），默认 `.`。 */
  contentDir?: string
  /** 输出目录（相对配置文件目录），默认 `dist`。 */
  outDir?: string
  /**
   * dev / preview 服务器监听地址。缺省绑定字面量 `'127.0.0.1'`（仅本机访问，
   * 安全默认；显式 `'localhost'` 同样归一为 `'127.0.0.1'`——dev 与 preview 同口径，
   * 不依赖系统对 `localhost` 的解析结果）；需要局域网 / 手机 / 其他机器访问时
   * 设为 `'0.0.0.0'`（或 `'::'`）；也可指定具体 IP（如 `'192.0.2.10'`）。
   * CLI `--host` 优先级高于配置；dev 下修改 host 会自动关闭旧 server 并按新监听地址重建
   * （端口不变时原地址通常仍可达；preview 修改后需重启生效）。
   * 局域网其他机器访问不通时，还需检查系统防火墙是否放行对应端口的入站连接。
   */
  host?: string
  /**
   * 全局标题模板：页面 `<title>` 与 og:title 的生成规则。页级 frontmatter
   * `titleTemplate` 优先于本值。`false` 或 `''` = 只显示页面标题；含 `%s` 的
   * 字符串 = `%s` 替换为页面标题（如 `'%s · 我的站'`）；不含 `%s` 的非空字符串 =
   * 完整自定义标题；缺省 = `页面标题 · 站点标题`（默认行为与历史版本一致）。
   */
  titleTemplate?: string | false
  /**
   * 全局额外 head 标签（每页注入，页级 frontmatter `head` 追加在其后）。
   * 见 `HeadTag`：tag 白名单 meta / link / style / script，属性与内容
   * 构建期清洗转义。`script` 仅在页面首次直接加载时执行一次：SPA 换页不重复
   * 注入、不重复执行（适合放统计等全局脚本），非 script 标签随换页同步。
   */
  head?: HeadTag[]
  /**
   * 顶栏社交链接（渲染在导航之后、版本徽标与搜索入口之前；一律新窗口打开）。
   * `icon` 命中内置键（github / gitlab / x / discord）渲染原创几何 SVG 图标，
   * 缺省或未命中渲染文字链接；`label` 为无障碍可读名称（缺省取 `text`）。
   */
  socialLinks?: SocialLink[]
  /**
   * 「编辑此页」链接：`pattern` 为完整 http(s) URL 或站内相对地址，`:path` 与
   * `{path}` 占位符替换为**相对配置文件目录**的 POSIX 源文件路径（URL 编码，
   * 如 `guide/usage.md`）。`text` 为可见文案（缺省用内置词表「编辑此页」）。
   * markdown 与自定义 HTML 页均生效；404 页不渲染。
   */
  editLink?: EditLinkConfig
  /**
   * 显示「最后更新」时间（取源文件的 git 最后提交时间），默认 `false`。
   * 需要 git 环境（源文件在 git 仓内且已提交）；非 git 仓 / 取不到时间时静默
   * 不显示，绝不影响构建。
   */
  lastUpdated?: boolean
  /**
   * 构建期内部死链检查（默认开启）：build 在全部产物写完后扫描渲染产物里的
   * 内部 `<a href>`，校验目标页面路由、相对 / 根绝对路径解析、静态文件与页内
   * `#锚点` 是否真实存在；发现死链时构建失败（`exit 1`）并逐条列出源页面、
   * 链接与原因。外链（`http(s):` / `mailto:` 等任何协议）与协议相对链接跳过；
   * `<script>` / `<style>` / HTML 注释内的文本不误报。
   * - 缺省 / `false`：开启检查；
   * - `true`：完全跳过检查；
   * - 非空字符串数组：豁免名单——每个模式与链接的完整 `href`（解码实体后 trim）
   *   或其去掉 hash / query 的路径部分做精确相等匹配；以 `*` 结尾的模式做前缀
   *   匹配（如 `'/archive/*'` 豁免 `/archive/` 下所有链接）。
   * 典型用途：多语言站 locale 侧栏回退产生的暂时性失效链接、计划下线的旧路由。
   */
  ignoreDeadLinks?: boolean | string[]
  /**
   * markdown 管线扩展（站点级）：`options` 覆盖底层 markdown-it 的 `html` /
   * `linkify` 基础开关（缺省均为 `true`）；`config(md)` 钩子拿到管线内部的
   * markdown-it 实例注册自定义插件或覆写渲染规则（在框架全部内置规则之后
   * 执行，方便覆写）。dev 下修改 `config` 函数体保存会自动重建重载生效。
   */
  markdown?: MarkdownPipelineConfig
  /**
   * 站点插件数组（`OaspressPlugin[]`，按顺序串行执行；站点级，不按语言分别覆写）：
   * 内容能力钩子（`markdownIt` / `clientScripts` / `head` / `pageHead(env)` /
   * `publicAssets`）与生命周期钩子（`transformHead` / `transformHtml` / `buildEnd`）
   * 同一数组同一契约，npm 包契约对象与站点内联对象混排均可。
   * - `transformHead(ctx)`：返回追加到 `<head>` 的标签（`HeadTag[]`，可 async），
   *   渲染位置在配置级 `head` 与插件静态 / 按需 head 之后、页级 frontmatter `head`
   *   之前；返回值经 head 白名单清洗（tag 限 meta / link / style / script + 属性名
   *   白名单）与 script 内容防闭合转义。非 script 标签带同步标记，SPA 换页随新页
   *   HTML 自动同步；script 仅页面首次直接加载时执行一次，换页不重复注入、不重复执行。
   * - `transformHtml(html, ctx)`：接收完整 HTML 返回新 HTML（可 async；返回
   *   非字符串视为不变更），按数组顺序串行执行。build 与 dev 全链路一致生效
   *   （dev 下 SPA 换页 / 内容热更新重新 fetch 页面 HTML 时同样已应用）；
   *   build 下发生在写文件与死链检查之前——插件注入的内部 `<a>` 链接同样被
   *   默认死链检查覆盖。建议把注入节点放进 `<head>` 或 `main.docs-content`
   *   内部（换页同步范围），body 壳骨架之外的常驻节点仅整页直载一致。
   * - `buildEnd(ctx)`：仅 `oaspress build` 全部产物落盘且死链检查通过后执行
   *   一次（dev 不触发），适合产出 RSS / 附加静态文件；抛错使构建失败。
   *
   * 某个插件钩子抛错时构建失败（exit 1），错误信息含插件名（`name` 缺省用
   * `plugin-<序号>` 占位，序号从 0 开始）与原始原因。dev 下修改插件函数体
   * 保存会自动触发热重载（函数型配置不走 JSON 相等的去重判断）。
   * 与 `markdown.config` 的分工：markdown-it 插件走 `markdown.config`，
   * HTML / head / 构建收尾与内容能力扩展走 `plugins`（内容能力钩子的完整
   * 语义见 `OaspressPlugin`）。
   */
  plugins?: OaspressPlugin[]
  /**
   * 多版本文档（站点级，第 36 个配置字段）：历史版本以本地内容目录（`dir` +
   * `prefix`）或外链（`href`）共存，顶栏版本徽标升级为版本切换下拉（当前项
   * 打勾）。路由规则：版本前缀在语言前缀之后（`/v0.1/...`、`/en/v0.1/...`）；
   * 未配置时保持原 `version` 文字徽标行为一字不变。详见 `VersionsConfig` 与
   * README「多版本文档（versions）」。
   */
  versions?: VersionsConfig
}

/** 页内标题（h2/h3），用于右侧目录。 */
export interface Heading {
  level: number
  text: string
  slug: string
}

/** 上一页 / 下一页链接。 */
export interface PagerLink {
  text: string
  link: string
}

/** 渲染完成的页面数据，交给 layout 生成最终 HTML。 */
export interface RenderedPage {
  /** 路由路径，如 `/`、`/guide/authoring`。 */
  route: string
  /** 页面标题（frontmatter title 或首个 h1）。 */
  title: string
  /** 页面描述（frontmatter description，回退站点描述）。 */
  description: string
  /** 正文 HTML（markdown 渲染产物）。 */
  bodyHtml: string
  /** 目录标题（h2/h3）。 */
  headings: Heading[]
  /** 页级标题模板（frontmatter `titleTemplate`，优先于配置级；见 `Frontmatter`）。 */
  titleTemplate?: string | false
  /** 页级额外 head 标签（frontmatter `head`，标记 `data-oas-head-page`）。 */
  head?: HeadTag[]
  /** 页级上页覆写（frontmatter `prev`）。 */
  prev?: PagerOverride
  /** 页级下页覆写（frontmatter `next`）。 */
  next?: PagerOverride
  /** 页级目录控制（frontmatter `outline`）。 */
  outline?: boolean | number | [number, number]
  /** 本页左侧栏是否可见（frontmatter `sidebar: false` → false；缺省 true）。 */
  sidebarVisible?: boolean
  /** 本页页脚是否可见（frontmatter `footer: false` → false；缺省 true）。 */
  footerVisible?: boolean
  /** 页面布局形态（frontmatter `layout`；`'home'` 渲染 hero / features）。 */
  layout?: 'doc' | 'home'
  /** Hero 区配置（`layout: 'home'` 时渲染）。 */
  hero?: HeroConfig
  /** 特性卡片网格（`layout: 'home'` 时渲染）。 */
  features?: FeatureItem[]
}
