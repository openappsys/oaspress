/**
 * blog 纯函数核心（v0.1.3）：post meta 归一校验、分页切分、合成路由（列表 / 标签）、
 * slug 冲突检测、RSS 2.0 构建、列表 / 标签页 body 生成。
 *
 * 本模块不碰文件系统与渲染管线——收集层（ssg.ts）把 posts 的 route / locale /
 * 正文摘要备好交进来，路由与产物形态在这里按统一口径推导，供 build / serve / dev
 * 三态共用。draft 门控在收集层按部署形态（build+serve 排除 / dev 渲染）处理，
 * 本模块只消费「已决定是否收录」的 post 列表。
 */

import type { BlogConfig } from './types.js'

/** blog 文章元数据（收集层产出，归一校验后进入本模块）。 */
export interface BlogPostMeta {
  /** 文章页路由（含 locale 前缀、以 / 收尾，如 /posts/a/、/en/posts/a/）。 */
  route: string
  /** locale key（'root' 表示默认语言，其余为 URL 前缀段，与 config.locales 同源）。 */
  locale: string
  /** 路由 slug（文件名去扩展名或 frontmatter slug 覆写）。 */
  slug: string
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

/** tags 归一：字符串数组去重保序；非数组 / 含非字符串成员抛错（含文件标签）。 */
export function normalizeTags(value: unknown, fileLabel: string): string[] {
  if (!Array.isArray(value)) {
    throw new Error(`${fileLabel}: frontmatter tags 期望字符串数组，收到 ${typeof value}`)
  }
  const tags: string[] = []
  for (const item of value) {
    if (typeof item !== 'string' || item === '') {
      throw new Error(`${fileLabel}: frontmatter tags 期望字符串数组，收到非字符串成员（${typeof item}）`)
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

/** blog 合成路由清单：列表页（含分页）+ 标签页（route → tag 原文）。 */
export interface BlogSyntheticRoutes {
  listRoutes: string[]
  tagRoutes: Map<string, string>
}

/**
 * 由已排序（date 倒序）的 post 列表推导合成路由。未配置 blog → 空清单；
 * 无 posts 的 locale 不产路由（无空壳）。
 */
export function blogRoutesFor(
  config: { blog?: BlogConfig },
  posts: readonly BlogPostMeta[],
): BlogSyntheticRoutes {
  const blog = config.blog
  const listRoutes: string[] = []
  const tagRoutes = new Map<string, string>()
  if (blog === undefined) return { listRoutes, tagRoutes }

  const byLocale = new Map<string, BlogPostMeta[]>()
  for (const post of posts) {
    const list = byLocale.get(post.locale) ?? []
    list.push(post)
    byLocale.set(post.locale, list)
  }
  for (const [locale, localePosts] of byLocale) {
    const base = `${localePrefix(locale)}/${blog.dir}`
    const pages = paginate(localePosts, blog.postsPerPage)
    listRoutes.push(`${base}/`)
    for (let n = 2; n <= pages.length; n += 1) {
      listRoutes.push(`${base}/page/${n}/`)
    }
    const tags: string[] = []
    for (const post of localePosts) {
      for (const tag of post.tags) {
        if (!tags.includes(tag)) tags.push(tag)
      }
    }
    for (const tag of tags) {
      tagRoutes.set(`${base}/tags/${encodeURIComponent(tag)}/`, tag)
    }
  }
  return { listRoutes, tagRoutes }
}

/** slug 唯一性：同 locale 内冲突抛错（列出冲突双方文章 route）。 */
export function assertUniqueSlugs(posts: readonly BlogPostMeta[]): void {
  const byLocale = new Map<string, Map<string, string>>()
  for (const post of posts) {
    const slugs = byLocale.get(post.locale) ?? new Map<string, string>()
    const existing = slugs.get(post.slug)
    if (existing !== undefined) {
      throw new Error(`blog slug 冲突（locale=${post.locale}，slug=${post.slug}）：${existing} 与 ${post.route}`)
    }
    slugs.set(post.slug, post.route)
    byLocale.set(post.locale, slugs)
  }
}
