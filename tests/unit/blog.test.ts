/**
 * blog 纯函数核心单测：date 解析校验 / tags 归一 / 分页切分 / 合成路由（列表+标签）、
 * slug 冲突检测、locale 前缀推导。
 */

import { describe, expect, it } from 'vitest'
import {
  assertUniqueRoutes,
  buildBlogIndex,
  buildBlogListBody,
  buildBlogTagBody,
  buildRssFeed,
  localePrefix,
  normalizeTags,
  paginate,
  parsePostDate,
  plainExcerpt,
  type BlogPostMeta,
} from '../../packages/oaspress/src/blog.js'

/** 造一个最小 post meta（字段齐全，调用方按需覆写）。 */
function post(overrides: Partial<BlogPostMeta> = {}): BlogPostMeta {
  return {
    route: '/posts/a/',
    locale: 'root',
    slug: 'a',
    source: 'posts/a.md',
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

describe('buildBlogIndex 路由清单', () => {
  const blog = { dir: 'posts', postsPerPage: 10, rss: true, rssLimit: 20 }

  it('未配置 blog → 空索引（功能关闭）', () => {
    const index = buildBlogIndex({}, [post()])
    expect([...index.listPages.keys()]).toEqual([])
    expect(index.tagPages.size).toBe(0)
  })

  it('单页列表只产第 1 页路由（无空 page/1）', () => {
    const index = buildBlogIndex({ blog }, [post(), post({ route: '/posts/b/', slug: 'b', source: 'posts/b.md' })])
    expect([...index.listPages.keys()]).toEqual(['/posts'])
  })

  it('25 篇 → /posts + /posts/page/2 + /posts/page/3', () => {
    const posts = Array.from({ length: 25 }, (_, i) => post({ route: `/posts/p${i}/`, slug: `p${i}` }))
    expect([...buildBlogIndex({ blog }, posts).listPages.keys()]).toEqual([
      '/posts',
      '/posts/page/2',
      '/posts/page/3',
    ])
  })

  it('标签路由键为原文形态（请求侧统一 decode 后匹配；编码仅在输出 href）', () => {
    const index = buildBlogIndex({ blog }, [
      post({ tags: ['发布', 'note'] }),
      post({ route: '/posts/b/', slug: 'b', source: 'posts/b.md', tags: ['发布'] }),
    ])
    expect([...index.tagPages.keys()].sort()).toEqual(['/posts/tags/note', '/posts/tags/发布'])
    expect(index.tagPages.get('/posts/tags/发布')?.tag).toBe('发布')
  })

  it('多 locale：root 无前缀、en 带前缀；无 posts 的 locale 不产路由', () => {
    const posts = [
      post(),
      post({ route: '/en/posts/a/', locale: 'en', slug: 'a' }),
      post({ route: '/en/posts/b/', locale: 'en', slug: 'b', tags: ['x'] }),
    ]
    const index = buildBlogIndex({ blog }, posts)
    expect([...index.listPages.keys()]).toContain('/posts')
    expect([...index.listPages.keys()]).toContain('/en/posts')
    expect(index.tagPages.has('/en/posts/tags/x')).toBe(true)
    expect(index.tagPages.has('/posts/tags/x')).toBe(false)
  })

  it('自定义 dir 与 postsPerPage 生效', () => {
    const index = buildBlogIndex(
      { blog: { ...blog, dir: 'notes', postsPerPage: 1 } },
      [post({ route: '/notes/a/', slug: 'a' }), post({ route: '/notes/b/', slug: 'b' })],
    )
    expect([...index.listPages.keys()]).toEqual(['/notes', '/notes/page/2'])
  })
})

describe('assertUniqueRoutes', () => {
  it('同路由冲突抛错（列出冲突双方源文件）——覆盖 a.md 与 a/index.md 文件形态撞车', () => {
    expect(() =>
      assertUniqueRoutes([
        post({ route: '/posts/a', source: 'posts/a.md' }),
        post({ route: '/posts/a', slug: 'index', source: 'posts/a/index.md' }),
      ]),
    ).toThrow(/\/posts\/a.*posts\/a\.md.*posts\/a\/index\.md/)
  })

  it('slug 覆写撞车（不同文件 slug 相同 → 同路由）同样拦截', () => {
    expect(() =>
      assertUniqueRoutes([
        post({ route: '/posts/x', slug: 'x', source: 'posts/a.md' }),
        post({ route: '/posts/x', slug: 'x', source: 'posts/b.md' }),
      ]),
    ).toThrow(/\/posts\/x.*posts\/b\.md/)
  })

  it('仅 slug 相同而路由不同（未覆写文件名不同）合法', () => {
    expect(() =>
      assertUniqueRoutes([post({ source: 'posts/a.md' }), post({ route: '/posts/b/', slug: 'a', source: 'posts/b.md' })]),
    ).not.toThrow()
  })

  it('跨 locale 同路由段合法（前缀不同即不同路由）', () => {
    expect(() =>
      assertUniqueRoutes([post(), post({ route: '/en/posts/a/', locale: 'en', source: 'en/posts/a.md' })]),
    ).not.toThrow()
  })
})

describe('buildRssFeed', () => {
  const feedOpts = {
    siteTitle: 'OAS 文档',
    siteUrl: 'https://example.com',
    language: 'zh-CN',
    posts: [] as BlogPostMeta[],
    limit: 20,
  }
  const dated = (day: string, overrides: Partial<BlogPostMeta> = {}): BlogPostMeta =>
    post({ date: new Date(`${day}T08:00:00Z`), ...overrides })

  it('channel 骨架齐全：XML 声明 / rss version / title / link / description / language', () => {
    const xml = buildRssFeed(feedOpts)
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true)
    expect(xml).toContain('<rss version="2.0">')
    expect(xml).toContain('<title>OAS 文档</title>')
    expect(xml).toContain('<link>https://example.com</link>')
    expect(xml).toContain('<description>OAS 文档</description>')
    expect(xml).toContain('<language>zh-CN</language>')
  })

  it('description 缺省回退 siteTitle；base 拼进 channel link 与 item link', () => {
    const xml = buildRssFeed({
      ...feedOpts,
      siteDescription: '站点描述',
      base: '/docs',
      posts: [dated('2026-01-01', { route: '/posts/a/' })],
    })
    expect(xml).toContain('<description>站点描述</description>')
    expect(xml).toContain('<link>https://example.com/docs</link>')
    expect(xml).toContain('<link>https://example.com/docs/posts/a/</link>')
  })

  it('item 按 date 倒序、limit 截断、pubDate 为 RFC 822 GMT', () => {
    const xml = buildRssFeed({
      ...feedOpts,
      limit: 2,
      posts: [
        dated('2026-01-05', { route: '/posts/oldest/', slug: 'oldest', title: '最旧' }),
        dated('2026-03-01', { route: '/posts/newest/', slug: 'newest', title: '最新' }),
        dated('2026-02-01', { route: '/posts/mid/', slug: 'mid', title: '中间' }),
      ],
    })
    const items = xml.split('<item>').slice(1)
    expect(items).toHaveLength(2)
    expect(items[0]).toContain('<title>最新</title>')
    expect(items[1]).toContain('<title>中间</title>')
    expect(items[0]).toContain('<pubDate>Sun, 01 Mar 2026 08:00:00 GMT</pubDate>')
    expect(items[0]).toContain('<guid isPermaLink="true">https://example.com/posts/newest/</guid>')
    expect(xml).toContain('<lastBuildDate>Sun, 01 Mar 2026 08:00:00 GMT</lastBuildDate>')
  })

  it('XML 全转义：标题含标签与 &、中文标签进 category', () => {
    const xml = buildRssFeed({
      ...feedOpts,
      posts: [
        dated('2026-01-01', {
          title: '用法 <a href="x">& 注意',
          description: '摘要含 <b> & "引号"',
          tags: ['发布'],
        }),
      ],
    })
    expect(xml).not.toContain('<title>用法 <a')
    expect(xml).toContain('&lt;a href=&quot;x&quot;&gt;')
    expect(xml).toContain('&lt;b&gt; &amp; &quot;引号&quot;')
    expect(xml).toContain('<category>发布</category>')
  })

  it('base 带尾斜杠（归一形态 /oaspress/）不产双斜杠', () => {
    const xml = buildRssFeed({
      ...feedOpts,
      base: '/oaspress/',
      posts: [dated('2026-01-01', { route: '/posts/a' })],
    })
    expect(xml).toContain('<link>https://example.com/oaspress</link>')
    expect(xml).toContain('<link>https://example.com/oaspress/posts/a</link>')
    expect(xml).not.toContain('//posts')
  })

  it('base 带尾斜杠（归一形态 /oaspress/）不产双斜杠', () => {
    const xml = buildRssFeed({
      ...feedOpts,
      base: '/oaspress/',
      posts: [dated('2026-01-01', { route: '/posts/a' })],
    })
    expect(xml).toContain('<link>https://example.com/oaspress</link>')
    expect(xml).toContain('<link>https://example.com/oaspress/posts/a</link>')
    expect(xml).not.toContain('//posts')
  })

  it('空 posts：合法空 channel，无 item、无 lastBuildDate', () => {
    const xml = buildRssFeed(feedOpts)
    expect(xml).not.toContain('<item>')
    expect(xml).not.toContain('lastBuildDate')
    expect(xml.trim().endsWith('</rss>')).toBe(true)
  })
})
describe('buildBlogListBody / buildBlogTagBody 结构与分页导航', () => {
  const manyPosts = Array.from({ length: 25 }, (_, i) =>
    post({ route: `/posts/p${i}`, slug: `p${i}`, title: `第${i}篇` }),
  )
  const paged = (current: number) => {
    const pages = paginate(manyPosts, 10)
    return buildBlogListBody({
      posts: pages[current - 1]!,
      current,
      total: pages.length,
      base: '/posts',
      locale: 'root',
    })
  }

  it('卡片语义：标题链接 / <time datetime> / 摘要 / 标签徽标', () => {
    const body = buildBlogListBody({
      posts: [post({ description: '摘要文字', tags: ['note'] })],
      current: 1,
      total: 1,
      base: '/posts',
      locale: 'root',
    })
    expect(body).toContain('<a href="/posts/a/">A</a>')
    expect(body).toContain('<time datetime="2026-01-01">2026-01-01</time>')
    expect(body).toContain('摘要文字')
    expect(body).toContain('class="blog-tag"')
  })

  it('第 1 页：有 rel=next 无 rel=prev；aria-current 落当前页码', () => {
    const body = paged(1)
    expect(body).toContain('rel="next"')
    expect(body).not.toContain('rel="prev"')
    expect(body).toContain('aria-current="page">1</span>')
    expect(body).toContain('href="/posts/page/2"')
  })

  it('中间页：prev / next 并存，页码链齐全', () => {
    const body = paged(2)
    expect(body).toContain('rel="prev"')
    expect(body).toContain('rel="next"')
    expect(body).toContain('href="/posts"')
    expect(body).toContain('href="/posts/page/3"')
  })

  it('末页：有 rel=prev 无 rel=next', () => {
    const body = paged(3)
    expect(body).toContain('rel="prev"')
    expect(body).not.toContain('rel="next"')
  })

  it('单页列表不产分页导航', () => {
    const body = buildBlogListBody({ posts: [post()], current: 1, total: 1, base: '/posts', locale: 'root' })
    expect(body).not.toContain('blog-pagination')
  })

  it('标签页 h1 为 tag 原文且含该标签文章卡片', () => {
    const body = buildBlogTagBody([post({ title: '带标签篇' })], '发布', '/posts')
    expect(body).toContain('<h1 class="blog-tag-title">发布</h1>')
    expect(body).toContain('带标签篇')
  })

  it('plainExcerpt：去 frontmatter / 跳过标题行 / 去 markdown 记号 / 截断', () => {
    const source = '---\ntitle: x\n---\n\n# 大标题\n\n首段 **加粗** 与 [链接](/x) 与 `代码`。\n\n次段。\n'
    expect(plainExcerpt(source)).toBe('首段 加粗 与 链接 与 代码。')
    const long = '汉'.repeat(400)
    const excerpt = plainExcerpt(`---\nt: 1\n---\n\n${long}`)
    expect(Array.from(excerpt).length).toBe(301)
    expect(excerpt.endsWith('…')).toBe(true)
  })
})

describe('assertUniqueRoutes', () => {
  it('同路由冲突抛错（列出冲突双方源文件）——覆盖 a.md 与 a/index.md 文件形态撞车', () => {
    expect(() =>
      assertUniqueRoutes([
        post({ route: '/posts/a', source: 'posts/a.md' }),
        post({ route: '/posts/a', slug: 'index', source: 'posts/a/index.md' }),
      ]),
    ).toThrow(/\/posts\/a.*posts\/a\.md.*posts\/a\/index\.md/)
  })

  it('slug 覆写撞车（不同文件 slug 相同 → 同路由）同样拦截', () => {
    expect(() =>
      assertUniqueRoutes([
        post({ route: '/posts/x', slug: 'x', source: 'posts/a.md' }),
        post({ route: '/posts/x', slug: 'x', source: 'posts/b.md' }),
      ]),
    ).toThrow(/\/posts\/x.*posts\/b\.md/)
  })

  it('仅 slug 相同而路由不同（未覆写文件名不同）合法', () => {
    expect(() =>
      assertUniqueRoutes([post({ source: 'posts/a.md' }), post({ route: '/posts/b/', slug: 'a', source: 'posts/b.md' })]),
    ).not.toThrow()
  })

  it('跨 locale 同路由段合法（前缀不同即不同路由）', () => {
    expect(() =>
      assertUniqueRoutes([post(), post({ route: '/en/posts/a/', locale: 'en', source: 'en/posts/a.md' })]),
    ).not.toThrow()
  })
})
*
 * blog 纯函数核心单测：date 解析校验 / tags 归一 / 分页切分 / 合成路由（列表+标签）、
 * slug 冲突检测、locale 前缀推导。
 */

import { describe, expect, it } from 'vitest'
import {
  assertUniqueRoutes,
  buildBlogIndex,
  buildBlogListBody,
  buildBlogTagBody,
  buildRssFeed,
  localePrefix,
  normalizeTags,
  paginate,
  parsePostDate,
  plainExcerpt,
  type BlogPostMeta,
} from '../../packages/oaspress/src/blog.js'

/** 造一个最小 post meta（字段齐全，调用方按需覆写）。 */
function post(overrides: Partial<BlogPostMeta> = {}): BlogPostMeta {
  return {
    route: '/posts/a/',
    locale: 'root',
    slug: 'a',
    source: 'posts/a.md',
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

describe('buildBlogIndex 路由清单', () => {
  const blog = { dir: 'posts', postsPerPage: 10, rss: true, rssLimit: 20 }

  it('未配置 blog → 空索引（功能关闭）', () => {
    const index = buildBlogIndex({}, [post()])
    expect([...index.listPages.keys()]).toEqual([])
    expect(index.tagPages.size).toBe(0)
  })

  it('单页列表只产第 1 页路由（无空 page/1）', () => {
    const index = buildBlogIndex({ blog }, [post(), post({ route: '/posts/b/', slug: 'b', source: 'posts/b.md' })])
    expect([...index.listPages.keys()]).toEqual(['/posts'])
  })

  it('25 篇 → /posts + /posts/page/2 + /posts/page/3', () => {
    const posts = Array.from({ length: 25 }, (_, i) => post({ route: `/posts/p${i}/`, slug: `p${i}` }))
    expect([...buildBlogIndex({ blog }, posts).listPages.keys()]).toEqual([
      '/posts',
      '/posts/page/2',
      '/posts/page/3',
    ])
  })

  it('标签路由键为原文形态（请求侧统一 decode 后匹配；编码仅在输出 href）', () => {
    const index = buildBlogIndex({ blog }, [
      post({ tags: ['发布', 'note'] }),
      post({ route: '/posts/b/', slug: 'b', source: 'posts/b.md', tags: ['发布'] }),
    ])
    expect([...index.tagPages.keys()].sort()).toEqual(['/posts/tags/note', '/posts/tags/发布'])
    expect(index.tagPages.get('/posts/tags/发布')?.tag).toBe('发布')
  })

  it('多 locale：root 无前缀、en 带前缀；无 posts 的 locale 不产路由', () => {
    const posts = [
      post(),
      post({ route: '/en/posts/a/', locale: 'en', slug: 'a' }),
      post({ route: '/en/posts/b/', locale: 'en', slug: 'b', tags: ['x'] }),
    ]
    const index = buildBlogIndex({ blog }, posts)
    expect([...index.listPages.keys()]).toContain('/posts')
    expect([...index.listPages.keys()]).toContain('/en/posts')
    expect(index.tagPages.has('/en/posts/tags/x')).toBe(true)
    expect(index.tagPages.has('/posts/tags/x')).toBe(false)
  })

  it('自定义 dir 与 postsPerPage 生效', () => {
    const index = buildBlogIndex(
      { blog: { ...blog, dir: 'notes', postsPerPage: 1 } },
      [post({ route: '/notes/a/', slug: 'a' }), post({ route: '/notes/b/', slug: 'b' })],
    )
    expect([...index.listPages.keys()]).toEqual(['/notes', '/notes/page/2'])
  })
})

describe('assertUniqueRoutes', () => {
  it('同路由冲突抛错（列出冲突双方源文件）——覆盖 a.md 与 a/index.md 文件形态撞车', () => {
    expect(() =>
      assertUniqueRoutes([
        post({ route: '/posts/a', source: 'posts/a.md' }),
        post({ route: '/posts/a', slug: 'index', source: 'posts/a/index.md' }),
      ]),
    ).toThrow(/\/posts\/a.*posts\/a\.md.*posts\/a\/index\.md/)
  })

  it('slug 覆写撞车（不同文件 slug 相同 → 同路由）同样拦截', () => {
    expect(() =>
      assertUniqueRoutes([
        post({ route: '/posts/x', slug: 'x', source: 'posts/a.md' }),
        post({ route: '/posts/x', slug: 'x', source: 'posts/b.md' }),
      ]),
    ).toThrow(/\/posts\/x.*posts\/b\.md/)
  })

  it('仅 slug 相同而路由不同（未覆写文件名不同）合法', () => {
    expect(() =>
      assertUniqueRoutes([post({ source: 'posts/a.md' }), post({ route: '/posts/b/', slug: 'a', source: 'posts/b.md' })]),
    ).not.toThrow()
  })

  it('跨 locale 同路由段合法（前缀不同即不同路由）', () => {
    expect(() =>
      assertUniqueRoutes([post(), post({ route: '/en/posts/a/', locale: 'en', source: 'en/posts/a.md' })]),
    ).not.toThrow()
  })
})

describe('buildRssFeed', () => {
  const feedOpts = {
    siteTitle: 'OAS 文档',
    siteUrl: 'https://example.com',
    language: 'zh-CN',
    posts: [] as BlogPostMeta[],
    limit: 20,
  }
  const dated = (day: string, overrides: Partial<BlogPostMeta> = {}): BlogPostMeta =>
    post({ date: new Date(`${day}T08:00:00Z`), ...overrides })

  it('channel 骨架齐全：XML 声明 / rss version / title / link / description / language', () => {
    const xml = buildRssFeed(feedOpts)
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true)
    expect(xml).toContain('<rss version="2.0">')
    expect(xml).toContain('<title>OAS 文档</title>')
    expect(xml).toContain('<link>https://example.com</link>')
    expect(xml).toContain('<description>OAS 文档</description>')
    expect(xml).toContain('<language>zh-CN</language>')
  })

  it('description 缺省回退 siteTitle；base 拼进 channel link 与 item link', () => {
    const xml = buildRssFeed({
      ...feedOpts,
      siteDescription: '站点描述',
      base: '/docs',
      posts: [dated('2026-01-01', { route: '/posts/a/' })],
    })
    expect(xml).toContain('<description>站点描述</description>')
    expect(xml).toContain('<link>https://example.com/docs</link>')
    expect(xml).toContain('<link>https://example.com/docs/posts/a/</link>')
  })

  it('item 按 date 倒序、limit 截断、pubDate 为 RFC 822 GMT', () => {
    const xml = buildRssFeed({
      ...feedOpts,
      limit: 2,
      posts: [
        dated('2026-01-05', { route: '/posts/oldest/', slug: 'oldest', title: '最旧' }),
        dated('2026-03-01', { route: '/posts/newest/', slug: 'newest', title: '最新' }),
        dated('2026-02-01', { route: '/posts/mid/', slug: 'mid', title: '中间' }),
      ],
    })
    const items = xml.split('<item>').slice(1)
    expect(items).toHaveLength(2)
    expect(items[0]).toContain('<title>最新</title>')
    expect(items[1]).toContain('<title>中间</title>')
    expect(items[0]).toContain('<pubDate>Sun, 01 Mar 2026 08:00:00 GMT</pubDate>')
    expect(items[0]).toContain('<guid isPermaLink="true">https://example.com/posts/newest/</guid>')
    expect(xml).toContain('<lastBuildDate>Sun, 01 Mar 2026 08:00:00 GMT</lastBuildDate>')
  })

  it('XML 全转义：标题含标签与 &、中文标签进 category', () => {
    const xml = buildRssFeed({
      ...feedOpts,
      posts: [
        dated('2026-01-01', {
          title: '用法 <a href="x">& 注意',
          description: '摘要含 <b> & "引号"',
          tags: ['发布'],
        }),
      ],
    })
    expect(xml).not.toContain('<title>用法 <a')
    expect(xml).toContain('&lt;a href=&quot;x&quot;&gt;')
    expect(xml).toContain('&lt;b&gt; &amp; &quot;引号&quot;')
    expect(xml).toContain('<category>发布</category>')
  })

  it('base 带尾斜杠（归一形态 /oaspress/）不产双斜杠', () => {
    const xml = buildRssFeed({
      ...feedOpts,
      base: '/oaspress/',
      posts: [dated('2026-01-01', { route: '/posts/a' })],
    })
    expect(xml).toContain('<link>https://example.com/oaspress</link>')
    expect(xml).toContain('<link>https://example.com/oaspress/posts/a</link>')
    expect(xml).not.toContain('//posts')
  })

  it('空 posts：合法空 channel，无 item、无 lastBuildDate', () => {
    const xml = buildRssFeed(feedOpts)
    expect(xml).not.toContain('<item>')
    expect(xml).not.toContain('lastBuildDate')
    expect(xml.trim().endsWith('</rss>')).toBe(true)
  })
})
describe('buildBlogListBody / buildBlogTagBody 结构与分页导航', () => {
  const manyPosts = Array.from({ length: 25 }, (_, i) =>
    post({ route: `/posts/p${i}`, slug: `p${i}`, title: `第${i}篇` }),
  )
  const paged = (current: number) => {
    const pages = paginate(manyPosts, 10)
    return buildBlogListBody({
      posts: pages[current - 1]!,
      current,
      total: pages.length,
      base: '/posts',
      locale: 'root',
    })
  }

  it('卡片语义：标题链接 / <time datetime> / 摘要 / 标签徽标', () => {
    const body = buildBlogListBody({
      posts: [post({ description: '摘要文字', tags: ['note'] })],
      current: 1,
      total: 1,
      base: '/posts',
      locale: 'root',
    })
    expect(body).toContain('<a href="/posts/a/">A</a>')
    expect(body).toContain('<time datetime="2026-01-01">2026-01-01</time>')
    expect(body).toContain('摘要文字')
    expect(body).toContain('class="blog-tag"')
  })

  it('第 1 页：有 rel=next 无 rel=prev；aria-current 落当前页码', () => {
    const body = paged(1)
    expect(body).toContain('rel="next"')
    expect(body).not.toContain('rel="prev"')
    expect(body).toContain('aria-current="page">1</span>')
    expect(body).toContain('href="/posts/page/2"')
  })

  it('中间页：prev / next 并存，页码链齐全', () => {
    const body = paged(2)
    expect(body).toContain('rel="prev"')
    expect(body).toContain('rel="next"')
    expect(body).toContain('href="/posts"')
    expect(body).toContain('href="/posts/page/3"')
  })

  it('末页：有 rel=prev 无 rel=next', () => {
    const body = paged(3)
    expect(body).toContain('rel="prev"')
    expect(body).not.toContain('rel="next"')
  })

  it('单页列表不产分页导航', () => {
    const body = buildBlogListBody({ posts: [post()], current: 1, total: 1, base: '/posts', locale: 'root' })
    expect(body).not.toContain('blog-pagination')
  })

  it('标签页 h1 为 tag 原文且含该标签文章卡片', () => {
    const body = buildBlogTagBody([post({ title: '带标签篇' })], '发布', '/posts')
    expect(body).toContain('<h1 class="blog-tag-title">发布</h1>')
    expect(body).toContain('带标签篇')
  })

  it('plainExcerpt：去 frontmatter / 跳过标题行 / 去 markdown 记号 / 截断', () => {
    const source = '---\ntitle: x\n---\n\n# 大标题\n\n首段 **加粗** 与 [链接](/x) 与 `代码`。\n\n次段。\n'
    expect(plainExcerpt(source)).toBe('首段 加粗 与 链接 与 代码。')
    const long = '汉'.repeat(400)
    const excerpt = plainExcerpt(`---\nt: 1\n---\n\n${long}`)
    expect(Array.from(excerpt).length).toBe(301)
    expect(excerpt.endsWith('…')).toBe(true)
  })
})
describe('normalizeTags 路由安全（K3.1 整体评审 C1 加固）', () => {
  it.each([
    ['路径穿越', '../../../escape'],
    ['含斜杠', 'a/b'],
    ['反斜杠', 'a\\\\b'],
    ['URL 问号', 'a?b'],
    ['URL 井号', 'a#b'],
    ['百分号', 'a%b'],
    ['Windows 保留冒号', 'a:b'],
    ['点段', '..'],
    ['单点段', '.'],
  ])('拒绝 %s 标签（含文件标签与原文）', (_label, tag) => {
    expect(() => normalizeTags([tag], 'posts/a.md')).toThrow(/posts\/a\.md.*tags/)
  })

  it('中文 / Unicode / 常规符号标签合法', () => {
    expect(normalizeTags(['发布', 'C++', 'node.js', 'release notes'], 'a.md')).toEqual([
      '发布',
      'C++',
      'node.js',
      'release notes',
    ])
  })
})