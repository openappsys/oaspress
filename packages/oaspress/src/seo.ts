/**
 * SEO 与发现性产出生成器：head 元信息（canonical / Open Graph / Twitter card /
 * JSON-LD / markdown 镜像 alternate）、sitemap.xml、robots.txt、
 * llms.txt / llms-full.txt。全部纯函数，build（写静态文件）与 dev（动态中间件）共用。
 */

import { parseFrontmatter } from './markdown.js'
import type { DocsConfig, SidebarGroup } from './types.js'

/** 归一化站点根 URL：去掉尾部斜杠（`https://x.com/` → `https://x.com`）。 */
export function normalizeSiteUrl(siteUrl: string): string {
  return siteUrl.replace(/\/+$/, '')
}

/** 站点根 + 路由 → 绝对 URL（route 以 / 开头；根路由得到 `{siteUrl}/`）。 */
export function absolutePageUrl(siteUrl: string, route: string): string {
  const root = normalizeSiteUrl(siteUrl)
  return route === '/' ? `${root}/` : `${root}${route}`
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

/** 页面 JSON-LD：schema.org WebPage，isPartOf WebSite（siteUrl 缺省时省略 url 字段）。 */
export function buildPageJsonLd(input: {
  config: DocsConfig
  route: string
  pageTitle: string
  description: string
}): string {
  const siteUrl = input.config.siteUrl ? normalizeSiteUrl(input.config.siteUrl) : undefined
  const page: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    name: input.pageTitle,
  }
  if (input.description) page.description = input.description
  if (siteUrl) page.url = absolutePageUrl(siteUrl, input.route)
  const website: Record<string, unknown> = { '@type': 'WebSite', name: input.config.title }
  if (siteUrl) website.url = siteUrl
  page.isPartOf = website
  if (input.config.author) page.author = { '@type': 'Person', name: input.config.author }
  return toJsonLdText(page)
}

export interface SeoHeadInput {
  config: DocsConfig
  /** 页面路由（`/`、`/components/demo`）。 */
  route: string
  /** 完整页面标题（与 `<title>` 一致，含站点后缀）。 */
  pageTitle: string
  /** 页面描述（回退链由调用方保证：页面 description → 站点 description → ''）。 */
  description: string
}

/** 路由 → 每页 markdown 镜像路径（`/` → `/index.md`，`/components/demo` → `/components/demo.md`）。 */
export function markdownMirrorHref(route: string): string {
  return route === '/' ? '/index.md' : `${route}.md`
}

/**
 * 生成每页 head 的 SEO 片段（行首已带两格缩进，插入 layout 模板）：
 * generator、canonical（siteUrl 时）、Open Graph、Twitter card、
 * markdown 镜像 alternate（llms 开启时）、JSON-LD 脚本。
 */
export function renderSeoHead(input: SeoHeadInput): string {
  const { config, route, pageTitle } = input
  const siteUrl = config.siteUrl ? normalizeSiteUrl(config.siteUrl) : undefined
  const description = input.description || config.description || ''
  const lines: string[] = []

  lines.push('  <meta name="generator" content="oaspress">')
  if (siteUrl) {
    lines.push(
      `  <link rel="canonical" href="${escapeXml(absolutePageUrl(siteUrl, route))}">`,
    )
  }

  // Open Graph
  lines.push('  <meta property="og:type" content="website">')
  lines.push(`  <meta property="og:site_name" content="${escapeXml(config.title)}">`)
  lines.push(`  <meta property="og:title" content="${escapeXml(pageTitle)}">`)
  if (description) {
    lines.push(`  <meta property="og:description" content="${escapeXml(description)}">`)
  }
  if (siteUrl) {
    lines.push(`  <meta property="og:url" content="${escapeXml(absolutePageUrl(siteUrl, route))}">`)
  }

  // Twitter card
  lines.push('  <meta name="twitter:card" content="summary">')
  lines.push(`  <meta name="twitter:title" content="${escapeXml(pageTitle)}">`)
  if (description) {
    lines.push(`  <meta name="twitter:description" content="${escapeXml(description)}">`)
  }

  // 每页 markdown 镜像 alternate（llms 关闭时不产出镜像，链接也不给）
  if (config.llms !== false) {
    lines.push(
      `  <link rel="alternate" type="text/markdown" href="${escapeXml(markdownMirrorHref(route))}">`,
    )
  }

  lines.push(
    `  <script type="application/ld+json">${buildPageJsonLd({
      config,
      route,
      pageTitle,
      description,
    })}</script>`,
  )
  return lines.join('\n')
}

/* ── sitemap.xml / robots.txt ─────────────────────────────── */

/** 生成 sitemap.xml：全部页面路由（404 不由调用方传入；根路由规范化为 `{siteUrl}/`）。 */
export function buildSitemapXml(routes: string[], siteUrl: string): string {
  const locs = [...new Set(routes)].sort().map((route) => {
    const loc = absolutePageUrl(siteUrl, route)
    return `  <url><loc>${escapeXml(loc)}</loc></url>`
  })
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${locs.join('\n')}\n</urlset>\n`
}

/**
 * 生成 robots.txt：全放行；siteUrl 存在时追加 Sitemap 指引，
 * 缺省时只有 Allow（无 Sitemap 行）。
 */
export function buildRobotsTxt(siteUrl?: string): string {
  const lines = ['User-agent: *', 'Allow: /']
  if (siteUrl) {
    lines.push('', `Sitemap: ${normalizeSiteUrl(siteUrl)}/sitemap.xml`)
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
function llmsHeaderMeta(config: DocsConfig): { title: string; description: string } {
  const override = typeof config.llms === 'object' ? config.llms : undefined
  return {
    title: override?.title ?? config.title,
    description: override?.description ?? config.description ?? '',
  }
}

/** llms 输出 base：有 siteUrl 用绝对 URL，否则用站点根相对路由。 */
function llmsLinkBase(config: DocsConfig): string {
  return config.siteUrl ? normalizeSiteUrl(config.siteUrl) : ''
}

/**
 * 按 sidebar 分组整理页面条目；不在任何分组里的页面进尾部「其他」组，
 * 保证页面不因漏配 sidebar 而从发现性产出中消失。
 */
export function groupLlmsEntries<T extends LlmsPageEntry>(
  sidebar: SidebarGroup[],
  pages: T[],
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
  if (rest.length > 0) groups.push({ label: '其他', entries: rest })
  return groups
}

/**
 * 生成 llms.txt（llmstxt.org 风格）：`# 站点标题` + `> 描述` +
 * 按 sidebar 分组的 `## 分组` 与 `- [标题](链接)：描述` 列表。
 */
export function buildLlmsTxt(config: DocsConfig, pages: LlmsPageEntry[]): string {
  const { title, description } = llmsHeaderMeta(config)
  const base = llmsLinkBase(config)
  const out: string[] = [`# ${title}`]
  if (description) out.push('', `> ${description}`)
  for (const group of groupLlmsEntries(config.sidebar, pages)) {
    out.push('', `## ${group.label}`)
    for (const entry of group.entries) {
      const desc = entry.description ? `：${entry.description}` : ''
      out.push(`- [${entry.title}](${base}${entry.route})${desc}`)
    }
  }
  return `${out.join('\n')}\n`
}

/**
 * 生成 llms-full.txt：全部 markdown 页原文拼接（顺序与 llms.txt 的 sidebar 分组一致），
 * 每页带标题与来源分隔，供大上下文消费方一次取全站内容。
 */
export function buildLlmsFullTxt(config: DocsConfig, pages: LlmsFullPageEntry[]): string {
  const { title, description } = llmsHeaderMeta(config)
  const base = llmsLinkBase(config)
  const out: string[] = [`# ${title}`]
  if (description) out.push('', `> ${description}`)
  for (const group of groupLlmsEntries(config.sidebar, pages)) {
    for (const entry of group.entries) {
      out.push(
        '',
        '---',
        '',
        `## ${entry.title}`,
        '',
        `Source: ${base}${entry.route}`,
        '',
        entry.markdown.trim(),
      )
    }
  }
  return `${out.join('\n')}\n`
}

/** markdown 源 → llms-full / 每页镜像内容：剥离 frontmatter，返回正文原文。 */
export function stripFrontmatter(source: string): string {
  return parseFrontmatter(source).body
}
