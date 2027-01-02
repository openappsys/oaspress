/**
 * blog 纯函数核心（v0.1.3）：post meta 归一校验、分页切分、合成路由（列表 / 标签）、
 * slug 冲突检测、RSS 2.0 构建、列表 / 标签页 body 生成。
 *
 * 本模块不碰文件系统与渲染管线——收集层（ssg.ts）把 posts 的 route / locale /
 * 正文摘要备好交进来，路由与产物形态在这里按统一口径推导，供 build / serve / dev
 * 三态共用。draft 门控在收集层按部署形态（build+serve 排除 / dev 渲染）处理，
 * 本模块只消费「已决定是否收录」的 post 列表。
 */

import type { NormalizedBlogConfig, PagerLink } from './types.js'
import { withBase, encodeRoutePath } from './base.js'

/** blog 文章元数据（收集层产出，归一校验后进入本模块）。 */
export interface BlogPostMeta {
  /** 文章页路由（含 locale 前缀、无尾斜杠，如 /posts/a、/en/posts/a；slug 覆写已折算）。 */
  route: string
  /** locale key（'root' 表示默认语言，其余为 URL 前缀段，与 config.locales 同源）。 */
  locale: string
  /** 路由 slug（文件名去扩展名或 frontmatter slug 覆写；展示与冲突佐证用）。 */
  slug: string
  /** 源文件相对 contentDir 路径（冲突报错列出双方用）。 */
  source: string
  title: string
  date: Date
  /** 去重保序。 */
  tags: string[]
  /** 摘要（frontmatter description 回退正文首段纯文本，回退逻辑在收集层）。 */
  description: string
  draft: boolean
}

/** date 解析：ISO 日期字符串 / Date 实例；缺失或非法抛错（含文件标签与字段名）。 */
export function parsePostDate(value: unknown, fileLabel: string): Date {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      throw new Error(`${fileLabel}: frontmatter date 非法（Date 实例时间为 NaN）`)
    }
    return value
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = new Date(value)
    if (!Number.isNaN(parsed.getTime())) return parsed
  }
  const received = value === undefined ? '缺失' : typeof value === 'string' ? `"${value}"` : typeof value
  throw new Error(`${fileLabel}: frontmatter date 缺失或非法（期望 ISO 日期字符串，收到：${received}）`)
}

/** 标签路由禁用字符：路径分隔（/ \）、URL 分隔符（? # %）与 Windows 保留字符（: * " < > |）及控制字符。 */
const TAG_FORBIDDEN_RE = /[/\\?#%:*"<>|\x00-\x1f]/

/** tags 归一：字符串数组去重保序；成员非字符串 / 空串 / 含禁用字符 / 为 . 或 .. → 抛错（含文件标签）。 */
export function normalizeTags(value: unknown, fileLabel: string): string[] {
  if (!Array.isArray(value)) {
    throw new Error(`${fileLabel}: frontmatter tags 期望字符串数组，收到 ${typeof value}`)
  }
  const tags: string[] = []
  for (const item of value) {
    if (typeof item !== 'string' || item === '') {
      throw new Error(`${fileLabel}: frontmatter tags 期望字符串数组，收到非字符串成员（${typeof item}）`)
    }
    if (TAG_FORBIDDEN_RE.test(item) || item === '.' || item === '..') {
      throw new Error(
        `${fileLabel}: frontmatter tags 含非法路由字符（/ \\ ? # % : * " < > | 与控制字符不允许；收到：${item}）`,
      )
    }
    if (!tags.includes(item)) tags.push(item)
  }
  return tags
}

/** 分页切分：返回页数组（第 i 页 = 第 i 个元素）；空输入返回空数组。 */
export function paginate<T>(items: readonly T[], perPage: number): T[][] {
  const pages: T[][] = []
  for (let start = 0; start < items.length; start += perPage) {
    pages.push(items.slice(start, start + perPage))
  }
  return pages
}

/** locale 前缀：'root' → 无前缀；其余 '/<key>'。 */
export function localePrefix(locale: string): string {
  return locale === 'root' ? '' : `/${locale}`
}

/**
 * 文章页日期序上下页：prev = 较旧、next = 较新（ssg / dev 共用，消双实现漂移面）。
 * post 不在链内（草稿等非发布态）→ 双空。
 */
export function blogDateOrderedPager(
  meta: BlogPostMeta,
  sortedPosts: readonly BlogPostMeta[],
): { prev: PagerLink | null; next: PagerLink | null } {
  const chain = sortedPosts.filter((post) => post.locale === meta.locale)
  const index = chain.findIndex((post) => post.route === meta.route)
  if (index < 0) return { prev: null, next: null }
  const toLink = (post: BlogPostMeta): PagerLink => ({ text: post.title, link: post.route })
  return {
    prev: index < chain.length - 1 ? toLink(chain[index + 1]!) : null,
    next: index > 0 ? toLink(chain[index - 1]!) : null,
  }
}

/** 合成页 renderLayout 公共字段（ssg / dev 共用）：标题 / 模板 / 描述 / body / 空 pager。
 *  siteBase = config.base（子路径部署前缀，穿线到所有内部 href）；labels = 分页导航文案。 */
export function blogSyntheticLayoutFields(
  page: BlogListPage | BlogTagPage,
  siteTitle: string,
  siteDescription: string,
  siteBase?: string,
  labels?: BlogPaginationLabels,
): {
  title: string
  titleTemplate: string | false | undefined
  description: string
  headings: []
  bodyHtml: string
  bodyOverride: string
  pager: { prev: null; next: null }
  sidebarActive: string
} {
  const isList = 'current' in page
  if (isList) {
    const list = page as BlogListPage
    return {
      title: siteTitle,
      // 列表页标题 = 站点标题（titleTemplate false 防「标题 · 标题」双写）
      titleTemplate: false,
      description: siteDescription,
      headings: [],
      bodyHtml: '',
      // h1 = 站点/语言标题（与 <title> 同源；axe page-has-heading-one）
      bodyOverride: buildBlogListBody(list, siteBase, labels, siteTitle),
      pager: { prev: null, next: null },
      sidebarActive: '',
    }
  }
  const tag = page as BlogTagPage
  return {
    title: tag.tag,
    titleTemplate: undefined,
    description: tag.tag,
    headings: [],
    bodyHtml: '',
    bodyOverride: buildBlogTagBody(tag.posts, tag.tag, tag.base, siteBase),
    pager: { prev: null, next: null },
    sidebarActive: '',
  }
}

/** 路由唯一性（含 locale 前缀的完整路由）：冲突抛错并列出双方源文件。
 *  覆盖「同文件形态撞车」（a.md 与 a/index.md 同路由静默坍缩）与 slug 覆写撞车。 */
export function assertUniqueRoutes(posts: readonly BlogPostMeta[]): void {
  const byRoute = new Map<string, string>()
  for (const post of posts) {
    const existing = byRoute.get(post.route)
    if (existing !== undefined) {
      throw new Error(`blog 路由冲突：${post.route}（${existing} 与 ${post.source}）`)
    }
    byRoute.set(post.route, post.source)
  }
}

/** XML 转义（文本 / 属性通用：& < > " 全转义——引号在文本节点转义恒合法）。 */
function esc(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

const RFC822_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const
const RFC822_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const
const pad2 = (n: number): string => String(n).padStart(2, '0')

/** RFC 822 日期（RSS pubDate / lastBuildDate，UTC GMT 形态，英文日 / 月缩写）。 */
export function rfc822(date: Date): string {
  return (
    `${RFC822_DAYS[date.getUTCDay()]}, ${pad2(date.getUTCDate())} ${RFC822_MONTHS[date.getUTCMonth()]} ` +
    `${date.getUTCFullYear()} ${pad2(date.getUTCHours())}:${pad2(date.getUTCMinutes())}:${pad2(date.getUTCSeconds())} GMT`
  )
}

/** RSS 2.0 feed 构建选项（纯数据，不触文件系统）。 */
export interface RssFeedOptions {
  siteTitle: string
  /** 缺省回退 siteTitle（RSS channel description 必填）。 */
  siteDescription?: string
  /** 站点绝对源（已去尾斜杠更佳；本函数再做去尾斜杠）。 */
  siteUrl: string
  /** 子路径部署前缀（原样拼进所有绝对 URL）。 */
  base?: string
  /** BCP-47 语言标签（channel <language>，如 zh-CN / en）。 */
  language: string
  /** 已收录（draft 已门控）的 post 列表；内部按 date 倒序取前 limit 篇。 */
  posts: readonly BlogPostMeta[]
  limit: number
}

/**
 * 构建 RSS 2.0 feed（摘要制 item：title / link / guid / pubDate / description /
 * category×tags）。用户内容全转义；item link = siteUrl + base + route 绝对 URL。
 * 空 posts 产出合法空 channel（无 item、无 lastBuildDate）。
 */
export function buildRssFeed(opts: RssFeedOptions): string {
  // base 归一形态带尾斜杠（/oaspress/）——去尾斜杠再拼，防双斜杠
  const origin = opts.siteUrl.replace(/\/+$/, '') + (opts.base ?? '').replace(/\/+$/, '')
  const posts = [...opts.posts].sort((a, b) => b.date.getTime() - a.date.getTime()).slice(0, opts.limit)
  const items = posts
    .map((post) => {
      const link = `${origin}${encodeRoutePath(post.route)}`
      const categories = post.tags.map((tag) => `<category>${esc(tag)}</category>`).join('')
      return [
        '<item>',
        `<title>${esc(post.title)}</title>`,
        `<link>${esc(link)}</link>`,
        `<guid isPermaLink="true">${esc(link)}</guid>`,
        `<pubDate>${rfc822(post.date)}</pubDate>`,
        `<description>${esc(post.description)}</description>`,
        categories,
        '</item>',
      ]
        .filter((line) => line !== '')
        .join('')
    })
    .join('\n')
  const latest = posts[0]
  const channel = [
    '<channel>',
    `<title>${esc(opts.siteTitle)}</title>`,
    `<link>${esc(origin)}</link>`,
    `<description>${esc(opts.siteDescription ?? opts.siteTitle)}</description>`,
    `<language>${esc(opts.language)}</language>`,
    latest !== undefined ? `<lastBuildDate>${rfc822(latest.date)}</lastBuildDate>` : '',
    items,
    '</channel>',
  ]
    .filter((line) => line !== '')
    .join('\n')
  return `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0">\n${channel}\n</rss>\n`
}

/** 列表页视图数据（框架路由约定：无尾斜杠）。 */
export interface BlogListPage {
  /** 本页文章（date 倒序切片）。 */
  posts: BlogPostMeta[]
  /** 当前页码（1 起）。 */
  current: number
  /** 总页数。 */
  total: number
  /** 列表基路由（如 /posts、/en/posts）。 */
  base: string
  locale: string
}

/** 标签页视图数据。 */
export interface BlogTagPage {
  /** 标签原文（展示用；路由段为其 encodeURIComponent 形态）。 */
  tag: string
  posts: BlogPostMeta[]
  base: string
  locale: string
}

/** blog 合成页索引：route → 列表页 / 标签页视图数据（渲染层据此产 HTML）。 */
export interface BlogIndex {
  listPages: Map<string, BlogListPage>
  tagPages: Map<string, BlogTagPage>
}

/** 由已按 date 倒序的 post 列表构建合成页索引（纯函数）。 */
export function buildBlogIndex(
  config: { blog?: NormalizedBlogConfig },
  posts: readonly BlogPostMeta[],
): BlogIndex {
  const listPages = new Map<string, BlogListPage>()
  const tagPages = new Map<string, BlogTagPage>()
  const blog = config.blog
  if (blog === undefined) return { listPages, tagPages }

  const byLocale = new Map<string, BlogPostMeta[]>()
  for (const post of posts) {
    const list = byLocale.get(post.locale) ?? []
    list.push(post)
    byLocale.set(post.locale, list)
  }
  for (const [locale, localePosts] of byLocale) {
    const base = `${localePrefix(locale)}/${blog.dir}`
    const pages = paginate(localePosts, blog.postsPerPage)
    pages.forEach((pagePosts, i) => {
      listPages.set(i === 0 ? base : `${base}/page/${i + 1}`, {
        posts: pagePosts,
        current: i + 1,
        total: pages.length,
        base,
        locale,
      })
    })
    const tags: string[] = []
    for (const post of localePosts) {
      for (const tag of post.tags) {
        if (!tags.includes(tag)) tags.push(tag)
      }
    }
    for (const tag of tags) {
      // 键用 tag 原文（解码形态，与请求侧 decode 后匹配同源）；编码仅在输出 href
      tagPages.set(`${base}/tags/${tag}`, {
        tag,
        posts: localePosts.filter((post) => post.tags.includes(tag)),
        base,
        locale,
      })
    }
  }
  return { listPages, tagPages }
}

/** 日期呈现：UTC 的 YYYY-MM-DD（date-only 输入串原样等价；datetime 输入按 UTC 日历日）。 */
export function formatPostDate(date: Date): string {
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`
}

/**
 * 正文首段纯文本摘要（摘 markdown 记号，截断 maxLength 字符，多字节安全）。
 * 调用方通常传**已剥 frontmatter** 的 body；为直接调用方兼容完整源，仅在
 * 源以严格多行 frontmatter（`---\n` 起始、独立 `---` 行闭合）开头时剥离——
 * 正文以 `---` 主题分隔开头（无 frontmatter 结构）不会被误吞。取首个正文段落：
 * 跳过块级起始行（标题 / 围栏 / 容器 / 引用 / 列表 / 表格），硬换行的段落逐行
 * 累加，遇空行或新的块级起始行即收尾（与 markdown 分段语义同口径）。
 */
export function plainExcerpt(source: string, maxLength = 300): string {
  // 仅当首行 --- 起的块「形似 frontmatter」（块内存在 YAML 键值行，注释/纯文本行不算）
  // 才剥离——正文以 --- 主题分隔开头（含分隔后再现 ---）不会被误吞；CRLF 兼容。
  // 管线内调用传的是已剥 body，此剥离仅为直接调用完整源的兼容口。
  let body = source
  const fmMatch = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*\r?(?:\n|$)/.exec(source)
  if (fmMatch !== null && /^[ \t]*[^#\s][^:\r\n]*:/m.test(fmMatch[1]!)) {
    body = source.slice(fmMatch[0].length)
  }
  const lines = body.split('\n')
  const BLOCK_START_RE = /^(#{1,6}\s|```|~~~|:::\s|>|[-*+]\s|\d+\.\s|\|)/
  const THEMATIC_BREAK_RE = /^(?:-{3,}|\*{3,}|_{3,})$/
  const paragraph: string[] = []
  let started = false
  for (const line of lines) {
    const trimmed = line.trim()
    if (trimmed === '') {
      if (started) break
      continue
    }
    if (THEMATIC_BREAK_RE.test(trimmed)) {
      if (started) break
      continue
    }
    if (BLOCK_START_RE.test(trimmed)) {
      if (started) break
      continue
    }
    started = true
    paragraph.push(trimmed)
  }
  const text = paragraph.join(' ')
  const plain = text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\[[^\]]*\]/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/(\*|_)(.*?)\1/g, '$2')
    .replace(/~~(.*?)~~/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (plain === '') return ''
  const chars = Array.from(plain)
  return chars.length > maxLength ? chars.slice(0, maxLength).join('') + '…' : plain
}

/** 分页导航文案（locale UI 词表注入；缺省中文兜底）。 */
export interface BlogPaginationLabels {
  prev: string
  next: string
  nav: string
}
const DEFAULT_PAGINATION_LABELS: BlogPaginationLabels = { prev: '上一页', next: '下一页', nav: '分页' }

/** 文章卡片列表（列表页 / 标签页共用）：内部 href 统一过 withBase（base 子路径部署前缀）。 */
function blogCardList(
  posts: readonly BlogPostMeta[],
  base: string,
  siteBase?: string,
): string {
  const items = posts
    .map((post) => {
      const tags = post.tags
        .map(
          (tag) =>
            `<a class="blog-tag" href="${esc(withBase(siteBase, `${base}/tags/${encodeURIComponent(tag)}`))}">${esc(tag)}</a>`,
        )
        .join('')
      return [
        '<li>',
        '<article class="blog-card">',
        `<h2 class="blog-card-title"><a href="${esc(withBase(siteBase, encodeRoutePath(post.route)))}">${esc(post.title)}</a></h2>`,
        `<p class="blog-meta"><time datetime="${esc(formatPostDate(post.date))}">${esc(formatPostDate(post.date))}</time>${tags === '' ? '' : ` · ${tags}`}</p>`,
        post.description === '' ? '' : `<p class="blog-excerpt">${esc(post.description)}</p>`,
        '</article>',
        '</li>',
      ]
        .filter((line) => line !== '')
        .join('')
    })
    .join('\n')
  return `<ol class="blog-list">\n${items}\n</ol>`
}

/** 分页导航：上一页 / 页码 / 下一页（第 1 页无前链、末页无后链；href 过 withBase）。 */
function blogPagination(
  base: string,
  current: number,
  total: number,
  siteBase?: string,
  labels: BlogPaginationLabels = DEFAULT_PAGINATION_LABELS,
): string {
  if (total <= 1) return ''
  const link = (n: number): string => (n === 1 ? base : `${base}/page/${n}`)
  const pageLink = (n: number): string =>
    n === current
      ? `<span class="blog-page-current" aria-current="page">${n}</span>`
      : `<a href="${esc(withBase(siteBase, link(n)))}">${n}</a>`
  const parts: string[] = []
  if (current > 1) parts.push(`<a rel="prev" href="${esc(withBase(siteBase, link(current - 1)))}">${esc(labels.prev)}</a>`)
  for (let n = 1; n <= total; n += 1) parts.push(pageLink(n))
  if (current < total) parts.push(`<a rel="next" href="${esc(withBase(siteBase, link(current + 1)))}">${esc(labels.next)}</a>`)
  return `<nav class="blog-pagination" aria-label="${esc(labels.nav)}">${parts.join('\n')}</nav>`
}

/** 列表页 body（生成页模式；h1 = 站点/语言标题（axe page-has-heading-one），
 *  标题 / 摘要 / 标签 / 分页导航全转义，href 过 withBase）。 */
export function buildBlogListBody(
  page: BlogListPage,
  siteBase?: string,
  labels?: BlogPaginationLabels,
  heading?: string,
): string {
  return [
    heading === undefined || heading === '' ? '' : `<h1 class="blog-list-title">${esc(heading)}</h1>`,
    blogCardList(page.posts, page.base, siteBase),
    blogPagination(page.base, page.current, page.total, siteBase, labels),
  ]
    .filter((block) => block !== '')
    .join('\n')
}

/** 标签页 body（h1 为 tag 原文 + 该标签文章卡片列表）。 */
export function buildBlogTagBody(
  posts: readonly BlogPostMeta[],
  tag: string,
  base: string,
  siteBase?: string,
): string {
  return [`<h1 class="blog-tag-title">${esc(tag)}</h1>`, blogCardList(posts, base, siteBase)]
    .filter((block) => block !== '')
    .join('\n')
}
