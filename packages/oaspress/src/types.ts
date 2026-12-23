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

/** 语言选项（M0 仅保留字段，路由未实现）。 */
export interface LocaleOption {
  label: string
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

/** oaspress.config.ts 的 default 导出类型。 */
export interface DocsConfig {
  /** 站点标题（顶栏与页面 title 后缀）。 */
  title: string
  /** 全局默认描述（页面无 frontmatter description 时回退）。 */
  description?: string
  /** 页面 html lang，默认 zh-CN。 */
  lang?: string
  /** 顶部导航。 */
  nav?: NavItem[]
  /** 左侧边栏分组（决定页面顺序与上下页推导）。 */
  sidebar: SidebarGroup[]
  /** 页脚：字符串或 { text, links }。渲染为每页底部的静态页脚。 */
  footer?: string | FooterConfig
  /** 多语言（M0 仅保留字段，不做路由）。 */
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
