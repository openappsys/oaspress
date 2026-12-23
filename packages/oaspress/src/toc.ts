/** 标题锚点 slug 与侧栏顺序工具。 */

/**
 * 生成 URL 友好的标题锚点：小写化、空白折叠为连字符，
 * 仅保留字母/数字/连字符（中文等 Unicode 字母原样保留）。
 */
export function slugify(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^\p{L}\p{N}-]+/gu, '')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
}

/** 同一页面内 slug 去重分配器：重名追加 `-1`、`-2`。 */
export class SlugAllocator {
  private readonly counts = new Map<string, number>()

  allocate(text: string): string {
    const base = slugify(text) || 'section'
    const seen = this.counts.get(base) ?? 0
    this.counts.set(base, seen + 1)
    return seen === 0 ? base : `${base}-${seen}`
  }
}

/** 从 frontmatter / markdown 源中提取的标题条目（供 toc 预览等场景）。 */
export interface TocEntry {
  level: number
  text: string
  slug: string
}
