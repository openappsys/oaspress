/** 站点配置与页面数据的公共类型。 */

/** 顶部导航项。 */
export interface NavItem {
  text: string
  link: string
}

/** 侧栏分组内的页面链接。 */
export interface SidebarLink {
  text: string
  link: string
}

/** 侧栏分组。 */
export interface SidebarGroup {
  text: string
  items: SidebarLink[]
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

/** oaspress.config.ts 的 default 导出类型。 */
export interface DocsConfig {
  /** 站点标题（顶栏与页面 title 后缀）。 */
  title: string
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
  /** 页脚：字符串或 { text, links }。渲染为每页底部的静态页脚。 */
  footer?: string | FooterConfig
  /**
   * 站点规范根 URL（如 `https://docs.example.com`，末尾斜杠自动归一化）。
   * 存在时产出 canonical / og:url / sitemap.xml / robots.txt Sitemap 行与
   * llms.txt 绝对链接；缺省时跳过依赖绝对 URL 的输出（canonical、og:url、sitemap）。
   */
  siteUrl?: string
  /** llms 产出（llms.txt / llms-full.txt / 每页 .md 镜像），默认开启；`false` 全部关闭。 */
  llms?: boolean | LlmsOptions
  /** 作者（可选，写入页面 JSON-LD 的 author 字段）。 */
  author?: string
  /**
   * 站内搜索（Pagefind 静态索引），默认开启：build 在写完全部页面后对 dist
   * 建索引（产出 `dist/pagefind/`，客户端运行时动态加载，不进客户端包）；
   * `false` 跳过索引并隐藏顶栏搜索入口。dev 模式不建索引，搜索入口给出提示。
   */
  search?: boolean
  /**
   * 允许客户端入口与页面级模块脚本全量导入 '@oas-ui/ui'（跳过构建门禁），
   * 默认 false（命中全量入口即拒绝构建）。仅适合需要整库注册全量组件的站点
   * （如组件库自己的文档站）；代价是客户端包包含组件库全部组件，体积显著增大。
   */
  allowBarrelImport?: boolean
  /** 站点 favicon：写入每页 head 的 `<link rel="icon" href="...">`（值原样转义），如 '/favicon.svg'。 */
  favicon?: string
  /**
   * 版本标识：顶栏导航链接之后、搜索入口之前渲染一枚版本徽标。
   * 字符串 = 纯文本徽标；对象可给 `href`（外链 http(s) 自动
   * `target="_blank" rel="noopener noreferrer"`，站内路由走 SPA）。
   * ≤768px 自动隐藏（防顶栏拥挤）。
   */
  version?: string | { text: string; href?: string }
  /**
   * 社交分享图：写入每页 head 的 `og:image` 与 `twitter:image`。
   * 站内相对路径（如 '/og-image.png'）在有 `siteUrl` 时转绝对 URL，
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
  /** 路由路径，如 `/`、`/components/demo`。 */
  route: string
  /** 页面标题（frontmatter title 或首个 h1）。 */
  title: string
  /** 页面描述（frontmatter description，回退站点描述）。 */
  description: string
  /** 正文 HTML（markdown 渲染产物）。 */
  bodyHtml: string
  /** 目录标题（h2/h3）。 */
  headings: Heading[]
}
