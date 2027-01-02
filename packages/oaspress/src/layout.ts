/**
 * HTML layout：站点壳层由 oas-ui 组件构成
 * （oas-app-bar / oas-sidenav / oas-drawer / oas-anchor / oas-select），
 * 主题初始化脚本内联防闪烁。
 * main 带 tabindex="-1"：客户端路由换页后程序化聚焦，提示读屏器焦点位移。
 *
 * 侧栏导航（组件驱动）：渲染 `<oas-sidenav>` 宿主，内部 DOM 与样式由
 * `@oas-ui/ui/navigation/sidenav/render` 的 `renderSidenavHtml` +
 * `renderSidenavStyleTag` 在构建期直出（服务端渲染纪律：无 JS 时所有链接可见
 * 可点、分组面板全展开；head 中每页恰好一份 `style[data-oas-sidenav-style]`）。
 * 浏览器加载 `@oas-ui/ui/navigation/sidenav` 组件后**原位接管**已有子树（保留
 * 节点身份、不重建 DOM），按 `expanded` 属性同步分组开合、按 `value` 同步当前页
 * `aria-current="page"`（至多一个）。移动端（≤768px）桌面侧栏列隐藏，同一渲染
 * 函数输出进 body 末尾的 oas-drawer 抽屉（顶栏汉堡钮开合，SPA 换页前由客户端
 * 收起）。
 *
 * 文字方向：`<html lang dir>` 按当前 locale 取值（显式 dir 优先，缺省按 lang
 * 推导）；body 首元素渲染「跳转到正文」skip link。
 *
 * 多语言：按路由所属 locale 取生效的 title / nav / sidebar / footer（链接自动
 * 加前缀）与界面文案词表；多语言时顶栏渲染语言切换控件（外观由 `langSwitch`
 * 配置：'dropdown' 无边框文字下拉 oas-select，'icon' 图标按钮 + oas-dropdown
 * 菜单，气泡箭头带 arrow-point-at-center 精确指向触发图标中心，展开方式由
 * switchTrigger 控制：'click' 仅点击（默认），'hover' 悬停 + 点击混合（顶栏
 * 导航分组下拉共用该配置）；data-routes 携带各语言路由清单供客户端做 SPA 换页存在性判定）。
 *
 * 主题三态：顶栏渲染主题模式控件（外观由 `themeSwitch` 配置：'dropdown'
 * 无边框文字下拉，'icon' 太阳/月亮图标按钮 + oas-dropdown 三态菜单，同样带
 * arrow-point-at-center 指向触发图标中心并跟随 switchTrigger 的展开方式；选项
 * 词表：跟随系统 / 浅色 / 深色），
 * 持久化 localStorage `oaspress:theme`（值 auto | light | dark，历史 'dark' /
 * 'light' 存储值自然兼容）；THEME_BOOT 内联脚本按「存储值 + 系统偏好」在首帧
 * 前应用 dark 类防闪烁，auto 态的系统偏好变化由客户端监听响应。
 *
 * 站内搜索：顶栏渲染搜索入口（原生 button），body 末尾渲染 oas-command 搜索弹层
 * （单例，SPA 换页不替换）；正文区声明 data-pagefind-body、404 页声明
 * data-pagefind-ignore，构建期由 Pagefind 按声明建索引（见 search-index.ts）。
 *
 * 子路径部署（config.base）：内部核心路由计算（pager / 面包屑 / aria-current 匹配、
 * locale 与版本前缀推导）全部用核心路由严格相等；只在「最终输出 URL」位置
 * （品牌 / 导航 / 侧栏 / pager / 面包屑 / hero / favicon / 徽标 / 自定义 head 的
 * 站内地址等）统一套 withBase 前缀。`<html data-base>` 恒输出（空串 = 根路径），
 * 客户端据此剥离 location.pathname 的 base 前缀后再做核心路由判断。
 */

import {
  renderSidenavHtml,
  renderSidenavStyleTag,
  type SidenavItem,
} from '@oas-ui/ui/navigation/sidenav/render'

import { absolutePageUrl, normalizeSiteUrl, renderSeoHead } from './seo.js'
import { encodeRoutePath } from './base.js'
import { SPACING_VAR_NAMES, normalizeSpacing } from './config.js'
import { withBase } from './base.js'
import { formatPostDate } from './blog.js'
import { escapeHtml } from './markdown.js'
import { LANG_ICON_SVG, MOON_ICON_SVG, SUN_ICON_SVG } from './theme-icons.js'
import {
  effectiveDescription,
  effectiveFooter,
  effectiveNav,
  effectiveSidebar,
  effectiveTitle,
  effectiveUiStrings,
  localeForRoute,
  localeHomeRoute,
  resolveLocales,
  stripLocalePrefix,
  type LocaleInfo,
  type ResolvedLocale,
} from './i18n.js'
import type {
  DocsConfig,
  FeatureItem,
  HeadTag,
  Heading,
  HeroConfig,
  NavItem,
  PagerLink,
  PagerOverride,
  RenderedPage,
  SidebarGroup,
  UiStrings,
} from './types.js'
import type { VersionMenuEntry } from './versions.js'

/** 站点标题图片（社交链接内置图标）：原创简洁几何 SVG，viewBox 24×24。 */
const SOCIAL_ICONS: Record<string, string> = {
  // git 分叉图形（仓库 / 代码托管语义）
  github:
    '<circle cx="6" cy="6" r="2.2"/><circle cx="6" cy="18" r="2.2"/><circle cx="17" cy="8" r="2.2"/><path d="M6 8.2v7.6"/><path d="M17 10.2c0 3.4-3.2 3.6-5.4 4.2-1.6.4-2.8 1-3.2 2.3"/>',
  // 另一种分叉走向（仓库 / 代码托管语义，双源汇流）
  gitlab:
    '<circle cx="6" cy="6" r="2.2"/><circle cx="6" cy="18" r="2.2"/><circle cx="18" cy="6" r="2.2"/><path d="M6 8.2v7.6"/><path d="M16 7.5c-1 3.8-4.6 5-6.8 6.4"/>',
  // 两条交叉斜线（简讯 / 短内容平台语义）
  x: '<path d="M5 5l14 14"/><path d="M19 5L5 19"/>',
  // 对话气泡 + 两点（社区 / 聊天语义）
  discord:
    '<path d="M7 18c-2.2 0-3.5-1.6-3.5-3.6 0-4 2-8.4 4.6-8.4 1 0 1.7.5 2.3.8h3.2c.6-.3 1.3-.8 2.3-.8 2.6 0 4.6 4.4 4.6 8.4 0 2-1.3 3.6-3.5 3.6-.9 0-1.7-.5-2.1-1.3H9.1c-.4.8-1.2 1.3-2.1 1.3Z"/><circle cx="9.3" cy="12.5" r="1" fill="currentColor" stroke="none"/><circle cx="14.7" cy="12.5" r="1" fill="currentColor" stroke="none"/>',
}

/** 站点标题图片安全 SVG 外框（统一 viewBox / 尺寸 / 描边，内容为原创几何）。 */
function socialIconSvg(icon: string): string {
  const shapes = SOCIAL_ICONS[icon]
  if (shapes === undefined) return ''
  return (
    `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor"` +
    ` stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${shapes}</svg>`
  )
}

/**
 * 顶栏社交链接（导航之后、版本徽标之前；与 `.docs-nav-link` 一致落在
 * `oas-app-bar` 的 trailing 插槽）。icon 命中内置键渲染几何 SVG，否则渲染文字；
 * `aria-label` 取 label ?? text（必非空可读名称），一律新窗口打开。
 */
export function renderSocialLinks(
  links: NonNullable<DocsConfig['socialLinks']>,
  base?: DocsConfig['base'],
): string {
  return links
    .map((link) => {
      const label = escapeHtml(link.label ?? link.text)
      const iconSvg = link.icon !== undefined ? socialIconSvg(link.icon) : ''
      const inner = iconSvg !== '' ? iconSvg : `<span class="docs-social-text">${escapeHtml(link.text)}</span>`
      return (
        `<a class="docs-social-link${iconSvg === '' ? ' docs-social-link-text' : ''}" slot="trailing" href="${escapeHtml(withBase(base, link.link))}"` +
        ` aria-label="${label}" title="${label}" target="_blank" rel="noopener noreferrer">${inner}</a>`
      )
    })
    .join('\n    ')
}

/**
 * 页面标题模板规则（页级含 false 优先 > 配置级含 false > 默认拼接）：
 * - 生效值 `false` 或空字符串 → 只返回页面标题；
 * - 非空字符串含 `%s` → `%s` 替换为页面标题；不含 `%s` → 返回模板本身（完整自定义）；
 * - 均未配置 → 保持默认 `页面标题 · 站点标题`（历史行为一字不变）。
 */
export function applyTitleTemplate(
  title: string,
  template: string | false | undefined,
  siteTitle: string,
): string {
  if (template === undefined) return `${title} · ${siteTitle}`
  if (template === false || template === '') return title
  return template.includes('%s') ? template.split('%s').join(title) : template
}

/**
 * 渲染 head 标签（站点级 scope='config' / 页级 scope='page'）：
 * 每个标签强制带 `data-oas-head` 与 `data-oas-head-config|page` 标记属性
 * （用户 attrs 同名属性被覆盖，保证 SPA 同步可识别）；属性值转义输出；
 * script 内容转义 `<` 防 `</script>` 逃逸，style 拒绝 `</style`，其它按文本转义。
 */
export function renderHeadTags(tags: HeadTag[] | undefined, scope: 'config' | 'page'): string {
  if (tags === undefined || tags.length === 0) return ''
  const scopeAttr = scope === 'config' ? 'data-oas-head-config' : 'data-oas-head-page'
  return tags
    .map(([tag, attrs, content]) => {
      const merged: Record<string, string | number | boolean> = { ...attrs, 'data-oas-head': '', [scopeAttr]: '' }
      const attrsHtml = Object.entries(merged)
        .map(([name, value]) => ` ${name}="${escapeHtml(String(value))}"`)
        .join('')
      let inner = ''
      if (content !== undefined) {
        if (tag === 'script') inner = content.replace(/</g, '\\u003c')
        else if (tag === 'style') inner = content.replace(/<\/style/gi, '<\\/style')
        else inner = escapeHtml(content)
      }
      return `<${tag}${attrsHtml}${inner !== '' ? `>${inner}</${tag}>` : ' />'}`
    })
    .join('\n  ')
}

/**
 * 页级上下页覆写计算（`PagerOverride` 三种形态）：
 * - `false` → null（隐藏该方向）；
 * - 非空字符串 = 链接地址：原方向有页面时保留默认文案只改链接，无页面时以该
 *   字符串同时作为文案与链接（有明确链接仍可渲染）；
 * - 对象：逐字段覆盖默认推导值，最终 link 为空 → null；
 * - `undefined` → 默认推导 item。
 */
export function applyPagerOverride(
  fallback: PagerLink | null,
  override: PagerOverride | undefined,
): PagerLink | null {
  if (override === undefined) return fallback
  if (override === false) return null
  if (typeof override === 'string') {
    if (fallback !== null) return { text: fallback.text, link: override }
    return { text: override, link: override }
  }
  const link = override.link ?? fallback?.link
  if (typeof link !== 'string' || link === '') return null
  const text = override.text ?? fallback?.text ?? link
  return { text, link }
}

/**
 * outline 目录过滤：`false` → 空数组（隐藏目录）；整数 → 只保留该层级；
 * `[min, max]` → 保留闭区间层级；`undefined` / `true` / 非法形态 → 原始标题
 * （默认行为）。过滤结果为空时同样视为隐藏。
 */
export function applyOutlineFilter(
  headings: Heading[],
  outline: RenderedPage['outline'],
): { headings: Heading[]; off: boolean } {
  if (outline === undefined || outline === true) return { headings, off: false }
  if (outline === false) return { headings: [], off: true }
  if (typeof outline === 'number') {
    const filtered = headings.filter((heading) => heading.level === outline)
    return { headings: filtered, off: filtered.length === 0 }
  }
  if (Array.isArray(outline) && outline.length === 2) {
    const [min, max] = outline
    const filtered = headings.filter((heading) => heading.level >= min && heading.level <= max)
    return { headings: filtered, off: filtered.length === 0 }
  }
  return { headings, off: false }
}

/** 外链守卫：http(s) 开头 → 新窗口打开（站内路由由客户端 SPA 接管，不加 target）。 */
function externalLinkAttrs(link: string): string {
  return /^https?:/i.test(link) ? ' target="_blank" rel="noopener noreferrer"' : ''
}

/**
 * 子路径部署（`config.base`）head 标签视图：`link[href]` / `script[src]` 里以
 * `/` 开头的站内地址统一套 base 前缀（外链与协议相对地址原样）；`meta` 等其他
 * 标签不动。未配置 base 时原样返回，行为一字不变。
 */
function headTagsWithBase(
  tags: HeadTag[] | undefined,
  base: DocsConfig['base'],
): HeadTag[] | undefined {
  if (tags === undefined || tags.length === 0 || base === undefined) return tags
  return tags.map(([tag, attrs, content]) => {
    if ((tag !== 'link' && tag !== 'script') || attrs === undefined) return [tag, attrs, content]
    const next: Record<string, string | number | boolean> = { ...attrs }
    for (const attrName of ['href', 'src']) {
      const value = next[attrName]
      if (typeof value === 'string' && value.startsWith('/') && !value.startsWith('//')) {
        next[attrName] = withBase(base, value)
      }
    }
    return [tag, next, content]
  })
}

/** 侧栏数据视图模型（分组 + 子项），供消费方复用；站点侧栏渲染走 renderSidebarNav（`<oas-sidenav>`）。 */
export interface SidebarVm {
  label: string
  value: string
  icon?: string
  children: Array<{ label: string; value: string; icon?: string }>
}

/** 锚点组件的 items 视图模型（h2 顶层 + h3 子级）。 */
export interface AnchorVm {
  href: string
  title: string
  children?: AnchorVm[]
}

/** 页面资源标签（dev 与 build 两种来源）。 */
export interface PageAssets {
  /** 客户端入口脚本路径（页面相对 / 站点绝对）。 */
  scripts: string[]
  /** 样式表路径（dev 为 /docs.css 合成样式，build 为 Vite 抽取的 hash css）。 */
  styles: string[]
}

/** blog 文章页 meta（v0.1.3）：layout 在正文前注入标题 h1 + 日期 / 标签 / 草稿徽标。 */
export interface BlogPostLayoutMeta {
  date: Date
  tags: string[]
  /** 标签链接基路由（如 /posts、/en/posts）。 */
  tagBase: string
  /** dev 草稿：徽标 + noindex（ssg 侧传 noindex）。 */
  draft: boolean
}

export interface LayoutInput extends RenderedPage {
  /** 归一化配置（title 必为字符串，见 normalizeUserConfig 兜底）。 */
  config: DocsConfig & { title: string }
  assets: PageAssets
  pager: { prev: PagerLink | null; next: PagerLink | null }
  /** 覆盖正文内容（如 404 页）：直接替换 bodyHtml 渲染。 */
  bodyOverride?: string
  /** blog 文章页（v0.1.3）：正文前注入「标题 h1 + 日期 / 标签 meta 块」（草稿加徽标）。 */
  blogPost?: BlogPostLayoutMeta
  /**
   * 侧栏当前激活项（渲染 aria-current="page" 与分组初始展开）。缺省取 route；
   * 404 页等「当前页并不存在」的场景传空字符串——侧栏不展开任何分组、
   * 不标注任何 aria-current。
   */
  sidebarActive?: string
  /**
   * 每页 markdown 镜像 alternate 的显式 href（真实源文件推导，如 `/components/index.md`）。
   * 缺省由 seo 层按 route 推导；404 页等无源文件信息的场景无需传入。
   */
  markdownHref?: string
  /**
   * 每个语言的路由清单（key = locale key）。多语言时用于：
   * 语言切换的存在性判定（data-routes）与 hreflang alternate 链接。
   * 缺省视为单语言。
   */
  localeRoutes?: Record<string, string[]>
  /**
   * 渲染顶栏搜索入口与搜索弹层（缺省取 `config.search !== false`）。
   * dev 保持默认（true）：入口可见，配合 searchReady / searchDev 给可用的
   * dev 搜索（后台索引 + 准备中提示）。
   */
  searchUi?: boolean
  /**
   * 搜索索引已就绪可加载（build：`dist/pagefind/` 已随构建产出；dev：后台
   * 轻量索引由 dev 中间件服务 `/pagefind/*`）：渲染 data-search-src，客户端
   * 据此动态加载索引；缺省（false）客户端给「不可用」提示。
   */
  searchReady?: boolean
  /**
   * dev 模式标记：搜索命令元素带 data-search-dev，客户端索引加载失败时不作
   * 永久失败（dev 启动后台建索引存在窗口期，允许下次输入重试 + 「准备中」提示）。
   * 仅 dev 传 true。
   */
  searchDev?: boolean
  /** 整页不进搜索索引（404 页）：body 加 data-pagefind-ignore，且正文不加 data-pagefind-body。 */
  searchIgnore?: boolean
  /** 整页不收录（404 页）：head 输出 `<meta name="robots" content="noindex">`。 */
  noindex?: boolean
  /**
   * 页面元信息扩展（「编辑此页 / 最后更新」）：由 ssg / dev 按源文件解析后传入。
   * 404 页等无源文件的页面不传（不渲染对应内容）。
   */
  pageMeta?: { editLinkHref?: string; lastUpdatedMs?: number }
  /**
   * 插件 `transformHead` 产出的额外 head 标签（`DocsConfig.plugins`）。
   * 渲染位置在配置级 `head` 与插件静态 / 按需 head 之后、页级 frontmatter
   * `head` 之前；复用 scope='config' 的同步标记（`data-oas-head-config`），
   * SPA 换页时非 script 标签自动同步、script 不重复执行。
   */
  extraHead?: HeadTag[]
  /**
   * 插件全站 head（plugins[].head 合并，scope='config'）。渲染位置紧跟
   * 配置级 `head` 之后、插件按页 head 之前（声明式 head 在编程钩子之前，
   * plugins[].transformHead 保有最终调整机会）。
   */
  pluginHead?: HeadTag[]
  /**
   * 插件按需 head（plugins[].pageHead(env) 合并，scope='page'）。渲染位置在
   * 插件全站 head 之后、plugins[].transformHead 之前；SPA 换页随新页 head
   * 自动同步（非 script 替换、script 不重复执行）。
   */
  pluginPageHead?: HeadTag[]
  /**
   * 面包屑根节点与品牌链接（sidebar-first 骨架）的链接覆写。多版本站点的
   * 版本页传「版本首页路由」（如 `/v0.1`、`/en/v0.1`），面包屑首项与品牌
   * 链接指向版本首页而非语言首页；缺省仍用 `localeHomeRoute(locale)`，
   * 主站页面与 404 完全不传 → 现有行为一字不变。
   */
  homeHrefOverride?: string
  /**
   * 顶栏版本切换下拉数据（站点配置了有效 `versions` 时由调用方传入）：
   * `items` 为菜单项（第 0 项固定当前主版本），`current` 为当前页所属版本的
   * 菜单项 value（宿主 value，勾选态与触发器文字依据），`prefixes` 为本地
   * 版本 prefix 成员清单（供客户端 SPA 换页后判断当前路径所属版本前缀用；
   * 与菜单项下标无一一对应关系，客户端按目标 URL 命名空间匹配），
   * `locales` 为 locale 前缀段清单。传入后替代原 `version` 文字徽标；
   * 缺省时保持原徽标渲染一字不变。
   */
  versionDropdown?: {
    items: VersionMenuEntry[]
    current: string
    prefixes: string[]
    locales: string[]
  }
}

/** 主题初始化：早于首帧应用 dark 类，避免闪烁。
 * 存储值 auto | light | dark（历史 'dark' / 'light' 存储值与三态值一致）；
 * 无存储视为 auto（跟随系统）。
 * 末尾写 html[data-oaspress-js]：JS 可用标记（首帧前生效），供基线样式的
 * 「懒加载组件升级前防裸奔」规则（:not(:defined) 预隐藏）做启用门控——
 * 禁 JS 环境无该标记，内容保持 SSR 全展开。 */
const THEME_BOOT =
  "try{var k='oaspress:theme';var s=localStorage.getItem(k);var m=(s==='dark'||s==='light'||s==='auto')?s:'auto';if(m==='dark'||(m==='auto'&&matchMedia('(prefers-color-scheme: dark)').matches)){document.documentElement.classList.add('dark')}}catch(e){}document.documentElement.setAttribute('data-oaspress-js','')"

/** 单引号属性里安全放 JSON：转义 & 与 '。 */
function jsonAttr(value: unknown): string {
  return JSON.stringify(value).replace(/&/g, '&amp;').replace(/'/g, '&#39;')
}

/**
 * `config.spacing` → `<style data-docs-spacing>`（内部再做一次白名单归一并走 HTML 转义，
 * 不依赖调用方已过滤）。只输出已配置且合法的键，未配置的键交给 site.css 的 var() 默认值，
 * 未配置站点的几何与历史版本逐像素一致。
 * 选择器用 `html:root` 提高一级特异性：dev 下 Vite 运行时注入的 site.css 副本（含 :root
 * 默认列宽）晚于本标签进 head，同特异性会被它覆盖——html:root 始终胜出。
 * 无合法键时输出空串（head 不留空标签）。
 */
function renderSpacingStyle(raw: DocsConfig['spacing']): string {
  const spacing = normalizeSpacing(raw, false)
  if (!spacing) return ''
  const declarations: string[] = []
  for (const key of Object.keys(SPACING_VAR_NAMES) as Array<keyof typeof SPACING_VAR_NAMES>) {
    const value = spacing[key]
    if (value === undefined) continue
    declarations.push(`${SPACING_VAR_NAMES[key]}: ${escapeHtml(value)};`)
  }
  if (declarations.length === 0) return ''
  return `<style data-docs-spacing>html:root { ${declarations.join(' ')} }</style>`
}

/** 路由深度 → 资源相对前缀（'/'→''，'/guide/authoring'→'../../'）。 */
export function relPrefix(route: string): string {
  const depth = route.split('/').filter(Boolean).length
  return depth === 0 ? '' : '../'.repeat(depth)
}

/** 侧栏配置 → 侧栏数据视图模型（分组 + 子项，供消费方复用）。 */
export function buildSidebarVm(sidebar: SidebarGroup[]): SidebarVm[] {
  return sidebar.map((group, index) => ({
    label: group.text,
    value: `__group_${index}`,
    ...(group.icon !== undefined ? { icon: group.icon } : {}),
    children: group.items.map((item) => ({
      label: item.text,
      value: item.link,
      ...(item.icon !== undefined ? { icon: item.icon } : {}),
    })),
  }))
}

/**
 * 侧栏配置 → oas-sidenav 条目数据（分组 = 带 children 的条目，叶子 = 链接条目）：
 * - 分组 value = `__g_<下标>`（稳定分组键，与 expanded 属性同源）；
 * - 叶子 value / href = 配置 link，外链 http(s) 补 `target="_blank" rel="noopener noreferrer"`；
 * - icon 仅非空字符串才带（组件查图标运行时渲染，未知名字不渲染图标位）。
 */
export function buildSidenavItems(sidebar: SidebarGroup[]): SidenavItem[] {
  return sidebar.map((group, i) => ({
    label: group.text,
    value: `__g_${i}`,
    ...(group.icon ? { icon: group.icon } : {}),
    children: group.items.map((item) => ({
      label: item.text,
      value: item.link,
      href: item.link,
      ...(item.icon ? { icon: item.icon } : {}),
      ...(/^https?:/i.test(item.link) ? { target: '_blank', rel: 'noopener noreferrer' } : {}),
    })),
  }))
}

/**
 * 侧栏配置 → `<oas-sidenav>` 宿主标签（组件驱动，SSR 直出完整 DOM 与链接）：
 * - 宿主携带公开属性 `items` / `value` / `expanded` / `label`，浏览器端组件按需
 *   （`@oas-ui/ui/navigation/sidenav`）升级后原位接管（不重建 DOM、节点身份不变），
 *   分组独立开合、当前页 `aria-current="page"`（至多一个）与可读名称全部由组件
 *   增量同步；
 * - 子节点 = `renderSidenavHtml` 直出的 `<nav class="oas-sidenav-nav">` 子树：
 *   无 JS 时全部链接可见可点（SSR 不写 inert、面板全展开），样式由 head 中的
 *   `renderSidenavStyleTag()` 提供；
 * - 首帧水合对齐：给不在 `expanded` 集合中的分组 `<li>` 注入 `data-docs-initial-collapsed`
 *   布尔属性（仅作基线样式「JS 可用时升级前预收起」的钩子；无 JS 环境无
 *   `html[data-oaspress-js]` 标记，规则不生效，面板保持 SSR 全展开）。注入用精确
 *   开标签串替换且出现次数 ≠1 时跳过（绝不误改其它节点）；SSR 的 `aria-expanded`、
 *   `inert` 与面板 DOM 一律不改，无 JS 契约不变。
 * - `expanded` 初始只含当前页所在分组（首个命中组，至多一个）；activeRoute 为空
 *   （404 页等场景）→ 空数组（不展开任何分组、不标注 aria-current）；
 * - `ns` 决定宿主 id 与内部 id 前缀（`idPrefix` 与 SSR 子树 `data-id-prefix` 同源，
 *   组件升级后重建也保持一致）：桌面 'ds' → id="docs-nav-desktop"
 *   data-docs-nav="desktop"；抽屉 'dn' → id="docs-nav-drawer-nav"
 *   data-docs-nav="drawer"（router 靠 data-docs-nav 配对同步公开属性）；
 * - `treeLines = true` 时在宿主标签输出 `tree-lines` 布尔属性（站点配置
 *   `sidebarTreeLines` 透传）：分组竖向连接线为纯样式属性选择器驱动，SSR 子树
 *   结构与属性无关，无 JS 时同样生效；换页时 router 只同步 items/label/value/
 *   expanded，该属性天然保留。
 */
export function renderSidebarNav(
  sidebar: SidebarGroup[],
  activeRoute: string,
  navLabel: string,
  ns: string,
  treeLines: boolean = false,
): string {
  const isDesktop = ns === 'ds'
  const navKind = isDesktop ? 'desktop' : 'drawer'
  const hostId = isDesktop ? 'docs-nav-desktop' : 'docs-nav-drawer-nav'
  const items = buildSidenavItems(sidebar)
  const activeGroup = sidebar.findIndex(
    (group) => activeRoute !== '' && group.items.some((item) => item.link === activeRoute),
  )
  const initialExpanded = activeGroup >= 0 ? [`__g_${activeGroup}`] : []
  const inner = renderSidenavHtml({
    items,
    value: activeRoute,
    expanded: initialExpanded,
    label: navLabel,
    idPrefix: hostId,
  })
  // 首帧水合对齐：初始收起分组注入 data-docs-initial-collapsed 布尔属性（见上方 JSDoc）。
  // 精确开标签串与上游 SSR 输出逐字符一致（__g_<i> 不含需转义字符）；出现次数 ≠1 视为
  // 结构意外变化，跳过注入保底（宁可少一次优化，绝不误改其它节点）。
  let alignedInner = inner
  for (let i = 0; i < sidebar.length; i++) {
    const groupKey = `__g_${i}`
    if (initialExpanded.includes(groupKey)) continue
    const openTag = `<li class="oas-sidenav-group" data-group-key="${groupKey}">`
    if (alignedInner.split(openTag).length !== 2) continue
    alignedInner = alignedInner.replace(
      openTag,
      `<li class="oas-sidenav-group" data-docs-initial-collapsed data-group-key="${groupKey}">`,
    )
  }
  const treeLinesAttr = treeLines ? ' tree-lines' : ''
  return (
    `<oas-sidenav id="${hostId}" data-docs-nav="${navKind}" class="docs-sidenav"${treeLinesAttr}` +
    ` label="${escapeHtml(navLabel)}" value="${escapeHtml(activeRoute)}"` +
    ` expanded='${jsonAttr(initialExpanded)}' items='${jsonAttr(items)}'>${alignedInner}</oas-sidenav>`
  )
}

/** 页面标题 → 锚点组件 items（h2 顶层、h3 挂子级）。 */
export function buildAnchorVm(headings: Heading[]): AnchorVm[] {
  const result: AnchorVm[] = []
  for (const heading of headings) {
    if (heading.level === 2) {
      result.push({ href: `#${heading.slug}`, title: heading.text })
    } else if (heading.level === 3) {
      const parent = result[result.length - 1]
      if (parent !== undefined) {
        parent.children = parent.children ?? []
        parent.children.push({ href: `#${heading.slug}`, title: heading.text })
      } else {
        // 前导 h3（其前没有任何 h2）：提升为顶层项，后续 h3 挂其下直到遇到 h2——
        // `outline: 3` 只收录 h3 时前导 h3 不会凭空消失；默认 h2+h3 序列行为不变
        result.push({ href: `#${heading.slug}`, title: heading.text })
      }
    }
  }
  return result
}

/** 按 sidebar 顺序推导上一页 / 下一页（sidebar 链接应已按 locale 加前缀）。 */
export function buildPager(
  sidebar: SidebarGroup[],
  route: string,
): { prev: PagerLink | null; next: PagerLink | null } {
  const flat: PagerLink[] = []
  for (const group of sidebar) {
    for (const item of group.items) flat.push({ text: item.text, link: item.link })
  }
  const index = flat.findIndex((item) => item.link === route)
  if (index < 0) return { prev: null, next: null }
  return {
    prev: index > 0 ? flat[index - 1] : null,
    next: index < flat.length - 1 ? flat[index + 1] : null,
  }
}

/** 面包屑项（label + 可选链接；当前页不带链接）。 */
export interface BreadcrumbCrumb {
  label: string
  href?: string
}

export interface BreadcrumbInput {
  /** 当前 locale 生效的侧栏（链接已加前缀）。 */
  sidebar: SidebarGroup[]
  /** 当前 locale 生效的顶部导航（链接已加前缀）。 */
  nav: NavItem[]
  route: string
  pageTitle: string
  /** 面包屑根节点文案（首页 / Home）。 */
  homeLabel: string
  /** 面包屑根节点链接（locale 首页路由）。 */
  homeHref: string
}

/**
 * 由 sidebar / nav 配置推导当前页面包屑：首页 / 分组名 / 页面标题。
 * locale 首页不渲染面包屑（首页即层级顶部）；页不在 sidebar 时回退 nav
 * （含导航分组子项），仍找不到则回退页面标题。
 */
export function buildBreadcrumb(input: BreadcrumbInput): BreadcrumbCrumb[] {
  if (input.route === input.homeHref) return []
  const crumbs: BreadcrumbCrumb[] = [{ label: input.homeLabel, href: input.homeHref }]
  for (const group of input.sidebar) {
    const item = group.items.find((candidate) => candidate.link === input.route)
    if (item) {
      crumbs.push({ label: group.text }, { label: item.text })
      return crumbs
    }
  }
  for (const navItem of input.nav) {
    if (navItem.link === input.route) {
      crumbs.push({ label: navItem.text })
      return crumbs
    }
    const child = navItem.items?.find((candidate) => candidate.link === input.route)
    if (child) {
      crumbs.push({ label: navItem.text }, { label: child.text })
      return crumbs
    }
  }
  crumbs.push({ label: input.pageTitle })
  return crumbs
}

/** 页脚 HTML：字符串或 { text, links }（链接已按 locale 加前缀），未配置输出空串。
 * `base` 为子路径部署前缀（可选）：站内链接输出时统一套前缀，外链原样。 */
export function renderFooter(
  footer: string | DocsConfig['footer'],
  linksLabel: string = '页脚链接',
  base?: DocsConfig['base'],
): string {
  if (!footer) return ''
  const text = typeof footer === 'string' ? footer : (footer.text ?? '')
  const links = typeof footer === 'string' ? [] : (footer.links ?? [])
  const textHtml = text ? `<p class="docs-footer-text">${escapeHtml(text)}</p>` : ''
  const linksHtml =
    links.length > 0
      ? `<nav class="docs-footer-links" aria-label="${escapeHtml(linksLabel)}">${links
          .map(
            (link) =>
              `<a href="${escapeHtml(withBase(base, link.link))}"${/^https?:/i.test(link.link) ? ' target="_blank" rel="noopener noreferrer"' : ''}>${escapeHtml(link.text)}</a>`,
          )
          .join('')}</nav>`
      : ''
  if (!textHtml && !linksHtml) return ''
  return `<footer class="docs-footer">${textHtml}${linksHtml}</footer>`
}

/**
 * 语言切换控件（多语言时渲染），外观按 `mode` 二选一：
 * - `'dropdown'`（默认）：oas-select 无边框文字下拉承载选项与当前值；
 * - `'icon'`：语言图标按钮（「文A」翻译字形）+ oas-dropdown 菜单，菜单项复用同一份
 *   `{ label, value }` 选项数组；气泡箭头恒带 `arrow-point-at-center` 精确指向触发
 *   图标中心，展开触发方式由 `switchTrigger` 控制（`'click'` 仅点击，缺省不设
 *   trigger 属性；`'hover'` 设 `trigger="click hover"` 悬停 + 点击混合，触屏自动
 *   改 tap 切换）。
 * 两种外观都在宿主上带 `data-lang-switcher` 与 `data-routes`（各语言路由清单），
 * 客户端据此判定目标翻译页是否存在（存在 → 前缀互换 SPA 换页；不存在 → 跳目标语言首页）。
 */
function renderLangSwitch(
  locales: LocaleInfo,
  currentKey: string,
  localeRoutes: Record<string, string[]> | undefined,
  switchLabel: string,
  mode: 'dropdown' | 'icon' = 'dropdown',
  switchTrigger: 'click' | 'hover' = 'click',
): string {
  if (!locales.multiLocale) return ''
  const options = locales.locales.map((locale) => ({ label: locale.label, value: locale.key }))
  const routes: Record<string, string[]> = {}
  for (const locale of locales.locales) {
    routes[locale.key] = localeRoutes?.[locale.key] ?? []
  }
  if (mode === 'icon') {
    const triggerAttr = switchTrigger === 'hover' ? ' trigger="click hover"' : ''
    return (
      `<oas-dropdown class="docs-lang-icon-dropdown" slot="trailing" placement="bottom-end"` +
      ` arrow-point-at-center${triggerAttr} value="${escapeHtml(currentKey)}" items='${jsonAttr(options)}'` +
      ` data-lang-switcher data-routes='${jsonAttr(routes)}'` +
      ` aria-label="${escapeHtml(switchLabel)}">` +
      `<button type="button" class="docs-icon-trigger docs-lang-icon-trigger"` +
      ` aria-label="${escapeHtml(switchLabel)}" title="${escapeHtml(switchLabel)}">${LANG_ICON_SVG}</button>` +
      `</oas-dropdown>`
    )
  }
  return (
    `<oas-select id="docs-lang-switch" slot="trailing" size="small" auto-width variant="borderless"` +
    ` options='${jsonAttr(options)}' value="${escapeHtml(currentKey)}"` +
    ` data-lang-switcher data-routes='${jsonAttr(routes)}' aria-label="${escapeHtml(switchLabel)}"></oas-select>`
  )
}

/**
 * 版本徽标（配置了 version 才渲染）：导航链接之后、搜索入口之前。
 * 字符串配置 = 纯文本徽标；对象带 href 时渲染为链接（外链 http(s) 自动
 * target="_blank" rel="noopener noreferrer"，站内路由走 SPA）。
 * aria：纯文本徽标文本自明；链接补「版本号 · 查看版本发布」完整可读名称。
 */
function renderVersionBadge(
  version: DocsConfig['version'],
  releaseLabel: string,
  base?: DocsConfig['base'],
): string {
  if (!version) return ''
  const text = typeof version === 'string' ? version : version.text
  const href = typeof version === 'string' ? undefined : version.href
  if (!href) {
    return `<span class="docs-version" slot="trailing">${escapeHtml(text)}</span>`
  }
  const external = /^https?:/i.test(href)
  const attrs = external ? ' target="_blank" rel="noopener noreferrer"' : ''
  const ariaLabel = `${text} · ${releaseLabel}`
  return (
    `<a class="docs-version" slot="trailing" href="${escapeHtml(withBase(base, href))}"${attrs}` +
    ` aria-label="${escapeHtml(ariaLabel)}">${escapeHtml(text)}</a>`
  )
}

/**
 * 顶栏版本切换下拉（站点配置了有效 `versions` 时替代版本徽标）：
 * - `oas-dropdown` 宿主 + 原生按钮触发器（复用 `.docs-version` pill 视觉 +
 *   chevron 下拉感，≤768px 同步隐藏）；菜单当前项按宿主 `value` 打勾；
 * - 菜单第 0 项固定为当前主版本，其后为 `versions.items`（外链项 kind=action，
 *   不写回宿主 value 防污染勾选态；站内项为默认 radio 形态）；
 * - item `value` 即服务端预算好的目标跳转地址（真实路由或外链 URL），客户端
 *   `oas-select` 读 `detail.value` 分发：站内 navigateTo SPA 换页、外链新窗口；
 * - `data-version-prefixes` / `data-version-locales` 供客户端 SPA 换页后重算
 *   当前归属版本（syncVersionDropdown 同步勾选态与触发器文字）。
 */
function renderVersionDropdown(data: NonNullable<LayoutInput['versionDropdown']>): string {
  const currentLabel =
    data.items.find((entry) => entry.value === data.current)?.label ?? data.items[0]?.label ?? ''
  const menuItems = data.items.map((entry) => {
    const external = /^https?:/i.test(entry.value)
    return external ? { label: entry.label, value: entry.value, kind: 'action' } : { label: entry.label, value: entry.value }
  })
  return (
    `<oas-dropdown class="docs-version-dropdown" slot="trailing" placement="bottom-end"` +
    ` arrow-point-at-center value="${escapeHtml(data.current)}" items='${jsonAttr(menuItems)}'` +
    ` data-version-prefixes='${jsonAttr(data.prefixes)}' data-version-locales='${jsonAttr(data.locales)}'` +
    ` aria-label="${escapeHtml(currentLabel)}">` +
    `<button type="button" class="docs-version docs-version-trigger">${escapeHtml(currentLabel)}</button>` +
    `</oas-dropdown>`
  )
}

/**
 * 主题模式控件（三态，跟随系统 / 浅色 / 深色），外观按 `mode` 二选一：
 * - `'dropdown'`（默认）：三态 oas-select 无边框文字下拉；
 * - `'icon'`：太阳 / 月亮图标按钮 + oas-dropdown 三态菜单（保留 auto 入口，
 *   当前项按 value 打勾；图标与模式由客户端同步）；气泡箭头恒带
 *   `arrow-point-at-center` 精确指向触发图标中心，展开触发方式由 `switchTrigger`
 *   控制（`'click'` 仅点击，缺省不设 trigger 属性；`'hover'` 设
 *   `trigger="click hover"` 悬停 + 点击混合，触屏自动改 tap 切换）。
 * 持久化与 dark 类应用由客户端承担；静态 HTML 只给选项词表与缺省值 auto，
 * 客户端启动与 SPA 换页后按存储值回填当前模式（构建期不预知客户端主题偏好）。
 */
function renderThemeSelect(
  t: UiStrings,
  mode: 'dropdown' | 'icon' = 'dropdown',
  switchTrigger: 'click' | 'hover' = 'click',
): string {
  const options = [
    { label: t.themeAuto, value: 'auto' },
    { label: t.themeLight, value: 'light' },
    { label: t.themeDark, value: 'dark' },
  ]
  if (mode === 'icon') {
    const triggerAttr = switchTrigger === 'hover' ? ' trigger="click hover"' : ''
    return (
      `<oas-dropdown class="docs-theme-icon-dropdown" slot="trailing" placement="bottom-end"` +
      ` arrow-point-at-center${triggerAttr} value="auto" items='${jsonAttr(options)}'` +
      ` aria-label="${escapeHtml(t.themeLabel)}" data-base-label="${escapeHtml(t.themeLabel)}">` +
      // 声明式双图标：太阳/月亮两个装饰性 SVG 同出（均 aria-hidden），显隐由 base.css
      // 按 html.dark 纯 CSS 切换——首帧与客户端加载全程不改写按钮 DOM，暗色刷新
      // 无图标闪烁；读屏只读按钮 aria-label，两个 SVG 不产生额外可访问名称
      `<button type="button" class="docs-icon-trigger docs-theme-icon-trigger"` +
      ` aria-label="${escapeHtml(t.themeLabel)}" title="${escapeHtml(t.themeLabel)}">${SUN_ICON_SVG}${MOON_ICON_SVG}</button>` +
      `</oas-dropdown>`
    )
  }
  return (
    `<oas-select id="docs-theme-select" slot="trailing" size="small" auto-width variant="borderless"` +
    ` options='${jsonAttr(options)}' value="auto"` +
    ` aria-label="${escapeHtml(t.themeLabel)}"></oas-select>`
  )
}

/**
 * hreflang alternate 链接（多语言且配置 siteUrl 时）：
 * 每个存在同内容翻译的语言一条 + x-default 指向默认语言版本。
 */
function hreflangAlternates(
  locales: LocaleInfo,
  locale: ResolvedLocale,
  route: string,
  localeRoutes: Record<string, string[]> | undefined,
  siteUrl: string,
  base?: DocsConfig['base'],
): Array<{ hreflang: string; href: string }> {
  if (!locales.multiLocale || !localeRoutes) return []
  const inner = stripLocalePrefix(locale, route)
  const routeIn = (target: ResolvedLocale): string =>
    target.prefix === '' ? inner : `${target.prefix}${inner === '/' ? '' : inner}`
  const out: Array<{ hreflang: string; href: string }> = []
  for (const other of locales.locales) {
    if (other.key === locale.key) continue
    const target = routeIn(other)
    if (localeRoutes[other.key]?.includes(target)) {
      out.push({ hreflang: other.lang, href: absolutePageUrl(siteUrl, target, base) })
    }
  }
  const root = locales.byKey.get('root')
  if (root && root.key !== locale.key) {
    const target = routeIn(root)
    if (localeRoutes[root.key]?.includes(target)) {
      out.push({ hreflang: 'x-default', href: absolutePageUrl(siteUrl, target, base) })
    }
  }
  return out
}

/**
 * 顶栏搜索入口（原生 button，交互由客户端事件委托承担）：
 * 可见文案 + aria-label 走 locale 词表；快捷键标注（Ctrl K / ⌘K）由
 * CSS ::before 按根元素 data-platform 提供，SPA 换页与语言切换自动生效。
 */
function renderSearchTrigger(searchLabel: string, searchTooltip: string): string {
  return (
    `<button class="docs-search-trigger" id="docs-search-trigger" slot="trailing" type="button"` +
    ` aria-label="${escapeHtml(searchTooltip)}" aria-haspopup="dialog">` +
    `<svg class="docs-search-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none"` +
    ` stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">` +
    `<circle cx="11" cy="11" r="7"></circle><path d="m20 20-3.2-3.2"></path></svg>` +
    `<span class="docs-search-text">${escapeHtml(searchLabel)}</span>` +
    `<kbd class="docs-search-kbd" aria-hidden="true"></kbd>` +
    `</button>`
  )
}

/** 搜索弹层空态文案（客户端按状态更新：提示 / 无结果 / 准备中 / dev 不可用 / 加载失败）。 */
export interface SearchStrings {
  prompt: string
  noResults: string
  preparing: string
  unavailable: string
  loadFailed: string
}

/**
 * 搜索弹层（oas-command 单例，置于 body 末尾，SPA 换页不替换）：
 * - should-filter="false"：过滤完全交给 Pagefind，组件只负责键盘导航与浮层交互；
 * - Ctrl/Cmd+K 唤起由组件内置 hotkey（默认 mod+k）承担；
 * - data-search-strings 携带空态文案词表（客户端换页时随新文档同步）；
 * - data-search-src 指向 pagefind 入口：默认页面相对（rel 前缀，build 与 dev 一致）；
 *   子路径部署时给根绝对地址套 base 前缀——页面相对的 `../..` 会越出 base 挂载点
 *   解析到域名根，导致索引加载路径与结果 URL 前缀错误；
 * - data-search-dev 仅 dev 渲染：客户端索引加载失败不置永久失败（允许重试）；
 * - 空态插槽文案由构建期按 locale 预渲染（首帧正确），客户端接管后按状态更新。
 */
function renderSearchCommand(
  searchReady: boolean,
  searchDev: boolean,
  rel: string,
  strings: SearchStrings,
  prompt: string,
  base?: DocsConfig['base'],
): string {
  const searchSrc =
    base !== undefined ? withBase(base, '/pagefind/pagefind.js') : rel + 'pagefind/pagefind.js'
  const srcAttr = searchReady ? ` data-search-src="${escapeHtml(searchSrc)}"` : ''
  const devAttr = searchDev ? ' data-search-dev' : ''
  return (
    `<oas-command id="docs-search-command" class="docs-search-command" should-filter="false"` +
    ` data-search-strings='${jsonAttr(strings)}'${srcAttr}${devAttr}` +
    ` aria-label="${escapeHtml(strings.prompt)}">` +
    `<div slot="empty" class="docs-search-empty">${escapeHtml(prompt)}</div>` +
    `</oas-command>`
  )
}

/**
 * 首页 Hero 区（`layout: home`）：主标题恒为页面唯一 `<h1>`（text → name →
 * 页面标题回退；正文无需再写一级标题），name 作上方品牌小标题、tagline 作
 * 副标题段落、image 可选配图、actions 为纯 `<a>` 按钮组（零 JS 依赖）。
 */
function renderHero(hero: HeroConfig | undefined, fallbackTitle: string, base?: DocsConfig['base']): string {
  const heroText = hero?.text ?? hero?.name ?? fallbackTitle
  const parts: string[] = ['<div class="docs-hero">']
  if (hero?.name !== undefined && hero.text !== undefined) {
    parts.push(`  <span class="docs-hero-name">${escapeHtml(hero.name)}</span>`)
  }
  parts.push(`  <h1 class="docs-hero-text">${escapeHtml(heroText)}</h1>`)
  if (hero?.tagline !== undefined) {
    parts.push(`  <p class="docs-hero-tagline">${escapeHtml(hero.tagline)}</p>`)
  }
  if (hero?.image !== undefined) {
    parts.push(`  <div class="docs-hero-media"><img src="${escapeHtml(withBase(base, hero.image))}" alt=""></div>`)
  }
  if (hero?.actions !== undefined && hero.actions.length > 0) {
    const buttons = hero.actions
      .map(
        (action) =>
          `<a class="docs-hero-action"${action.theme === 'alt' ? ' data-theme="alt"' : ''} href="${escapeHtml(withBase(base, action.link))}"${externalLinkAttrs(action.link)}>${escapeHtml(action.text)}</a>`,
      )
      .join('\n    ')
    parts.push(`  <div class="docs-hero-actions">\n    ${buttons}\n  </div>`)
  }
  parts.push('</div>')
  return parts.join('\n')
}

/** 首页特性卡片网格（`features`；单链接卡片用 stretched-link 覆盖整卡点击区）。 */
function renderFeatures(items: FeatureItem[] | undefined, base?: DocsConfig['base']): string {
  if (items === undefined || items.length === 0) return ''
  const cards = items
    .map((item) => {
      const parts: string[] = ['  <section class="docs-feature-card">']
      if (item.icon !== undefined) {
        parts.push(`    <div class="docs-feature-icon" aria-hidden="true">${escapeHtml(item.icon)}</div>`)
      }
      const title = escapeHtml(item.title)
      if (item.link !== undefined) {
        parts.push(
          `    <h2 class="docs-feature-title"><a class="docs-feature-link" href="${escapeHtml(withBase(base, item.link))}"${externalLinkAttrs(item.link)}>${title}</a></h2>`,
        )
      } else {
        parts.push(`    <h2 class="docs-feature-title">${title}</h2>`)
      }
      if (item.details !== undefined) {
        parts.push(`    <p class="docs-feature-details">${escapeHtml(item.details)}</p>`)
      }
      parts.push('  </section>')
      return parts.join('\n')
    })
    .join('\n')
  return `<div class="docs-feature-grid">\n${cards}\n</div>`
}

/** 首页扩展区块（hero + features + 正文前的组合；无配置时返回空串）。 */
function renderHomeExtras(
  hero: HeroConfig | undefined,
  features: FeatureItem[] | undefined,
  fallbackTitle: string,
  bodyHtml: string,
  base?: DocsConfig['base'],
): string {
  const extras: string[] = []
  if (hero !== undefined || features !== undefined) {
    extras.push(renderHero(hero, fallbackTitle, base))
  }
  if (features !== undefined) {
    extras.push(renderFeatures(features, base))
  }
  if (extras.length === 0) return bodyHtml
  extras.push(bodyHtml)
  return extras.join('\n')
}

/** 生成整页 HTML。 */
export function renderLayout(input: LayoutInput): string {
  const { config, route } = input
  const rel = relPrefix(route)
  // 子路径部署前缀（未配置为 undefined）：所有「最终输出 URL」统一经 u() 套前缀；
  // 内部核心路由计算（pager 比较 / 面包屑定位 / aria-current 匹配）保持核心路由严格相等
  const base = config.base
  const u = (url: string): string => withBase(base, url)
  const locales = resolveLocales(config)
  const locale = localeForRoute(locales.locales, route)
  const t = effectiveUiStrings(locale)
  const siteTitle = effectiveTitle(locale, config)
  // 页面标题模板：页级（含 false）> 配置级（含 false）> 默认「页面标题 · 站点标题」
  const pageTitle = applyTitleTemplate(input.title, input.titleTemplate ?? config.titleTemplate, siteTitle)
  const lang = escapeHtml(locale.lang)

  const nav = effectiveNav(locale, config)
  const sidebar = effectiveSidebar(locale, config)
  const footer = effectiveFooter(locale, config)

  // 顶栏下拉展开触发方式（switchTrigger）：顶栏导航分组与 'icon' 外观语言 / 主题下拉共用，
  // 非法值回退 'click'；'hover' 输出 trigger="click hover"（悬停展开 + 点击开合，触屏自动改 tap）
  const switchTrigger: 'click' | 'hover' = config.switchTrigger === 'hover' ? 'hover' : 'click'
  const dropdownTriggerAttr = switchTrigger === 'hover' ? ' trigger="click hover"' : ''

  const navHtml = nav
    .map((item) => {
      // 分组项（items 非空）：oas-dropdown（oas-ui 真实组件）+ 原生按钮触发器。
      // 菜单项 kind=action（导航语义，无勾选态）：子链接渲染为 role=menuitem 的
      // <a>（站内路由由站点客户端事件委托走 SPA），外链不带 href、由客户端
      // oas-select 处理器 window.open（键盘 Enter 也能触发，且避免双开标签）。
      // 菜单 JSON 里的 value/href 输出为带 base 的完整可导航地址（客户端
      // navigateTo / aria-current 同步都以浏览器真实路径比较）；勾选判定仍用核心值。
      // 展开触发跟随 switchTrigger（与语言 / 主题图标下拉一致，支持 hover + click）。
      if (item.items !== undefined && item.items.length > 0) {
        const menuItems = item.items.map((child) => {
          const link = child.link ?? ''
          const external = /^https?:/i.test(link)
          return external
            ? { label: child.text, value: link, kind: 'action' }
            : { label: child.text, value: u(link), kind: 'action', href: u(link) }
        })
        // 当前页在组内 → 触发器标注 aria-current="page"（核心路由严格相等）；
        // 面板内子项由客户端换页/展开时同步（items JSON 无法表达 aria 状态）
        const current = item.items.some((child) => child.link === route)
          ? ' aria-current="page"'
          : ''
        return (
          `<oas-dropdown class="docs-nav-dropdown" slot="trailing" placement="bottom-end"` +
          ` arrow-point-at-center${dropdownTriggerAttr} items='${jsonAttr(menuItems)}'>` +
          `<button type="button" class="docs-nav-link docs-nav-trigger"${current}>${escapeHtml(item.text)}</button>` +
          `</oas-dropdown>`
        )
      }
      const link = item.link ?? ''
      const external = /^https?:/i.test(link)
      const externalAttrs = external ? ' target="_blank" rel="noopener noreferrer"' : ''
      // 当前页导航项标注 aria-current="page"（读屏器可感知当前位置）
      const current = link === route ? ' aria-current="page"' : ''
      return `<a class="docs-nav-link" slot="trailing"${current}${externalAttrs} href="${escapeHtml(u(link))}">${escapeHtml(item.text)}</a>`
    })
    .join('\n    ')

  const stylesHtml = input.assets.styles
    .map((css) => `<link rel="stylesheet" href="${escapeHtml(css)}">`)
    .join('\n  ')
  // spacing 配置变量（有合法键才输出）：紧跟站点样式之后，覆盖 site.css 默认值
  const spacingHtml = renderSpacingStyle(config.spacing)
  const scriptsHtml = input.assets.scripts
    .map(
      (js) => `<script type="module" crossorigin src="${escapeHtml(js)}"></script>`,
    )
    .join('\n  ')

  // SEO head 片段：canonical / Open Graph / Twitter card / generator /
  // hreflang alternates / JSON-LD / md 镜像 alternate（仅 markdown 源页面有）；
  // 面包屑随页计算（根路由为空 → JSON-LD 不含 BreadcrumbList；home 布局无面包屑）
  // 面包屑根节点 / 品牌链接目标：版本页覆写为版本首页（homeHrefOverride），
  // 缺省保持语言首页（localeHomeRoute）——主站页面与 404 行为一字不变
  const homeHref = input.homeHrefOverride ?? localeHomeRoute(locale)
  const isHome = input.layout === 'home'
  const siteUrl = config.siteUrl ? normalizeSiteUrl(config.siteUrl) : undefined
  const crumbs = isHome
    ? []
    : buildBreadcrumb({
        sidebar,
        nav,
        route,
        pageTitle: input.title,
        homeLabel: t.home,
        homeHref,
      })
  const seoHtml = renderSeoHead({
    config,
    route,
    pageTitle,
    description: input.description || effectiveDescription(locale, config),
    lang: locale.lang,
    markdownHref: input.markdownHref,
    noindex: input.noindex,
    breadcrumbs: crumbs.length > 0 ? crumbs : undefined,
    alternates: siteUrl
      ? hreflangAlternates(locales, locale, route, input.localeRoutes, siteUrl, base)
      : [],
  })
  // 自定义 head 标签组装次序（最小惊讶原则：声明式全站 head 在前、动态/编程钩子
  // 居中、页级最具体在后）：
  // ① 站点级 config.head（scope='config'）
  // ② 插件全站 head（plugins[].head，scope='config'——与 config.head 同为
  //    全站静态声明，紧跟其后）
  // ③ 插件按需 head（plugins[].pageHead(env)，scope='page'——按页动态生成）
  // ④ 插件编程钩子 extraHead（transformHead 产出，scope='config'——编程钩子在
  //    声明式 head 之后执行，保有最终追加/调整机会）
  // ⑤ 页级 frontmatter head（scope='page'——最具体，优先级最高）
  // 全部带 data-oas-head 标记，SPA 换页同步非 script 标签（script 仅页面首次
  // 直接加载时执行，见 README 安全规则）；子路径部署下 link[href] /
  // script[src] 的站内绝对地址统一套 base 前缀
  const customHeadHtml = [
    renderHeadTags(headTagsWithBase(config.head, base), 'config'),
    renderHeadTags(headTagsWithBase(input.pluginHead, base), 'config'),
    renderHeadTags(headTagsWithBase(input.pluginPageHead, base), 'page'),
    renderHeadTags(headTagsWithBase(input.extraHead, base), 'config'),
    renderHeadTags(headTagsWithBase(input.head, base), 'page'),
  ]
    .filter((html) => html !== '')
    .join('\n  ')

  // 当前页所在分组初始展开（SPA 换页前首帧即可见当前页导航上下文）；
  // 404（sidebarActive 为空）或当前页不在 sidebar → 不展开任何分组
  const sidebarActive = input.sidebarActive ?? route
  // outline 过滤（frontmatter outline：false / 数字 / [min, max]）；home 布局强制无目录
  const outlineState = isHome ? { headings: [], off: true } : applyOutlineFilter(input.headings, input.outline)
  const anchorVm = buildAnchorVm(outlineState.headings)
  const tocHtml =
    anchorVm.length > 0
      ? `
    <oas-anchor class="docs-anchor" items='${jsonAttr(anchorVm)}'><div slot="heading" class="docs-toc-heading"><svg class="docs-toc-heading-icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/></svg>${escapeHtml(t.tocHeading)}</div></oas-anchor>
  `
      : ''

  // 面包屑：随正文一起放在 .docs-content 顶部，SPA 换页随内容区一并替换
  //（crumbs 已在 SEO 段计算，根路由为空 → 不渲染面包屑；
  // SEO/JSON-LD 用核心路由，壳层输出 href 统一套 base 前缀）
  const crumbsForHtml = crumbs.map((crumb) =>
    crumb.href !== undefined ? { ...crumb, href: u(crumb.href) } : crumb,
  )
  const breadcrumbHtml =
    crumbs.length > 0
      ? `<oas-breadcrumb class="docs-breadcrumb" items='${jsonAttr(crumbsForHtml)}' aria-label="${escapeHtml(t.breadcrumbLabel)}"></oas-breadcrumb>\n`
      : ''

  const rawBodyHtml = input.bodyOverride ?? input.bodyHtml
  // home 布局：hero（页面唯一 h1）+ features 卡片网格 + 正文（frontmatter 后正文）
  // blog 文章页：正文前注入「标题 h1 + 日期 / 标签 meta 块」（作者不再自写标题 h1）
  const blogMetaBlock = ((): string => {
    const meta = input.blogPost
    if (meta === undefined) return ''
    const dateText = formatPostDate(meta.date)
    const tagLinks = meta.tags
      .map(
        (tag) =>
          `<a class="blog-tag" href="${escapeHtml(u(`${meta.tagBase}/tags/${encodeURIComponent(tag)}`))}">${escapeHtml(tag)}</a>`,
      )
      .join('')
    return [
      `<h1>${escapeHtml(input.title)}</h1>`,
      `<p class="blog-meta blog-post-meta"><time datetime="${dateText}">${dateText}</time>` +
        (tagLinks === '' ? '' : ` · ${tagLinks}`) +
        (meta.draft ? ' <span class="blog-draft-badge"></span>' : '') +
        '</p>',
    ].join('\n')
  })()
  const bodyHtml = isHome
    ? renderHomeExtras(input.hero, input.features, input.title, rawBodyHtml, base)
    : blogMetaBlock === ''
      ? rawBodyHtml
      : `${blogMetaBlock}\n${rawBodyHtml}`

  const pagerItem = (item: PagerLink | null, direction: 'prev' | 'next'): string => {
    if (!item) return '<span class="docs-pager-spacer"></span>'
    const label = direction === 'prev' ? t.pagerPrev : t.pagerNext
    // 站内路由段百分号编码（Unicode / 空格 slug 合规，与绝对 URL 出口同口径）；
    // 外链（http/mailto/tel/# 锚点）原样；带 ?query / #hash 尾部的站内链接拆出
    // 尾部只编码路径段（锚点不被编码成 %23）
    const tailMatch = /([?#][\s\S]*)$/.exec(item.link)
    const pathPart = tailMatch === null ? item.link : item.link.slice(0, item.link.length - tailMatch[0]!.length)
    const tail = tailMatch?.[0] ?? ''
    const href = /^([a-z][a-z0-9+.-]*:|#)/i.test(item.link) ? item.link : encodeRoutePath(u(pathPart)) + tail
    return `<a class="docs-pager-item docs-pager-${direction}" href="${escapeHtml(href)}"><span class="docs-pager-label">${label}</span><strong>${escapeHtml(item.text)}</strong></a>`
  }

  // 页级上下页覆写（frontmatter prev / next；false 隐藏方向、string 改链接、对象逐字段覆盖）
  const prevItem = applyPagerOverride(input.pager.prev, input.prev)
  const nextItem = applyPagerOverride(input.pager.next, input.next)
  // 双侧皆无（或 home 布局）→ nav 输出为完全空节点（严格 :empty 隐藏，不占高度；
  // SPA 换页 replaceChildren 对空与非空互切天然正确）
  const pagerItemsHtml =
    isHome || (prevItem === null && nextItem === null)
      ? ''
      : `${pagerItem(prevItem, 'prev')}\n        ${pagerItem(nextItem, 'next')}`
  const pagerNode =
    pagerItemsHtml === ''
      ? `<nav class="docs-pager" aria-label="${escapeHtml(t.pagerNavLabel)}"></nav>`
      : `<nav class="docs-pager" aria-label="${escapeHtml(t.pagerNavLabel)}">\n        ${pagerItemsHtml}\n      </nav>`

  // 「编辑此页 / 最后更新」（外壳恒输出，:empty 时不占空间；404 等无源文件页为空壳）
  const pageMetaParts: string[] = []
  if (input.pageMeta?.editLinkHref !== undefined) {
    const editLinkText = config.editLink?.text !== undefined && config.editLink.text !== '' ? config.editLink.text : t.editLink
    pageMetaParts.push(
      `<a class="docs-edit-link" href="${escapeHtml(input.pageMeta.editLinkHref)}" target="_blank" rel="noopener noreferrer">${escapeHtml(editLinkText)}</a>`,
    )
  }
  if (input.pageMeta?.lastUpdatedMs !== undefined) {
    const formatted = new Intl.DateTimeFormat(locale.lang || 'zh-CN', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(input.pageMeta.lastUpdatedMs))
    pageMetaParts.push(
      `<span class="docs-last-updated">${escapeHtml(t.lastUpdated)} <time datetime="${new Date(input.pageMeta.lastUpdatedMs).toISOString()}">${escapeHtml(formatted)}</time></span>`,
    )
  }
  const pageMetaHtml = `<div class="docs-page-meta">${pageMetaParts.join('')}</div>`

  // 顶栏切换控件外观（langSwitch / themeSwitch）：站点级配置，非法值告警回退（console.warn） 'dropdown'
  const langSwitchMode: 'dropdown' | 'icon' = config.langSwitch === 'icon' ? 'icon' : 'dropdown'
  const themeSwitchMode: 'dropdown' | 'icon' = config.themeSwitch === 'icon' ? 'icon' : 'dropdown'
  const langSwitchHtml = renderLangSwitch(
    locales,
    locale.key,
    input.localeRoutes,
    t.langSwitchLabel,
    langSwitchMode,
    switchTrigger,
  )

  // 版本切换下拉（配置了有效 versions 时）或版本徽标（缺省行为不变）：
  // 导航之后、社交链接之前
  const versionBadgeHtml = input.versionDropdown !== undefined
    ? renderVersionDropdown(input.versionDropdown)
    : renderVersionBadge(config.version, t.versionRelease, base)
  // 社交链接（配置了 socialLinks 才渲染）：导航之后、版本徽标之前
  const socialLinksHtml = config.socialLinks !== undefined && config.socialLinks.length > 0
    ? renderSocialLinks(config.socialLinks, base)
    : ''

  // 搜索：入口/弹层可见性（config.search === false 且未显式覆盖时不渲染）；
  // searchReady 仅 build 传 true（索引已落盘），dev 弹层给出降级提示
  const searchUi = input.searchUi ?? config.search !== false
  const searchReady = searchUi && input.searchReady === true
  const searchTriggerHtml = searchUi ? renderSearchTrigger(t.searchLabel, t.searchTooltip) : ''
  const searchCommandHtml = searchUi
    ? renderSearchCommand(
        searchReady,
        input.searchDev === true,
        rel,
        {
          prompt: t.searchPrompt,
          noResults: t.searchNoResults,
          preparing: t.searchPreparing,
          unavailable: t.searchUnavailable,
          loadFailed: t.searchLoadFailed,
        },
        t.searchPrompt,
        base,
      )
    : ''
  // 索引内容边界（声明式，Pagefind 构建期识别）：只索引正文区；404 整页排除
  const pagefindBodyAttr = searchUi && !input.searchIgnore ? ' data-pagefind-body' : ''
  const pagefindIgnoreAttr = input.searchIgnore ? ' data-pagefind-ignore' : ''

  // skip link：body 首个可聚焦元素，Tab 直达正文（目标 main 带 tabindex="-1"）
  const skipLinkHtml = `<a class="docs-skip-link" href="#docs-main">${escapeHtml(t.skipToContent)}</a>`

  // ── 页级布局状态（body data 属性，SPA 换页由 router 逐一同步）──
  // data-toc="off"：outline:false / 过滤后无目录 / home 布局（右栏目录隐藏）
  // data-sidebar="off"：frontmatter sidebar:false，或当前页生效侧栏为空（站点/语言
  //   未配置侧栏 → 不画幽灵空列；桌面侧栏列隐藏；移动端本就隐藏）
  // data-footer="off"：frontmatter footer:false（页脚节点保留、CSS 隐藏）
  // data-layout="home"：home 布局（CSS 收紧主列宽度、隐藏 pager 占位）
  // 与默认不同才写属性，router 侧 null → removeAttribute 即可无损还原
  const tocOff = isHome || outlineState.off
  const sidebarOff = input.sidebarVisible === false || sidebar.length === 0
  const footerOff = input.footerVisible === false
  const tocStateAttr = tocOff ? ' data-toc="off"' : ''
  const sidebarOffAttr = sidebarOff ? ' data-sidebar="off"' : ''
  const footerOffAttr = footerOff ? ' data-footer="off"' : ''
  // 抽屉入口（顶栏汉堡钮 + 移动抽屉）是否渲染：站点级常量（任一 locale 生效侧栏
  // 非空即渲染）。顶栏与抽屉是 SPA 换页不替换的壳层节点，不能按页判定（否则从
  // 无侧栏页 SPA 到有侧栏页后入口永久丢失）；全站无侧栏时入口与空抽屉一起省略，
  // 汉堡钮不再能打开内容为空的抽屉
  const siteHasSidebar =
    sidebar.length > 0 ||
    locales.locales.some((entry) => (entry.sidebar ?? config.sidebar ?? []).length > 0)

  // ── 页面骨架（shellLayout）：'topbar' 通栏顶栏 / 'sidebar-first' 通高侧栏 ──
  // 两种骨架复用同一份顶栏内部子节点、主列（正文 + 上下页 + 页脚）与右栏目录片段，
  // 类名 / id / aria-* 完全一致——router.ts 按这些类名与 data-docs-nav 同步时天然兼容。
  const shellLayout: 'topbar' | 'sidebar-first' =
    config.shellLayout === 'sidebar-first' ? 'sidebar-first' : 'topbar'
  const sidebarTreeLines = config.sidebarTreeLines === true
  // 侧栏导航视图：子项链接（items 的 value/href）与宿主 value 输出为带 base 的
  // 完整地址——同一命名空间保证组件 aria-current 匹配、SPA 换页 items 重建后
  // 链接仍带前缀；pager / 面包屑等核心路由计算不受影响（用核心 sidebar）
  const sidebarForNav = base === undefined
    ? sidebar
    : sidebar.map((group) => ({
        text: group.text,
        ...(group.icon !== undefined ? { icon: group.icon } : {}),
        items: group.items.map((item) => ({ ...item, link: u(item.link) })),
      }))
  const sidebarActiveForNav = u(sidebarActive)
  const desktopNavHtml = renderSidebarNav(sidebarForNav, sidebarActiveForNav, t.sidebarNavLabel, 'ds', sidebarTreeLines)
  const topbarInner = [navHtml, socialLinksHtml, versionBadgeHtml, searchTriggerHtml, langSwitchHtml, renderThemeSelect(t, themeSwitchMode, switchTrigger)].filter((html) => html !== '').join('\n    ')
  // 品牌图标（config.logo）：sidebar-first 骨架把左栏品牌链接升级为「图标 + 文字」；
  // topbar 骨架用 oas-app-bar 的 slot="title" 富标题插槽（组件监听 slotchange，
  // 检测到插槽内容后自动隐藏 heading 属性文字 part，页面只显示一份标题）。
  // 图标 img 输出 alt=""（装饰性，可读名称由旁侧品牌文字提供），地址经 u() 套 base 前缀。
  // 未配置 logo 时两骨架输出与历史版本逐字节一致（不加 span、不加额外 class）。
  const logoSrc = config.logo
  const brandLogoHtml =
    logoSrc !== undefined
      ? `<img class="docs-brand-logo" src="${escapeHtml(u(logoSrc))}" alt="" width="28" height="28">`
      : ''
  const brandLinkHtml =
    logoSrc !== undefined
      ? `<a class="docs-brand docs-brand-has-logo" href="${escapeHtml(u(homeHref))}">${brandLogoHtml}<span class="docs-brand-text">${escapeHtml(siteTitle)}</span></a>`
      : `<a class="docs-brand" href="${escapeHtml(u(homeHref))}">${escapeHtml(siteTitle)}</a>`
  // 顶栏富标题插槽：配置 logo 时统一渲染真实品牌链接（图标 + 站点标题），
  // 指向当前语言首页。topbar 骨架桌面常驻；sidebar-first 骨架桌面内页由 CSS 隐藏
  // （让位侧栏品牌区），首页（sidebar:false）与移动端顶栏复用同一可点击品牌标，
  // 不再只靠 ::part(title)::before 伪元素绘制不可点击的装饰图标。
  const topbarTitleSlotHtml =
    logoSrc !== undefined
      ? `<span slot="title" class="docs-topbar-title-slot"><a class="docs-topbar-brand" href="${escapeHtml(u(homeHref))}">${brandLogoHtml}<span class="docs-brand-text">${escapeHtml(siteTitle)}</span></a></span>\n    `
      : ''
  // 页脚外壳常驻（无配置时输出空节点）：SPA replaceWith 两侧永远找得到节点；
  // 页级隐藏（data-footer="off"）交给 CSS，不删节点
  const footerRendered = renderFooter(footer, t.footerLinksLabel, base)
  const footerNode = footerRendered !== '' ? footerRendered : '<footer class="docs-footer"></footer>'
  const mainColHtml = `    <div class="docs-main-col">
      <main class="docs-content" id="docs-main" tabindex="-1"${pagefindBodyAttr}>
${breadcrumbHtml}${bodyHtml}
      </main>
      ${pagerNode}
      ${pageMetaHtml}
      ${footerNode}
    </div>`
  const tocAsideHtml = `<aside class="docs-toc" aria-label="${escapeHtml(t.tocHeading)}">${tocHtml}
    </aside>`
  // menu-button 仅在站点存在侧栏内容时输出（全站无侧栏 → 无汉堡钮、无空抽屉）
  const menuButtonAttr = siteHasSidebar ? ' menu-button' : ''
  const topbarHtml =
    shellLayout === 'sidebar-first'
      ? `<oas-app-bar class="docs-topbar" position="static" heading="${escapeHtml(siteTitle)}"${menuButtonAttr}>
        ${topbarTitleSlotHtml}${topbarInner}
      </oas-app-bar>`
      : `<oas-app-bar class="docs-topbar" heading="${escapeHtml(siteTitle)}" position="fixed"${menuButtonAttr}>
    ${topbarTitleSlotHtml}${topbarInner}
  </oas-app-bar>`
  const shellHtml =
    shellLayout === 'sidebar-first'
      ? `  <div class="docs-app-layout">
    <aside class="docs-sidebar-col" aria-label="${escapeHtml(t.sidebarNavLabel)}">
      ${brandLinkHtml}
      ${desktopNavHtml}
    </aside>
    <div class="docs-right-col">
      ${topbarHtml}
      <div class="docs-shell">
${mainColHtml}
        ${tocAsideHtml}
      </div>
    </div>
  </div>`
      : `  ${topbarHtml}
  <div class="docs-shell">
    <aside class="docs-sidebar-col" aria-label="${escapeHtml(t.sidebarNavLabel)}">
      ${desktopNavHtml}
    </aside>
${mainColHtml}
    ${tocAsideHtml}
  </div>`

  return `<!doctype html>
<html lang="${lang}" dir="${escapeHtml(locale.dir)}" data-base="${escapeHtml(base ?? '')}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  ${config.favicon ? `<link rel="icon" href="${escapeHtml(u(config.favicon))}">` : ''}
  <title>${escapeHtml(pageTitle)}</title>
  ${input.description ? `<meta name="description" content="${escapeHtml(input.description)}">` : ''}
${seoHtml}
${customHeadHtml !== '' ? `\n  ${customHeadHtml}` : ''}
  ${stylesHtml}
  ${spacingHtml}
  ${renderSidenavStyleTag()}
  <script>${THEME_BOOT}</script>
  <script type="speculationrules">{"prefetch":[{"where":{"href_matches":"/*"},"eagerness":"moderate"}]}</script>
  ${scriptsHtml}
</head>
<body data-shell-layout="${shellLayout}" data-lang-switch="${langSwitchMode}" data-theme-switch="${themeSwitchMode}"${isHome ? ' data-layout="home"' : ''}${tocStateAttr}${sidebarOffAttr}${footerOffAttr}${pagefindIgnoreAttr}>
  ${skipLinkHtml}
${shellHtml}
${siteHasSidebar ? `  <oas-drawer id="docs-nav-drawer" class="docs-nav-drawer" placement="${locale.dir === 'rtl' ? 'right' : 'left'}" title="${escapeHtml(t.sidebarNavLabel)}" no-footer>
    ${renderSidebarNav(sidebarForNav, sidebarActiveForNav, t.sidebarNavLabel, 'dn', sidebarTreeLines)}
  </oas-drawer>` : ''}
  ${searchCommandHtml}
  <oas-back-top tooltip="${escapeHtml(t.backTop)}"></oas-back-top>
</body>
</html>
`
}

