/**
 * 多语言（i18n）核心：locale 解析、路由与 URL 前缀换算、界面文案词表。
 *
 * 配置模型：`locales` 的 key 是 URL 前缀段——`root` 表示默认语言（无前缀，
 * 内容取 contentDir 顶层），其余 key（如 `en`）对应 `/<key>/...` 路由，
 * 内容取 contentDir 下同名目录。每个 locale 可覆盖 title / description /
 * nav / sidebar / footer，缺省回退顶层配置。
 *
 * 向后兼容：旧配置 `{ 'zh-CN': { label } }` 没有 `root` key，视为单语言站点
 * （字段仅保留、不参与路由），行为与 M0 完全一致，不会崩溃。
 */

import type { DocsConfig, FooterConfig, NavItem, SidebarGroup } from './types.js'

/**
 * RTL 语言主子标签清单（BCP 47 primary subtag）：命中即页面 html dir=rtl。
 * 覆盖阿拉伯语 / 希伯来语 / 波斯语 / 乌尔都语 / 普什图语 / 信德语 / 维吾尔语 /
 * 意第绪语 / 迪维希语 / 库尔德索拉尼语 / 克什米尔语等 RTL 文字语言。
 */
const RTL_LANGS = new Set(['ar', 'he', 'fa', 'ur', 'ps', 'sd', 'ug', 'yi', 'dv', 'ckb', 'ks'])

/** 按语言标签推导文字方向：主子标签命中 RTL 语言 → 'rtl'，其余 'ltr'。 */
export function dirForLang(lang: string): 'ltr' | 'rtl' {
  const base = (lang || '').trim().toLowerCase().split('-')[0] ?? ''
  return RTL_LANGS.has(base) ? 'rtl' : 'ltr'
}

/** 解析完成的 locale（缺省字段已按回退链补齐）。 */
export interface ResolvedLocale {
  /** locales 配置里的 key（`root` 或 URL 前缀段）。 */
  key: string
  /** 路由前缀：root 为 ''，其余为 `/${key}`。 */
  prefix: string
  /** 语言切换控件里显示的名称。 */
  label: string
  /** 页面 `<html lang>`。 */
  lang: string
  /** 页面 `<html dir>`（显式 dir 优先，缺省按 lang 推导；root 缺省先回退顶层 dir）。 */
  dir: 'ltr' | 'rtl'
  /** 覆盖站点标题（页面 title 后缀 / 顶栏标题）。 */
  title?: string
  /** 覆盖默认描述。 */
  description?: string
  /** 覆盖顶部导航（链接未加前缀，展示时经 localeLink 处理）。 */
  nav?: NavItem[]
  /** 覆盖侧栏（决定该语言内的页面顺序、上下页与 llms 分组）。 */
  sidebar?: SidebarGroup[]
  /** 覆盖页脚。 */
  footer?: string | FooterConfig
}

/** resolveLocales 的结果：root 在前、其余按配置声明顺序。 */
export interface LocaleInfo {
  locales: ResolvedLocale[]
  byKey: Map<string, ResolvedLocale>
  /** 是否多语言（locales 显式声明了 root）。 */
  multiLocale: boolean
  /** 非 root 的 locale key（contentDir 下同名顶层目录归属对应 locale）。 */
  localeDirKeys: string[]
}

/** locale key 必须是 URL 安全段：字母开头，字母 / 数字 / 下划线 / 连字符。 */
const LOCALE_KEY_RE = /^[A-Za-z][A-Za-z0-9_-]*$/

/**
 * 解析 locales 配置为运行期 locale 清单。
 * - locales 显式含 `root` → 多语言模式；
 * - 否则（含旧格式 `{ 'zh-CN': { label } }`）→ 单语言：只保留一个 root locale，
 *   全部回退顶层配置，旧行为不变。
 */
export function resolveLocales(config: DocsConfig): LocaleInfo {
  const raw = config.locales
  const hasRoot = raw !== undefined && raw !== null && 'root' in raw
  if (!hasRoot) {
    // 单语言（含旧格式兼容）：locales 仅作元数据保留，不参与路由
    const lang = config.lang ?? 'zh-CN'
    const root: ResolvedLocale = {
      key: 'root',
      prefix: '',
      label: raw?.[Object.keys(raw ?? {})[0]]?.label ?? lang,
      lang,
      dir: config.dir ?? dirForLang(lang),
    }
    return {
      locales: [root],
      byKey: new Map([[root.key, root]]),
      multiLocale: false,
      localeDirKeys: [],
    }
  }
  const locales: ResolvedLocale[] = []
  for (const [key, option] of Object.entries(raw)) {
    if (!LOCALE_KEY_RE.test(key)) {
      throw new Error(
        `locales 的 key 必须是 URL 安全段（字母开头，仅字母/数字/下划线/连字符）：收到「${key}」`,
      )
    }
    const prefix = key === 'root' ? '' : `/${key}`
    // html lang：root 回退顶层 lang；前缀 locale 回退 key 本身（'en' → 'en'）
    const lang = (option.lang ?? (key === 'root' ? config.lang : undefined) ?? key).trim()
    // html dir：显式声明优先；root 缺省回退顶层 dir，其余按 lang 推导
    const dir =
      option.dir === 'rtl' || option.dir === 'ltr'
        ? option.dir
        : key === 'root'
          ? (config.dir ?? dirForLang(lang))
          : dirForLang(lang)
    locales.push({
      key,
      prefix,
      label: option.label ?? key,
      lang,
      dir,
      title: option.title,
      description: option.description,
      nav: option.nav,
      sidebar: option.sidebar,
      footer: option.footer,
    })
  }
  // root 排最前（语言切换顺序、llms 分组顺序），其余保持声明顺序
  locales.sort((a, b) => (a.key === 'root' ? -1 : b.key === 'root' ? 1 : 0))
  const byKey = new Map(locales.map((locale) => [locale.key, locale]))
  return {
    locales,
    byKey,
    multiLocale: true,
    localeDirKeys: locales.filter((locale) => locale.key !== 'root').map((locale) => locale.key),
  }
}

/** 路由 → 所属 locale（首段命中非 root key 即该 locale，否则 root）。 */
export function localeForRoute(locales: ResolvedLocale[], route: string): ResolvedLocale {
  const root = locales[0]
  const first = route.split('/').filter(Boolean)[0] ?? ''
  if (first !== '' && first !== 'root') {
    const found = locales.find((locale) => locale.key === first)
    if (found) return found
  }
  return root
}

/** 去掉 locale 路由前缀：'/en/components/demo' → '/components/demo'，'/en' → '/'。 */
export function stripLocalePrefix(locale: ResolvedLocale, route: string): string {
  if (locale.prefix === '') return route
  if (route === locale.prefix) return '/'
  if (route.startsWith(locale.prefix + '/')) return route.slice(locale.prefix.length)
  return route
}

/**
 * 给站内链接补 locale 前缀（root 不加）：'/components/demo' → '/en/components/demo'，
 * '/' → '/en'（locale 首页路由与 routeFromPath 的目录式约定一致，无尾斜杠）。
 * 已带该前缀 / 外链（http(s):、协议相对 //、mailto:、tel:）/ 锚点 # 原样返回。
 */
export function localeLink(locale: ResolvedLocale, link: string): string {
  if (link === '') return link
  if (
    link.startsWith('#') ||
    link.startsWith('//') ||
    /^(https?|mailto|tel):/i.test(link)
  ) {
    return link
  }
  if (locale.prefix === '') return link
  const absolute = link.startsWith('/') ? link : `/${link}`
  if (absolute === '/') return locale.prefix
  if (absolute === locale.prefix || absolute.startsWith(locale.prefix + '/')) return absolute
  return locale.prefix + absolute
}

/** locale 首页路由：root 为 '/'，前缀 locale 为 `/${key}`。 */
export function localeHomeRoute(locale: ResolvedLocale): string {
  return locale.prefix === '' ? '/' : locale.prefix
}

/* ── locale 生效配置（回退顶层 + 链接加前缀）────────────────── */

/** locale 生效的站点标题（顶栏 / 页面 title 后缀 / og:site_name）。 */
export function effectiveTitle(locale: ResolvedLocale, config: DocsConfig): string {
  return locale.title ?? config.title
}

/** locale 生效的默认描述（页面无 frontmatter description 时回退）。 */
export function effectiveDescription(locale: ResolvedLocale, config: DocsConfig): string {
  return locale.description ?? config.description ?? ''
}

/** locale 生效的顶部导航（链接已加前缀、外链原样）。 */
export function effectiveNav(locale: ResolvedLocale, config: DocsConfig): NavItem[] {
  return (locale.nav ?? config.nav ?? []).map((item) => ({
    text: item.text,
    link: localeLink(locale, item.link),
  }))
}

/** locale 生效的侧栏（链接已加前缀；决定页面顺序、上下页与 llms 分组）。 */
export function effectiveSidebar(locale: ResolvedLocale, config: DocsConfig): SidebarGroup[] {
  return (locale.sidebar ?? config.sidebar).map((group) => ({
    text: group.text,
    items: group.items.map((item) => ({ text: item.text, link: localeLink(locale, item.link) })),
  }))
}

/** locale 生效的页脚（链接已加前缀）。 */
export function effectiveFooter(
  locale: ResolvedLocale,
  config: DocsConfig,
): string | FooterConfig | undefined {
  const footer = locale.footer ?? config.footer
  if (!footer || typeof footer === 'string') return footer
  return {
    text: footer.text,
    links: footer.links?.map((link) => ({ text: link.text, link: localeLink(locale, link.link) })),
  }
}

/* ── 界面文案词表（按 locale.lang 提供，未知语言回落英文）────── */

/** 壳层与产出物里框架自带的界面文案。 */
export interface UiStrings {
  /** 右栏目录标题（「本页目录」）。 */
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
  headingAnchorLabel: string  /** 回到顶部 tooltip。 */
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
  /** 搜索弹层空态文案：初始提示 / 无结果（{query} 占位）/ dev 不可用 / 加载失败。 */
  searchPrompt: string
  searchNoResults: string
  searchUnavailable: string
  searchLoadFailed: string
  /** llms 产出里「不在 sidebar 的页面」分组名。 */
  otherGroup: string
}

const ZH_STRINGS: UiStrings = {
  tocHeading: '本页目录',
  pagerPrev: '上一页',
  pagerNext: '下一页',
  themeLabel: '主题模式',
  themeAuto: '跟随系统',
  themeLight: '浅色',
  themeDark: '深色',
  versionRelease: '查看版本发布',
  headingAnchorLabel: '链接到本节',
  backTop: '回到顶部',
  notFoundTitle: '页面不存在',
  notFoundText: '页面不存在或已被移动。',
  backHome: '返回首页',
  home: '首页',
  breadcrumbLabel: '面包屑',
  footerLinksLabel: '页脚链接',
  skipToContent: '跳转到正文',
  sidebarNavLabel: '站点导航',
  pagerNavLabel: '上一页 / 下一页',
  copy: '复制',
  copyCodeLabel: '复制代码',
  langSwitchLabel: '切换语言',
  searchLabel: '搜索',
  searchTooltip: '搜索文档（Ctrl K）',
  searchPrompt: '输入关键词，搜索站内文档',
  searchNoResults: '未找到与「{query}」相关的内容',
  searchUnavailable: '搜索仅在构建产物（oaspress build / preview）中可用',
  searchLoadFailed: '搜索加载失败，请稍后重试',
  otherGroup: '其他',
}

const EN_STRINGS: UiStrings = {
  tocHeading: 'On this page',
  pagerPrev: 'Previous',
  pagerNext: 'Next',
  themeLabel: 'Theme mode',
  themeAuto: 'Auto',
  themeLight: 'Light',
  themeDark: 'Dark',
  versionRelease: 'View releases',
  headingAnchorLabel: 'Link to this section',
  backTop: 'Back to top',
  notFoundTitle: 'Page not found',
  notFoundText: 'Page not found or has been moved.',
  backHome: 'Back to home',
  home: 'Home',
  breadcrumbLabel: 'Breadcrumb',
  footerLinksLabel: 'Footer links',
  skipToContent: 'Skip to content',
  sidebarNavLabel: 'Site navigation',
  pagerNavLabel: 'Previous / next pages',
  copy: 'Copy',
  copyCodeLabel: 'Copy code',
  langSwitchLabel: 'Switch language',
  searchLabel: 'Search',
  searchTooltip: 'Search docs (Ctrl K)',
  searchPrompt: 'Type keywords to search the docs',
  searchNoResults: 'No results for "{query}"',
  searchUnavailable: 'Search is only available in the built site (oaspress build / preview)',
  searchLoadFailed: 'Failed to load search, please try again later',
  otherGroup: 'Other',
}

const STRING_SETS: Record<string, UiStrings> = {
  zh: ZH_STRINGS,
  en: EN_STRINGS,
}

/**
 * 按语言取界面文案：精确命中 → 语言主前缀命中（'zh-CN' → zh、'en-US' → en）→
 * 回落英文（内置词表未知语言一律回落英文，见 README「界面文案」）。
 */
export function uiStrings(lang: string): UiStrings {
  const normalized = (lang || '').trim()
  if (normalized !== '') {
    if (normalized in STRING_SETS) return STRING_SETS[normalized]!
    const base = normalized.split('-')[0] ?? ''
    if (base in STRING_SETS) return STRING_SETS[base]!
  }
  return EN_STRINGS
}
