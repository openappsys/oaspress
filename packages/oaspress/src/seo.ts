/**
 * SEO 与发现性产出生成器：head 元信息（canonical / Open Graph / Twitter card /
 * JSON-LD / markdown 镜像 alternate）、sitemap.xml、robots.txt、
 * llms.txt / llms-full.txt。全部纯函数，build（写静态文件）与 dev（动态中间件）共用。
 */

import { withBase, encodeRoutePath } from './base.js'
import { parseFrontmatter } from './markdown.js'
import type { DocsConfig, SidebarGroup } from './types.js'

/** 归一化站点根 URL：去掉尾部斜杠（`https://x.com/` → `https://x.com`）。 */
export function normalizeSiteUrl(siteUrl: string): string {
  return siteUrl.replace(/\/+$/, '')
}

/** 站点根 + 路由 → 绝对 URL（route 以 / 开头；根路由得到 `{siteUrl}/`）。
 * `base` 为子路径部署前缀（可选）：先给 route 套前缀再拼 siteUrl，
 * 保证 canonical / og:url 拼出 `https://x.com/oaspress/guide` 形态而不出现双斜杠。
 * 路由段按 encodeRoutePath 百分号编码（Unicode / 空格 slug 与 tag 的绝对 URL
 * 出口合 RFC 3986；内部 href 在生成处已编码，同源不双编）。 */
export function absolutePageUrl(siteUrl: string, route: string, base?: string): string {
  const root = normalizeSiteUrl(siteUrl)
  const target = withBase(base, encodeRoutePath(route))
  return target === '/' ? `${root}/` : `${root}${target}`
}

/** XML 属性 / 文本转义（sitemap loc 等）。 */
export function escapeXml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

/**
 * JSON-LD 安全转义：把 `<` / `>` / `&` 与 U+2028 / U+2029 转成 \uXXXX，
 * 防止页面标题等字段里出现 `</script>` 提前闭合脚本标签注入 HTML。
 */
export function toJsonLdText(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
}

/** 页面 JSON-LD：schema.org @graph（WebSite + WebPage；有面包屑时追加 BreadcrumbList，
 * WebPage 用 @id 引用 website / breadcrumb）。siteUrl 缺省时省略 url 字段。
 * item 链接有 siteUrl 时转绝对 URL，缺省输出站点相对路由。 */
export function buildPageJsonLd(input: {
  config: DocsConfig
  route: string
  pageTitle: string
  description: string
  /** layout 计算的面包屑（首页 / 分组 / 页面；当前页无 href）。根路由不传（无面包屑层级）。 */
  breadcrumbs?: Array<{ label: string; href?: string }>
}): string {
  const siteUrl = input.config.siteUrl ? normalizeSiteUrl(input.config.siteUrl) : undefined
  const website: Record<string, unknown> = {
    '@id': siteUrl ? `${siteUrl}/#website` : '#website',
    '@type': 'WebSite',
    name: input.config.title,
  }
  if (siteUrl) website.url = siteUrl
  const page: Record<string, unknown> = {
    '@id': siteUrl ? `${siteUrl}/#webpage` : '#webpage',
    '@type': 'WebPage',
    name: input.pageTitle,
    isPartOf: { '@id': website['@id'] },
  }
  if (input.description) page.description = input.description
  const base = input.config.base
  if (siteUrl) page.url = absolutePageUrl(siteUrl, input.route, base)
  if (input.config.author) page.author = { '@type': 'Person', name: input.config.author }
  const graph: Array<Record<string, unknown>> = [website, page]
  const crumbs = input.breadcrumbs ?? []
  if (crumbs.length > 0) {
    const breadcrumbId = siteUrl ? `${siteUrl}/#breadcrumb` : '#breadcrumb'
    page.breadcrumb = { '@id': breadcrumbId }
    graph.push({
      '@id': breadcrumbId,
      '@type': 'BreadcrumbList',
      itemListElement: crumbs.map((crumb, index) => {
        const item: Record<string, unknown> = {
          '@type': 'ListItem',
          position: index + 1,
          name: crumb.label,
        }
        if (crumb.href) {
          item.item = siteUrl ? absolutePageUrl(siteUrl, crumb.href, base) : crumb.href
        }
        return item
      }),
    })
  }
  return toJsonLdText({ '@context': 'https://schema.org', '@graph': graph })
}

export interface SeoHeadInput {
  /** 归一化配置（title 必为字符串，见 normalizeUserConfig 兜底）。 */
  config: DocsConfig & { title: string }
  /** 页面路由（`/`、`/guide/authoring`、`/en`）。 */
  route: string
  /** 完整页面标题（与 `<title>` 一致，含站点后缀）。 */
  pageTitle: string
  /** 页面描述（回退链由调用方保证：页面 description → locale/站点 description → ''）。 */
  description: string
  /** hreflang alternates（多语言且配置 siteUrl 时由调用方算好绝对链接）。 */
  alternates?: Array<{ hreflang: string; href: string }>
  /** 页面所在 locale 的 lang（og:locale 用；缺省回退 config.lang）。 */
  lang?: string
  /**
   * 该页 markdown 镜像 href（调用方知道真实源文件时传入，按源文件相对路径，
   * 如目录式路由 `/components` 源自 `components/index.md` → `/components/index.md`）。
   * 只有真实存在 markdown 源文件的页面才传入——自定义 `.html` 页与 404 无源文件，
   * 不传即不输出 md 镜像 alternate（避免 head 指向构建不产出的 404 文件）。
   */
  markdownHref?: string
  /** 整页不收录（404 页）：输出 `<meta name="robots" content="noindex">`。 */
  noindex?: boolean
  /** 面包屑（layout 由 sidebar/nav 算好）：有值时 JSON-LD 追加 BreadcrumbList。 */
  breadcrumbs?: Array<{ label: string; href?: string }>
}

/**
 * 路由 → 每页 markdown 镜像路径的纯路由推导（工具函数，公开导出保留）：
 * `/` → `/index.md`，`/guide/authoring` → `/guide/authoring.md`，
 * locale 首页（路由恰为一个 locale 目录 key，如 `/en`）→ `/en/index.md`。
 * 注意：head alternate 现在只认真实源文件（`markdownHref`），不再使用本函数作
 * head 输出 fallback；导出仅保留给消费方做自己的镜像路径推导。
 */
export function markdownMirrorHref(route: string, localeDirKeys: readonly string[] = []): string {
  if (route === '/') return '/index.md'
  const segs = route.split('/').filter(Boolean)
  if (segs.length === 1 && localeDirKeys.includes(segs[0]!)) return `${segs[0]}/index.md`
  return `${route}.md`
}

/**
 * 生成每页 head 的 SEO 片段（行首已带两格缩进，插入 layout 模板）：
 * generator、canonical（siteUrl 时）、hreflang alternates（多语言时）、
 * Open Graph、Twitter card、markdown 镜像 alternate（llms 开启时）、JSON-LD 脚本。
 */
export function renderSeoHead(input: SeoHeadInput): string {
  const { config, route, pageTitle } = input
  const siteUrl = config.siteUrl ? normalizeSiteUrl(config.siteUrl) : undefined
  const description = input.description || config.description || ''
  const lines: string[] = []

  lines.push('  <meta name="generator" content="oaspress">')
  if (input.noindex) {
    lines.push('  <meta name="robots" content="noindex">')
  }
  if (siteUrl) {
    lines.push(
      `  <link rel="canonical" href="${escapeXml(absolutePageUrl(siteUrl, route, config.base))}">`,
    )
  }

  // hreflang alternates（多语言）：指向各语言同内容页的绝对 URL
  for (const alternate of input.alternates ?? []) {
    lines.push(
      `  <link rel="alternate" hreflang="${escapeXml(alternate.hreflang)}" href="${escapeXml(alternate.href)}">`,
    )
  }

  // Open Graph
  lines.push('  <meta property="og:type" content="website">')
  lines.push(`  <meta property="og:site_name" content="${escapeXml(config.title)}">`)
  lines.push(`  <meta property="og:title" content="${escapeXml(pageTitle)}">`)
  // og:locale（OG 协议标准：language_TERRITORY，BCP47 的连字符形态转下划线）与
  // og:locale:alternate（其余语言）——多语言站点的 Open Graph 标配（同 hreflang 数据源）
  const ogLocale = (input.lang ?? config.lang ?? 'en').replace(/-/g, '_')
  lines.push(`  <meta property="og:locale" content="${escapeXml(ogLocale)}">`)
  for (const alternate of input.alternates ?? []) {
    if (alternate.hreflang === 'x-default') continue
    lines.push(
      `  <meta property="og:locale:alternate" content="${escapeXml(alternate.hreflang.replace(/-/g, '_'))}">`,
    )
  }
  if (description) {
    lines.push(`  <meta property="og:description" content="${escapeXml(description)}">`)
  }
  if (siteUrl) {
    lines.push(`  <meta property="og:url" content="${escapeXml(absolutePageUrl(siteUrl, route, config.base))}">`)
  }

  // 分享图：站内相对路径有 siteUrl 时转绝对 URL（含 base 前缀），外链原样；有图时 twitter card 升级为大图
  const ogImage = config.ogImage
  const ogImageExternal = ogImage !== undefined && (/^(https?:)?\/\//i.test(ogImage) || /^[a-z][a-z0-9+.-]*:/i.test(ogImage))
  if (ogImage) {
    const ogImageUrl =
      siteUrl && !ogImageExternal
        ? `${siteUrl}${withBase(config.base, ogImage.startsWith('/') ? ogImage : `/${ogImage}`)}`
        : ogImage
    lines.push(`  <meta property="og:image" content="${escapeXml(ogImageUrl)}">`)
    lines.push(`  <meta name="twitter:image" content="${escapeXml(ogImageUrl)}">`)
  }

  // Twitter card
  lines.push(`  <meta name="twitter:card" content="${ogImage ? 'summary_large_image' : 'summary'}">`)
  lines.push(`  <meta name="twitter:title" content="${escapeXml(pageTitle)}">`)
  if (description) {
    lines.push(`  <meta name="twitter:description" content="${escapeXml(description)}">`)
  }

  // 每页 markdown 镜像 alternate（llms 关闭时不产出镜像，链接也不给）；
  // 只有真实存在 markdown 源文件的页面（调用方传 markdownHref）才输出——
  // 自定义 .html 页与 404 无源文件，不输出，避免 head 指向构建不产出的 404 文件
  if (config.llms !== false && input.markdownHref) {
    lines.push(
      `  <link rel="alternate" type="text/markdown" href="${escapeXml(withBase(config.base, input.markdownHref))}">`,
    )
  }

  lines.push(
    `  <script type="application/ld+json">${buildPageJsonLd({
      config,
      route,
      pageTitle,
      description,
      breadcrumbs: input.breadcrumbs,
    })}</script>`,
  )
  return lines.join('\n')
}

/* ── sitemap.xml / robots.txt ─────────────────────────────── */

/** 生成 sitemap.xml：全部页面路由（404 不由调用方传入；根路由规范化为 `{siteUrl}/`；
 * `base` 为子路径部署前缀（可选），`<loc>` 统一为 `siteUrl + base + 路由`）。 */
export function buildSitemapXml(routes: string[], siteUrl: string, base?: string): string {
  const locs = [...new Set(routes)].sort().map((route) => {
    const loc = absolutePageUrl(siteUrl, route, base)
    return `  <url><loc>${escapeXml(loc)}</loc></url>`
  })
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${locs.join('\n')}\n</urlset>\n`
}

/**
 * 生成 robots.txt：全放行；siteUrl 存在时追加 Sitemap 指引（含 base 前缀），
 * 缺省时只有 Allow（无 Sitemap 行）。`base` 参数可选，保持单参调用兼容。
 */
export function buildRobotsTxt(siteUrl?: string, base?: string): string {
  const lines = ['User-agent: *', 'Allow: /']
  if (siteUrl) {
    lines.push('', `Sitemap: ${normalizeSiteUrl(siteUrl)}${withBase(base, '/sitemap.xml')}`)
  }
  return `${lines.join('\n')}\n`
}

/* ── llms.txt / llms-full.txt ─────────────────────────────── */

/** llms 列表页条目（route / title / description，description 可为空串）。 */
export interface LlmsPageEntry {
  route: string
  title: string
  description: string
}

/** llms-full 页面条目：在列表条目上附带 markdown 原文（frontmatter 已剥离）。 */
export interface LlmsFullPageEntry extends LlmsPageEntry {
  markdown: string
}

/** llms 头部标题 / 描述：`llms` 为对象时允许覆盖站点 title / description。 */
function llmsHeaderMeta(config: DocsConfig & { title: string }): { title: string; description: string } {
  const override = typeof config.llms === 'object' ? config.llms : undefined
  return {
    title: override?.title ?? config.title,
    description: override?.description ?? config.description ?? '',
  }
}

/** llms 输出 base：有 siteUrl 用绝对 URL，否则用站点根相对路由（均含部署前缀）。 */
function llmsLinkBase(config: DocsConfig): string {
  return config.siteUrl ? normalizeSiteUrl(config.siteUrl) : ''
}

/** llms 条目链接：`llmsLinkBase` + base 前缀 + 路由（无 siteUrl 时为带前缀的根相对路径；
 *  路由段百分号编码——与 canonical / sitemap 同出口口径，含空格 / Unicode slug 合规）。 */
function llmsPageUrl(config: DocsConfig, route: string): string {
  return `${llmsLinkBase(config)}${withBase(config.base, encodeRoutePath(route))}`
}

/** llms「其他」分组缺省文案（调用方经 ui.otherGroup / effectiveUiStrings 覆写）。 */
const LLMS_DEFAULT_OTHER_LABEL = '其他'

/**
 * 按 sidebar 分组整理页面条目；不在任何分组里的页面进尾部「其他」组，
 * 保证页面不因漏配 sidebar 而从发现性产出中消失。
 */
export function groupLlmsEntries<T extends LlmsPageEntry>(
  sidebar: SidebarGroup[],
  pages: T[],
  otherLabel: string = LLMS_DEFAULT_OTHER_LABEL,
): Array<{ label: string; entries: T[] }> {
  const byRoute = new Map(pages.map((page) => [page.route, page]))
  const groups: Array<{ label: string; entries: T[] }> = []
  const claimed = new Set<string>()
  for (const group of sidebar) {
    const entries: T[] = []
    for (const item of group.items) {
      const page = byRoute.get(item.link)
      if (page) {
        entries.push(page)
        claimed.add(page.route)
      }
    }
    if (entries.length > 0) groups.push({ label: group.text, entries })
  }
  const rest = pages.filter((page) => !claimed.has(page.route))
  if (rest.length > 0) groups.push({ label: otherLabel, entries: rest })
  return groups
}

/**
 * 多语言 llms 分组声明：每个 locale 一节（label 为语言标题，可空 = 单语言），
 * sidebar 为该 locale 生效且已加前缀的侧栏，otherLabel 覆盖「其他」分组名，
 * owns 判定哪些路由归属本节（按路由前缀划分语言，避免串节兜底）。
 */
export interface LlmsLocaleSection {
  /** 语言节标题（多语言时非空，如「简体中文 (zh-CN)」）。 */
  label?: string
  /** 该 locale 生效的侧栏（链接已加前缀，与页面路由可对上）。 */
  sidebar: SidebarGroup[]
  /** 该语言「不在 sidebar 的页面」分组名（缺省「其他」）。 */
  otherLabel?: string
  /** 路由归属判定（多语言时按路由前缀划分；单语言不需要）。 */
  owns?: (route: string) => boolean
}

/** 分好组的 llms 节（label 为空 = 单语言顶层，无语言标题层级）。 */
interface LlmsGroupedSection<T extends LlmsPageEntry> {
  label: string | null
  groups: Array<{ label: string; entries: T[] }>
}

/**
 * 页面 → 分组序列：单语言按顶层 sidebar 分组；多语言按 owns 把页面划入
 * 各语言节，节内按该语言 sidebar 分组、剩余进该语言「其他」。
 * 未被任何节认领的页面进顶层「其他」组兜底，保证页面不因漏配而消失。
 */
function groupLlmsBySections<T extends LlmsPageEntry>(
  fallbackSidebar: SidebarGroup[],
  pages: T[],
  sections?: LlmsLocaleSection[],
  otherLabel: string = LLMS_DEFAULT_OTHER_LABEL,
): Array<LlmsGroupedSection<T>> {
  if (!sections || sections.length === 0) {
    return [{ label: null, groups: groupLlmsEntries(fallbackSidebar, pages, otherLabel) }]
  }
  const out: Array<LlmsGroupedSection<T>> = []
  const taken = new Set<string>()
  for (const section of sections) {
    const own = section.owns ? pages.filter((page) => !taken.has(page.route) && section.owns!(page.route)) : []
    const byRoute = new Map(own.map((page) => [page.route, page]))
    const groups: Array<{ label: string; entries: T[] }> = []
    const claimed = new Set<string>()
    for (const group of section.sidebar) {
      const entries: T[] = []
      for (const item of group.items) {
        const page = byRoute.get(item.link)
        if (page) {
          entries.push(page)
          claimed.add(page.route)
        }
      }
      if (entries.length > 0) groups.push({ label: group.text, entries })
    }
    const rest = own.filter((page) => !claimed.has(page.route))
    if (rest.length > 0) groups.push({ label: section.otherLabel ?? otherLabel, entries: rest })
    for (const route of claimed) taken.add(route)
    for (const page of rest) taken.add(page.route)
    out.push({ label: section.label ?? null, groups })
  }
  const leftover = pages.filter((page) => !taken.has(page.route))
  if (leftover.length > 0) out.push({ label: null, groups: [{ label: otherLabel, entries: leftover }] })
  return out
}

/**
 * 生成 llms.txt（llmstxt.org 风格）：`# 站点标题` + `> 描述` +
 * 按 sidebar 分组的 `## 分组` 与 `- [标题](链接)：描述` 列表。
 * 多语言时传入 sections：每语言一节 `## 语言 (lang)`，组标题降为 `###`。
 */
export function buildLlmsTxt(
  config: DocsConfig & { title: string },
  pages: LlmsPageEntry[],
  sections?: LlmsLocaleSection[],
  otherLabel?: string,
): string {
  const { title, description } = llmsHeaderMeta(config)
  const out: string[] = [`# ${title}`]
  if (description) out.push('', `> ${description}`)
  for (const section of groupLlmsBySections(config.sidebar, pages, sections, otherLabel)) {
    if (section.label !== null) out.push('', `## ${section.label}`)
    for (const group of section.groups) {
      out.push('', section.label !== null ? `### ${group.label}` : `## ${group.label}`)
      for (const entry of group.entries) {
        const desc = entry.description ? `: ${entry.description}` : ''
        out.push(`- [${entry.title}](${llmsPageUrl(config, entry.route)})${desc}`)
      }
    }
  }
  return `${out.join('\n')}\n`
}

/**
 * 生成 llms-full.txt：全部 markdown 页原文拼接（顺序与 llms.txt 的分组一致，
 * 多语言时先默认语言后其余语言），每页带标题与来源分隔，
 * 供大上下文消费方一次取全站内容。
 */
export function buildLlmsFullTxt(
  config: DocsConfig & { title: string },
  pages: LlmsFullPageEntry[],
  sections?: LlmsLocaleSection[],
  otherLabel?: string,
): string {
  const { title, description } = llmsHeaderMeta(config)
  const out: string[] = [`# ${title}`]
  if (description) out.push('', `> ${description}`)
  for (const section of groupLlmsBySections(config.sidebar, pages, sections, otherLabel)) {
    for (const group of section.groups) {
      for (const entry of group.entries) {
        out.push(
          '',
          '---',
          '',
          `## ${entry.title}`,
          '',
          `Source: ${llmsPageUrl(config, entry.route)}`,
          '',
          entry.markdown.trim(),
        )
      }
    }
  }
  return `${out.join('\n')}\n`
}

/** markdown 源 → llms-full / 每页镜像内容：剥离 frontmatter，返回正文原文。 */
export function stripFrontmatter(source: string): string {
  return parseFrontmatter(source).body
}
