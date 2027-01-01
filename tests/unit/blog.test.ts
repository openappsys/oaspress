/**
 * blog 纯函数核心单测：date 解析校验 / tags 归一 / 分页切分 / 合成路由（列表+标签）、
 * slug 冲突检测、locale 前缀推导。
 */

import { describe, expect, it } from 'vitest'
import {
  assertUniqueSlugs,
  blogRoutesFor,
  localePrefix,
  normalizeTags,
  paginate,
  parsePostDate,
  type BlogPostMeta,
} from '../../packages/oaspress/src/blog.js'

/** 造一个最小 post meta（字段齐全，调用方按需覆写）。 */
function post(overrides: Partial<BlogPostMeta> = {}): BlogPostMeta {
  return {
    route: '/posts/a/',
    locale: 'root',
    slug: 'a',
    title: 'A',
    date: new Date('2026-01-01T00:00:00Z'),
    tags: [],
    description: '',
    draft: false,
    ...overrides,
  }
}

describe('parsePostDate', () => {
  it('接受 ISO 日期字符串（时区按串内偏移解析）', () => {
    expect(parsePostDate('2026-12-31', 'a.md').toISOString()).toBe('2026-12-31T00:00:00.000Z')
    expect(parsePostDate('2026-12-31T10:00:00+08:00', 'a.md').toISOString()).toBe(
      '2026-12-31T02:00:00.000Z',
    )
  })

  it('接受 Date 实例（原样透传语义 = 引用同一时刻）', () => {
    const d = new Date('2026-06-15T12:00:00Z')
    expect(parsePostDate(d, 'a.md').getTime()).toBe(d.getTime())
  })

  it.each([
    ['缺失', undefined],
    ['null', null],
    ['数字', 20261231],
    ['非法字符串', '明天'],
    ['空串', ''],
  ])('%s抛错，错误信息含文件标签与字段名', (_label, value) => {
    expect(() => parsePostDate(value, 'posts/a.md')).toThrow(/posts\/a\.md.*date/)
  })
})

describe('normalizeTags', () => {
  it('去重保序', () => {
    expect(normalizeTags(['b', 'a', 'b'], 'a.md')).toEqual(['b', 'a'])
  })

  it('空数组 → []', () => {
    expect(normalizeTags([], 'a.md')).toEqual([])
  })

  it.each([
    ['非数组字符串', 'x'],
    ['含非字符串成员', ['a', 1]],
    ['数字', 42],
  ])('%s抛错（含文件标签）', (_label, value) => {
    expect(() => normalizeTags(value, 'posts/a.md')).toThrow(/posts\/a\.md.*tags/)
  })
})

describe('paginate', () => {
  it('25 条 / 每页 10 → 3 页 [10, 10, 5]', () => {
    const pages = paginate(Array.from({ length: 25 }, (_, i) => i), 10)
    expect(pages.map((p) => p.length)).toEqual([10, 10, 5])
    expect(pages[0]![9]).toBe(9)
    expect(pages[2]![0]).toBe(20)
  })

  it('恰整页 → 单页；空数组 → 零页；perPage=1 → 每页一条', () => {
    expect(paginate([1, 2], 2)).toHaveLength(1)
    expect(paginate([], 10)).toHaveLength(0)
    expect(paginate(['a', 'b'], 1)).toEqual([['a'], ['b']])
  })
})

describe('localePrefix', () => {
  it("root → 无前缀；其余 '/<key>'", () => {
    expect(localePrefix('root')).toBe('')
    expect(localePrefix('en')).toBe('/en')
  })
})

describe('blogRoutesFor', () => {
  const blog = { dir: 'posts', postsPerPage: 10, rss: true, rssLimit: 20 }

  it('未配置 blog → 空路由（功能关闭）', () => {
    const routes = blogRoutesFor({}, [post()])
    expect(routes.listRoutes).toEqual([])
    expect(routes.tagRoutes.size).toBe(0)
  })

  it('单页列表只产第 1 页路由（无空 page/1）', () => {
    const routes = blogRoutesFor({ blog }, [post(), post({ route: '/posts/b/', slug: 'b' })])
    expect(routes.listRoutes).toEqual(['/posts/'])
  })

  it('25 篇 → /posts/ + /posts/page/2/ + /posts/page/3/', () => {
    const posts = Array.from({ length: 25 }, (_, i) =>
      post({ route: `/posts/p${i}/`, slug: `p${i}` }),
    )
    expect(blogRoutesFor({ blog }, posts).listRoutes).toEqual([
      '/posts/',
      '/posts/page/2/',
      '/posts/page/3/',
    ])
  })

  it('标签路由 encodeURIComponent（中文 tag）+ tagRoutes value 为原文', () => {
    const routes = blogRoutesFor({ blog }, [
      post({ tags: ['发布', 'note'] }),
      post({ route: '/posts/b/', slug: 'b', tags: ['发布'] }),
    ])
    // 排序后比对（'%' < 'n'，编码后的中文 tag 排前）
    expect([...routes.tagRoutes.keys()].sort()).toEqual([
      `/posts/tags/${encodeURIComponent('发布')}/`,
      '/posts/tags/note/',
    ])
    expect(routes.tagRoutes.get(`/posts/tags/${encodeURIComponent('发布')}/`)).toBe('发布')
  })

  it('多 locale：root 无前缀、en 带前缀；无 posts 的 locale 不产路由', () => {
    const posts = [
      post(),
      post({ route: '/en/posts/a/', locale: 'en', slug: 'a' }),
      post({ route: '/en/posts/b/', locale: 'en', slug: 'b', tags: ['x'] }),
    ]
    const routes = blogRoutesFor({ blog }, posts)
    expect(routes.listRoutes).toContain('/posts/')
    expect(routes.listRoutes).toContain('/en/posts/')
    expect(routes.tagRoutes.has(`/en/posts/tags/x/`)).toBe(true)
    expect(routes.tagRoutes.has(`/posts/tags/x/`)).toBe(false)
  })

  it('自定义 dir 与 postsPerPage 生效', () => {
    const routes = blogRoutesFor(
      { blog: { ...blog, dir: 'notes', postsPerPage: 1 } },
      [post({ route: '/notes/a/', slug: 'a' }), post({ route: '/notes/b/', slug: 'b' })],
    )
    expect(routes.listRoutes).toEqual(['/notes/', '/notes/page/2/'])
  })
})

describe('assertUniqueSlugs', () => {
  it('同 locale slug 冲突抛错（列出冲突双方 route）', () => {
    expect(() =>
      assertUniqueSlugs([post(), post({ route: '/posts/a2/', title: 'A2' })]),
    ).toThrow(/\/posts\/a\/.*\/posts\/a2\//)
  })

  it('跨 locale 同 slug 合法（各自命名空间独立）', () => {
    expect(() =>
      assertUniqueSlugs([post(), post({ route: '/en/posts/a/', locale: 'en', title: 'A' })]),
    ).not.toThrow()
  })

  it('无冲突静默通过', () => {
    expect(() => assertUniqueSlugs([post(), post({ route: '/posts/b/', slug: 'b' })])).not.toThrow()
  })
})
