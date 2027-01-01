/**
 * 配置归一纯函数单测：normalizeUserConfig 默认值 / 非法回退 / 抛错路径 /
 * 函数引用保留（markdown.config、plugins 钩子）/ head 白名单清洗 / versions 校验。
 */

import { describe, expect, it } from 'vitest'
import { normalizeUserConfig, normalizeSpacing, isValidCssLength } from '../../packages/oaspress/src/config.js'
import { normalizeHeadTags } from '../../packages/oaspress/src/page-meta.js'
import type { DocsConfig } from '../../packages/oaspress/src/types.js'

/** 合法最小配置（sidebar 必填）。 */
function baseConfig(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    sidebar: [{ text: '指南', items: [{ text: '介绍', link: '/' }] }],
    ...extra,
  }
}

describe('normalizeUserConfig 默认值', () => {
  it('缺省字段补默认：title=文档站、lang=zh-CN、contentDir=.、outDir=dist', () => {
    const config = normalizeUserConfig(baseConfig())
    expect(config.title).toBe('文档站')
    expect(config.lang).toBe('zh-CN')
    expect(config.contentDir).toBe('.')
    expect(config.outDir).toBe('dist')
  })

  it('shellLayout 非法值静默回退 topbar，合法 sidebar-first 收下', () => {
    expect(normalizeUserConfig(baseConfig({ shellLayout: 'mega-menu' })).shellLayout).toBe('topbar')
    expect(normalizeUserConfig(baseConfig({ shellLayout: 'sidebar-first' })).shellLayout).toBe('sidebar-first')
  })

  it('themeSwitch / langSwitch 非法值回退 dropdown，icon 收下', () => {
    const bad = normalizeUserConfig(baseConfig({ themeSwitch: 'toggle', langSwitch: 'slider' }))
    expect(bad.themeSwitch).toBe('dropdown')
    expect(bad.langSwitch).toBe('dropdown')
    const good = normalizeUserConfig(baseConfig({ themeSwitch: 'icon', langSwitch: 'icon' }))
    expect(good.themeSwitch).toBe('icon')
    expect(good.langSwitch).toBe('icon')
  })

  it('switchTrigger 非法值回退 click，hover 收下', () => {
    expect(normalizeUserConfig(baseConfig({ switchTrigger: 'focus' })).switchTrigger).toBe('click')
    expect(normalizeUserConfig(baseConfig({ switchTrigger: 'hover' })).switchTrigger).toBe('hover')
  })

  it('versions 缺省时 config.versions 为 undefined（未启用不产数据）', () => {
    const config = normalizeUserConfig(baseConfig())
    expect(config.versions).toBeUndefined()
    expect(config.versions?.items).toBeUndefined()
  })

  it('logo 归一：未配 undefined、合法字符串保留、空白串回退 undefined', () => {
    // 未配置 → undefined（纯文字品牌区行为不变）
    expect(normalizeUserConfig(baseConfig()).logo).toBeUndefined()
    // 合法非空字符串原样保留
    expect(normalizeUserConfig(baseConfig({ logo: '/logo.svg' })).logo).toBe('/logo.svg')
    // 空串与纯空白视为未配置
    expect(normalizeUserConfig(baseConfig({ logo: '' })).logo).toBeUndefined()
    expect(normalizeUserConfig(baseConfig({ logo: '   ' })).logo).toBeUndefined()
    // 前后空白 trim 后保留；非字符串（数字 / 数组）视为未配置
    expect(normalizeUserConfig(baseConfig({ logo: ' /logo.svg ' })).logo).toBe('/logo.svg')
    expect(normalizeUserConfig(baseConfig({ logo: 42 })).logo).toBeUndefined()
    expect(normalizeUserConfig(baseConfig({ logo: ['/logo.svg'] })).logo).toBeUndefined()
  })
})

describe('normalizeUserConfig 抛错路径', () => {
  it('sidebar 缺失抛中文错误', () => {
    expect(() => normalizeUserConfig({ title: 'x' })).toThrowError(/sidebar 数组/)
  })

  it('sidebar 非数组（字符串）抛中文错误', () => {
    expect(() => normalizeUserConfig({ sidebar: 'not-array' })).toThrowError(/sidebar 数组/)
  })

  it('versions.items 里 dir 与 href 同配抛中文错误并带下标定位', () => {
    const raw = baseConfig({
      versions: { items: [{ label: 'v0.1', dir: './ver', href: 'https://example.com' }] },
    })
    expect(() => normalizeUserConfig(raw)).toThrowError(/二选一/)
    expect(() => normalizeUserConfig(raw)).toThrowError(/versions\.items\[0\]/)
  })

  it('versions prefix 与 locale key 冲突抛中文错误', () => {
    const raw = baseConfig({
      locales: { root: { label: '中文' }, en: { label: 'English' } },
      versions: { items: [{ label: 'v0.1', prefix: 'en', dir: './ver' }] },
    })
    expect(() => normalizeUserConfig(raw)).toThrowError(/语言前缀.*冲突/)
  })

  it('两个本地版本 prefix 重复抛中文错误', () => {
    const raw = baseConfig({
      versions: {
        items: [
          { label: 'v0.1', prefix: 'v0.1', dir: './ver-1' },
          { label: 'v0.2', prefix: 'v0.1', dir: './ver-2' },
        ],
      },
    })
    expect(() => normalizeUserConfig(raw)).toThrowError(/prefix.*重复/)
  })

  it('versions 正常解析：prefix + dir 收下、外链 href 收下且忽略 prefix', () => {
    const raw = baseConfig({
      versions: {
        items: [
          { label: 'v0.1', prefix: 'v0.1', dir: './ver-1' },
          { label: '官网', href: 'https://example.com/docs' },
        ],
      },
    })
    const versions = normalizeUserConfig(raw).versions
    expect(versions).toBeDefined()
    expect(versions!.items).toHaveLength(2)
    expect(versions!.items[0]).toMatchObject({ label: 'v0.1', prefix: 'v0.1', dir: './ver-1' })
    expect(versions!.items[1]).toMatchObject({ label: '官网', href: 'https://example.com/docs' })
    expect(versions!.items[1]!.prefix).toBeUndefined()
  })
})

describe('normalizeUserConfig 字段类型校验（轻量，透传字段）', () => {
  it('title 非字符串：抛带字段名 / 期望类型 / 收到类型的中文错误', () => {
    const raw = baseConfig({ title: 123 })
    expect(() => normalizeUserConfig(raw)).toThrowError(/配置字段类型错误/)
    expect(() => normalizeUserConfig(raw)).toThrowError(/字段 title 期望字符串（string），收到 number/)
  })

  it('siteUrl 非字符串（此前 .replace 零上下文崩溃）同样被前置拦截', () => {
    expect(() => normalizeUserConfig(baseConfig({ siteUrl: 456 }))).toThrowError(/字段 siteUrl 期望字符串/)
  })

  it('contentDir / outDir / lang / description / author 非字符串抛错', () => {
    expect(() => normalizeUserConfig(baseConfig({ contentDir: [] }))).toThrowError(/字段 contentDir 期望字符串/)
    expect(() => normalizeUserConfig(baseConfig({ outDir: true }))).toThrowError(/字段 outDir 期望字符串/)
    expect(() => normalizeUserConfig(baseConfig({ lang: 7 }))).toThrowError(/字段 lang 期望字符串/)
    expect(() => normalizeUserConfig(baseConfig({ description: {} }))).toThrowError(/字段 description 期望字符串/)
    expect(() => normalizeUserConfig(baseConfig({ author: [] }))).toThrowError(/字段 author 期望字符串/)
  })

  it('search 非布尔抛错（拦截字符串 truthy 静默反向生效）', () => {
    expect(() => normalizeUserConfig(baseConfig({ search: 'false' }))).toThrowError(/字段 search 期望布尔值（boolean），收到 string/)
    expect(() => normalizeUserConfig(baseConfig({ search: 0 }))).toThrowError(/字段 search 期望布尔值/)
  })

  it('nav 非数组 / footer 非字符串或对象 / llms 非布尔或对象抛错', () => {
    expect(() => normalizeUserConfig(baseConfig({ nav: {} }))).toThrowError(/字段 nav 期望数组/)
    expect(() => normalizeUserConfig(baseConfig({ footer: 42 }))).toThrowError(/字段 footer 期望字符串或对象/)
    expect(() => normalizeUserConfig(baseConfig({ llms: 'yes' }))).toThrowError(/字段 llms 期望布尔值或对象/)
  })

  it('多个字段同时写错：一条错误逐个列出', () => {
    const raw = baseConfig({ title: 123, search: 'off' })
    let message = ''
    try {
      normalizeUserConfig(raw)
    } catch (error) {
      message = error instanceof Error ? error.message : String(error)
    }
    expect(message).toContain('title')
    expect(message).toContain('search')
  })

  it('null 视为未配置不抛错；union 字段两种合法形态都放行', () => {
    expect(normalizeUserConfig(baseConfig({ title: null })).title).toBe('文档站')
    expect(normalizeUserConfig(baseConfig({ footer: '文本' })).footer).toBe('文本')
    expect(normalizeUserConfig(baseConfig({ footer: { text: 'T', links: [] } })).footer).toEqual({ text: 'T', links: [] })
    expect(normalizeUserConfig(baseConfig({ llms: false })).llms).toBe(false)
    expect(normalizeUserConfig(baseConfig({ llms: { title: 'T' } })).llms).toEqual({ title: 'T' })
  })

  it('文档化静默回退字段不受影响：logo 非字符串仍视为未配置', () => {
    expect(normalizeUserConfig(baseConfig({ logo: 42 })).logo).toBeUndefined()
  })
})

describe('函数引用保留（不做深拷贝抹函数）', () => {
  it('markdown.config 原函数引用保留（toBe 同一函数）', () => {
    const fn = (md: unknown): void => {
      void md
    }
    const config = normalizeUserConfig(baseConfig({ markdown: { config: fn, options: { html: false } } }))
    expect(config.markdown?.config).toBe(fn)
    expect(config.markdown?.options).toEqual({ html: false })
  })

  it('plugins 数组钩子函数引用逐个保留（toBe 同一函数）', () => {
    const transformHead = ((): string[] => []) as never
    const transformHtml = ((html: string): string => html) as never
    const buildEnd = ((): void => {}) as never
    const config = normalizeUserConfig(
      baseConfig({ plugins: [{ name: 'demo', transformHead, transformHtml, buildEnd }] }),
    )
    const plugin = config.plugins?.[0]
    expect(plugin?.name).toBe('demo')
    expect(plugin?.transformHead).toBe(transformHead)
    expect(plugin?.transformHtml).toBe(transformHtml)
    expect(plugin?.buildEnd).toBe(buildEnd)
  })
})

describe('normalizeHeadTags 白名单清洗', () => {
  it('base 标签被拒绝（改变全页相对 URL 解析），meta/link/style/script 允许', () => {
    const tags = normalizeHeadTags([
      ['base', { href: 'https://evil.example.com/' }],
      ['meta', { name: 'x', content: 'y' }],
      ['link', { rel: 'stylesheet', href: '/a.css' }],
      ['style', {}, 'body{}'],
      ['script', { src: '/a.js' }],
    ])
    expect(tags).toHaveLength(4)
    expect(tags?.some((tag) => tag[0] === 'base')).toBe(false)
    expect(tags?.map((tag) => tag[0])).toEqual(['meta', 'link', 'style', 'script'])
  })

  it('非法属性名与非法标签名被逐项清洗', () => {
    const tags = normalizeHeadTags([
      ['meta', { 'onclick=alert(1)': 'x', 'data-ok': 'keep', valid_name: 'keep2' }],
      ['not-a-tag<>'],
    ])
    expect(tags).toHaveLength(1)
    const attrs = tags![0]![1]!
    expect(attrs['onclick=alert(1)']).toBeUndefined()
    expect(attrs['data-ok']).toBe('keep')
    expect(attrs.valid_name).toBe('keep2')
  })
})

describe('spacing 与 CSS 长度校验', () => {
  it('isValidCssLength 白名单：数字+单位收、注入载体拒', () => {
    expect(isValidCssLength('24px')).toBe(true)
    expect(isValidCssLength('1.5rem')).toBe(true)
    expect(isValidCssLength('5%')).toBe(true)
    expect(isValidCssLength('0')).toBe(false)
    expect(isValidCssLength('var(--x)')).toBe(false)
    expect(isValidCssLength('url(a.png);')).toBe(false)
    expect(isValidCssLength(24)).toBe(false)
  })

  it('normalizeSpacing 非法值忽略并告警，白名单外未知键告警忽略', () => {
    const warnings: string[] = []
    const originalWarn = console.warn
    console.warn = (message: unknown): void => {
      warnings.push(String(message))
    }
    try {
      const spacing = normalizeSpacing(
        { pageMargin: '24px', maxWidth: 'bad;;value', unknownKey: '9px' },
        true,
      )
      expect(spacing).toEqual({ pageMargin: '24px' })
      expect(warnings.some((line) => line.includes('maxWidth'))).toBe(true)
      expect(warnings.some((line) => line.includes('unknownKey'))).toBe(true)
    } finally {
      console.warn = originalWarn
    }
  })
})

describe('blog 配置归一', () => {
  it('blog 缺省为 undefined（功能关闭，posts/ 目录按普通页面路由）', () => {
    expect(normalizeUserConfig(baseConfig()).blog).toBeUndefined()
  })

  it('blog: {} 补全默认值（dir=posts / postsPerPage=10 / rss=true / rssLimit=20）', () => {
    expect(normalizeUserConfig(baseConfig({ blog: {} })).blog).toEqual({
      dir: 'posts',
      postsPerPage: 10,
      rss: true,
      rssLimit: 20,
    })
  })

  it('blog 显式配置逐项收下（含 rss:false 关 feed）', () => {
    const config = normalizeUserConfig(
      baseConfig({ blog: { dir: 'notes', postsPerPage: 5, rss: false, rssLimit: 50 } }),
    )
    expect(config.blog).toEqual({ dir: 'notes', postsPerPage: 5, rss: false, rssLimit: 50 })
  })

  it('部分字段提供时未提供字段补默认值', () => {
    expect(normalizeUserConfig(baseConfig({ blog: { postsPerPage: 3 } })).blog).toEqual({
      dir: 'posts',
      postsPerPage: 3,
      rss: true,
      rssLimit: 20,
    })
  })

  it('blog 非对象抛错（报错含字段路径 blog）', () => {
    expect(() => normalizeUserConfig(baseConfig({ blog: 'yes' }))).toThrow(/blog/)
  })

  it('dir 非字符串 / 空白串抛错（四要素含字段路径 blog.dir）', () => {
    expect(() => normalizeUserConfig(baseConfig({ blog: { dir: 123 } }))).toThrow(/blog\.dir/)
    expect(() => normalizeUserConfig(baseConfig({ blog: { dir: '   ' } }))).toThrow(/blog\.dir/)
  })

  it('dir 前后空白归一去除', () => {
    expect(normalizeUserConfig(baseConfig({ blog: { dir: '  notes  ' } })).blog?.dir).toBe('notes')
  })

  it.each([
    ['字符串', 'x'],
    ['0', 0],
    ['负数', -1],
    ['小数', 2.5],
    ['NaN', NaN],
  ])('postsPerPage 收到 %s 抛错（四要素含字段路径）', (_label, bad) => {
    expect(() => normalizeUserConfig(baseConfig({ blog: { postsPerPage: bad } }))).toThrow(
      /blog\.postsPerPage/,
    )
    expect(() => normalizeUserConfig(baseConfig({ blog: { rssLimit: bad } }))).toThrow(/blog\.rssLimit/)
  })

  it('rss 非布尔抛错', () => {
    expect(() => normalizeUserConfig(baseConfig({ blog: { rss: 'yes' } }))).toThrow(/blog\.rss/)
  })
})