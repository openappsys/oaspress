/**
 * 子路径部署（config.base）纯函数单测：normalizeBase 归一与非法拒绝、
 * withBase 前缀拼装（外链原样 / 幂等不重复加 / 未配置原样返回）、
 * stripBase 剥前缀（精确 base / 子路径 / 形似前缀不误剥）。
 */

import { beforeAll, describe, expect, it } from 'vitest'
import { baseNoSlash, normalizeBase, stripBase, withBase } from '../../packages/oaspress/src/base.js'
import { normalizeUserConfig } from '../../packages/oaspress/src/config.js'
import { MarkdownPipeline, createHighlighterFor, type ShikiHighlighter } from '../../packages/oaspress/src/markdown.js'
import type { DocsConfig } from '../../packages/oaspress/src/types.js'

/** 合法最小配置（sidebar 必填）。 */
function baseConfig(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    sidebar: [{ text: '指南', items: [{ text: '介绍', link: '/' }] }],
    ...extra,
  }
}

/** markdown 正文链接 / 图片改写用共享 highlighter（文件级建一次）。 */
let highlighter: ShikiHighlighter
beforeAll(async () => {
  highlighter = await createHighlighterFor(['text'])
})

/** 渲染一段 markdown（route 固定 /guide/a）。 */
function renderBody(source: string, extra: Record<string, unknown> = {}): string {
  const config = normalizeUserConfig(baseConfig(extra))
  const pipeline = new MarkdownPipeline(highlighter, config)
  return pipeline.render(source, '/guide/a').bodyHtml
}

describe('normalizeBase 归一', () => {
  it('未配置 / 空串 / "/" / 非字符串 → undefined（根路径部署）', () => {
    expect(normalizeBase(undefined)).toBeUndefined()
    expect(normalizeBase('')).toBeUndefined()
    expect(normalizeBase('   ')).toBeUndefined()
    expect(normalizeBase('/')).toBeUndefined()
    expect(normalizeBase('//')).toBeUndefined()
    expect(normalizeBase(123)).toBeUndefined()
    expect(normalizeBase(null)).toBeUndefined()
  })

  it('三种等价写法归一为 / 开头 / 结尾：oaspress、/oaspress、/oaspress/', () => {
    expect(normalizeBase('oaspress')).toBe('/oaspress/')
    expect(normalizeBase('/oaspress')).toBe('/oaspress/')
    expect(normalizeBase('/oaspress/')).toBe('/oaspress/')
    expect(normalizeBase(' /oaspress/ ')).toBe('/oaspress/')
  })

  it('多级子路径归一且折叠重复斜杠：/docs//v2 → /docs/v2/', () => {
    expect(normalizeBase('/docs/v2')).toBe('/docs/v2/')
    expect(normalizeBase('/docs//v2/')).toBe('/docs/v2/')
    expect(normalizeBase('///a///b///')).toBe('/a/b/')
  })

  it('含 :// 完整 URL 抛清晰中文错误', () => {
    expect(() => normalizeBase('https://example.com/oaspress/')).toThrowError(/base 配置不合法/)
    expect(() => normalizeBase('https://example.com/oaspress/')).toThrowError(/siteUrl/)
  })

  it('含 .. / . 相对段抛错；反斜杠与控制字符抛错；含 ? 或 # 抛错', () => {
    expect(() => normalizeBase('/oaspress/../secrets')).toThrowError(/\.\./)
    expect(() => normalizeBase('..')).toThrowError(/\.\./)
    expect(() => normalizeBase('.')).toThrowError(/\./)
    expect(() => normalizeBase('/oaspress\\demo')).toThrowError(/反斜杠/)
    // 内部控制字符（trim 不会剥掉）抛错；首尾空白按 trim 纪律剥掉不算非法
    expect(() => normalizeBase('/oa\u0007s-docs')).toThrowError(/控制字符|反斜杠/)
    expect(() => normalizeBase('/oaspress?x=1')).toThrowError(/\?/)
    expect(() => normalizeBase('/oaspress#frag')).toThrowError(/#/)
  })

  it('normalizeUserConfig 透传归一结果：合法收下、非法抛错、未配置 undefined', () => {
    expect(normalizeUserConfig(baseConfig({ base: '/oaspress' })).base).toBe('/oaspress/')
    expect(normalizeUserConfig(baseConfig()).base).toBeUndefined()
    expect(() => normalizeUserConfig(baseConfig({ base: 'http://x/y' }))).toThrowError(/base 配置不合法/)
  })
})

describe('baseNoSlash', () => {
  it('未启用返回空串，/oaspress/ → /oaspress，多级正确', () => {
    expect(baseNoSlash(undefined)).toBe('')
    expect(baseNoSlash('/')).toBe('')
    expect(baseNoSlash('/oaspress/')).toBe('/oaspress')
    expect(baseNoSlash('/docs/v2/')).toBe('/docs/v2')
  })
})

describe('withBase 前缀拼装', () => {
  const base = '/oaspress/'

  it('base 未配置时原样返回（未配 base 行为 100% 不变）', () => {
    expect(withBase(undefined, '/guide/a')).toBe('/guide/a')
    expect(withBase(undefined, '/')).toBe('/')
    expect(withBase('', '/guide/a')).toBe('/guide/a')
    expect(withBase('/', '/guide/a')).toBe('/guide/a')
  })

  it('外链 / 协议链接 / 协议相对 / 锚点 / 空串原样返回', () => {
    expect(withBase(base, 'https://example.com/x')).toBe('https://example.com/x')
    expect(withBase(base, 'http://example.com/')).toBe('http://example.com/')
    expect(withBase(base, 'mailto:a@b.c')).toBe('mailto:a@b.c')
    expect(withBase(base, 'tel:+123')).toBe('tel:+123')
    expect(withBase(base, '//cdn.example.com/x.js')).toBe('//cdn.example.com/x.js')
    expect(withBase(base, '#anchor')).toBe('#anchor')
    expect(withBase(base, '')).toBe('')
  })

  it('站内路径拼前缀：根路径 → base 本身，嵌套路径正确拼接', () => {
    expect(withBase(base, '/')).toBe('/oaspress/')
    expect(withBase(base, '/guide/a')).toBe('/oaspress/guide/a')
    expect(withBase(base, '/index.md')).toBe('/oaspress/index.md')
    // 相对段按站内路径处理
    expect(withBase(base, 'guide/a')).toBe('/oaspress/guide/a')
  })

  it('幂等：已是 base 本身或 base 下路径不重复加前缀', () => {
    expect(withBase(base, '/oaspress/')).toBe('/oaspress/')
    expect(withBase(base, '/oaspress')).toBe('/oaspress')
    expect(withBase(base, '/oaspress/guide/a')).toBe('/oaspress/guide/a')
    // 形似前缀（oaspress-other）不算已带前缀，正常拼
    expect(withBase(base, '/oaspress-other/x')).toBe('/oaspress/oaspress-other/x')
  })

  it('多级 base 拼接正确', () => {
    expect(withBase('/docs/v2/', '/guide/a')).toBe('/docs/v2/guide/a')
    expect(withBase('/docs/v2/', '/')).toBe('/docs/v2/')
  })
})

describe('stripBase 剥前缀', () => {
  const base = '/oaspress/'

  it('base 未配置时原样返回', () => {
    expect(stripBase(undefined, '/guide/a')).toBe('/guide/a')
    expect(stripBase('', '/oaspress/guide/a')).toBe('/oaspress/guide/a')
  })

  it('base 本身（带 / 不带尾斜杠）→ /', () => {
    expect(stripBase(base, '/oaspress')).toBe('/')
    expect(stripBase(base, '/oaspress/')).toBe('/')
  })

  it('base 下子路径剥前缀保留核心路由（含查询外的路径部分）', () => {
    expect(stripBase(base, '/oaspress/guide/a')).toBe('/guide/a')
    expect(stripBase(base, '/oaspress/en/guide/a')).toBe('/en/guide/a')
    expect(stripBase(base, '/oaspress/index.md')).toBe('/index.md')
    expect(stripBase('/docs/v2/', '/docs/v2/guide/a')).toBe('/guide/a')
  })

  it('非本 base 前缀不误剥：/oaspress-other/x 原样返回', () => {
    expect(stripBase(base, '/oaspress-other/x')).toBe('/oaspress-other/x')
    expect(stripBase(base, '/guide/a')).toBe('/guide/a')
    expect(stripBase(base, '/')).toBe('/')
  })
})

describe('markdown 正文站内根绝对链接与图片 src 自动补 base', () => {
  const SOURCE = [
    '[a](/guide/a)',
    '[root](/)',
    '[ext](https://example.com/p)',
    '[rel](./b)',
    '[hash](#x)',
    '[already](/oaspress/guide/a)',
    '',
    '![img](/pic.png)',
    '',
    '## 锚点标题',
  ].join('\n')

  it('配置 base：站内根绝对 href/src 补前缀，外链 / 相对 / hash 原样、已带前缀不双加', () => {
    const html = renderBody(SOURCE, { base: '/oaspress/' })
    expect(html).toContain('href="/oaspress/guide/a"')
    expect(html).toContain('href="/oaspress/"')
    expect(html).toContain('href="https://example.com/p"')
    expect(html).toContain('href="./b"')
    expect(html).toContain('href="#x"')
    // 幂等：已带前缀不产生 /oaspress/oaspress
    expect(html).toContain('href="/oaspress/guide/a"')
    expect(html).not.toContain('/oaspress/oaspress')
    expect(html).toContain('src="/oaspress/pic.png"')
    // 标题锚点链接（构建期注入的 #hash html_inline）不受影响
    expect(html).toMatch(/class="docs-heading-anchor" href="#[^"]*"/)
  })

  it('未配置 base：正文链接与图片输出与历史一致（根绝对 / 相对 / hash / 外链全部原样）', () => {
    const html = renderBody(SOURCE)
    expect(html).toContain('href="/guide/a"')
    expect(html).toContain('href="/"')
    expect(html).toContain('href="https://example.com/p"')
    expect(html).toContain('href="./b"')
    expect(html).toContain('href="#x"')
    expect(html).toContain('src="/pic.png"')
    expect(html).toContain('href="/oaspress/guide/a"')
    // 无自动补前缀：不存在双重前缀，也不存在补前缀后的独立根路径链接
    expect(html).not.toContain('/oaspress/oaspress')
    expect(html).not.toContain('href="/oaspress/"')
    expect(html).not.toContain('src="/oaspress/')
  })

  it('协议相对 // 与 mailto 链接不被改写', () => {
    const html = renderBody(
      ['[proto](//cdn.example.com/x)', '[mail](mailto:a@b.c)'].join('\n'),
      { base: '/oaspress/' },
    )
    expect(html).toContain('href="//cdn.example.com/x"')
    expect(html).toContain('href="mailto:a@b.c"')
  })
})


describe('collectDeadLinks 在子路径部署下的缺前缀死链检测', () => {
  it('不带 base 的根绝对链接报死链并提示 base；带前缀/相对链接放行；ignoreDeadLinks 可豁免', async () => {
    const { collectDeadLinks } = await import('../../packages/oaspress/src/dead-links.js')
    const { mkdtempSync, mkdirSync, rmSync, writeFileSync } = await import('node:fs')
    const { tmpdir } = await import('node:os')
    const pathMod = await import('node:path')
    const dir = mkdtempSync(pathMod.join(tmpdir(), 'oaspress-dead-base-'))
    try {
      mkdirSync(pathMod.join(dir, 'guide', 'a'), { recursive: true })
      writeFileSync(pathMod.join(dir, 'guide', 'a', 'index.html'), '<html><body>A</body></html>', 'utf8')
      writeFileSync(pathMod.join(dir, 'index.html'), '<html><body><a href="/guide/a">裸链接</a></body></html>', 'utf8')
      // 不配 base：平铺目录里 /guide/a 存在，原行为不误报
      expect(collectDeadLinks({ outDir: dir }).issues).toEqual([])
      // 配 base /oaspress/：/guide/a 缺 base 前缀 → 判死链且 reason 提示 base
      const strict = collectDeadLinks({ outDir: dir, base: '/oaspress/' })
      expect(strict.issues.length).toBe(1)
      expect(strict.issues[0]!.reason).toContain('base')
      // ignoreDeadLinks 豁免后放行（用于确需指向域名根的链接）
      expect(collectDeadLinks({ outDir: dir, base: '/oaspress/', ignoreDeadLinks: ['/guide/a'] }).issues).toEqual([])
      // 改成带前缀链接与相对链接后 0 死链
      writeFileSync(pathMod.join(dir, 'index.html'), '<html><body><a href="/oaspress/guide/a">带前缀</a><a href="guide/a/">相对</a></body></html>', 'utf8')
      expect(collectDeadLinks({ outDir: dir, base: '/oaspress/' }).issues).toEqual([])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})


describe('renderLayout 在 sidebar-first 骨架下的 .docs-brand 链接前缀', () => {
  it('根页/子页/语言页/homeHrefOverride 的品牌链接 href 都经 withBase 加 base', async () => {
    const { renderLayout } = await import('../../packages/oaspress/src/layout.js')
    const cfg = normalizeUserConfig(baseConfig({
      base: '/oaspress/',
      shellLayout: 'sidebar-first',
      locales: { root: { label: '中文' }, en: { label: 'English' } },
    })) as DocsConfig
    const mk = (route: string, homeHrefOverride?: string) => {
      const rendered = { title: 'T', description: 'D', html: '<p>x</p>', bodyHtml: '<p>x</p>', headings: [], route } as never
      return renderLayout({
        ...(rendered as object),
        config: cfg,
        route,
        assets: { scripts: [], styles: [] },
        pager: { prev: null, next: null },
        ...(homeHrefOverride !== undefined ? { homeHrefOverride } : {}),
      } as never)
    }
    const brandOf = (html: string): string => html.match(/<a class="docs-brand" href="([^"]+)"/)?.[1] ?? ''
    expect(brandOf(mk('/'))).toBe('/oaspress/')
    expect(brandOf(mk('/guide/a'))).toBe('/oaspress/')
    expect(brandOf(mk('/en/guide/a'))).toBe('/oaspress/en')
    expect(brandOf(mk('/v0-1/guide/a', '/v0-1'))).toBe('/oaspress/v0-1')
  })
})
