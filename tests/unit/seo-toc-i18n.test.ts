/**
 * SEO 产出、标题锚点与多语言词表单测：XML/JSON-LD 转义、sitemap/robots 生成、
 * slug 分配唯一性、17 语种键集一致性与回退链、locale.ui 覆写优先级。
 */

import { describe, expect, it } from 'vitest'
import { escapeXml, toJsonLdText, buildSitemapXml, buildRobotsTxt } from '../../packages/oaspress/src/seo.js'
import { slugify, SlugAllocator } from '../../packages/oaspress/src/toc.js'
import { uiStrings, effectiveUiStrings, resolveLocales, type ResolvedLocale, type UiStrings } from '../../packages/oaspress/src/i18n.js'

/* ── seo.ts：转义与产出生成 ──────────────────────────────────── */

describe('escapeXml / toJsonLdText', () => {
  it('escapeXml 把 & < > " \' 全部转义为 XML 实体', () => {
    expect(escapeXml(`a & b < c > d " e ' f`)).toBe('a &amp; b &lt; c &gt; d &quot; e &apos; f')
  })

  it('toJsonLdText 把 < 转成 \\u003c，</script> 无法闭合脚本标签', () => {
    const text = toJsonLdText({ name: '</script><b>注入</b>' })
    expect(text).not.toContain('</script>')
    expect(text).toContain('\\u003c/script\\u003e')
  })

  it('toJsonLdText 转义 > & 与 U+2028/U+2029 行分隔符', () => {
    const text = toJsonLdText({ a: 'x>y&z\u2028\u2029' })
    expect(text).toContain('\\u003e')
    expect(text).toContain('\\u0026')
    expect(text).toContain('\\u2028')
    expect(text).toContain('\\u2029')
  })
})

describe('buildSitemapXml / buildRobotsTxt', () => {
  it('路由去重排序、<loc> 拼接 siteUrl、特殊字符转义', () => {
    const xml = buildSitemapXml(['/b', '/a', '/b', '/x?y=1&z=2', '/tags/发布'], 'https://docs.example.com')
    const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1])
    expect(locs).toEqual([
      'https://docs.example.com/a',
      'https://docs.example.com/b',
      'https://docs.example.com/tags/%E5%8F%91%E5%B8%83',
      // 路由段百分号编码（绝对 URL 出口合 RFC 3986；含 ? & 的段同样编码，route 键本就不带查询串）
      'https://docs.example.com/x%3Fy%3D1%26z%3D2',
    ])
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true)
    expect(xml.trimEnd().endsWith('</urlset>')).toBe(true)
  })

  it('根路径 / 规范化为带尾斜杠的站点根 URL', () => {
    const xml = buildSitemapXml(['/', '/guide'], 'https://docs.example.com')
    expect(xml).toContain('<loc>https://docs.example.com/</loc>')
    expect(xml).toContain('<loc>https://docs.example.com/guide</loc>')
  })

  it('siteUrl 带尾斜杠时归一化去尾斜杠再拼接', () => {
    const xml = buildSitemapXml(['/guide'], 'https://docs.example.com/')
    expect(xml).toContain('<loc>https://docs.example.com/guide</loc>')
  })

  it('buildRobotsTxt 有 siteUrl 时含 Sitemap 行（尾斜杠归一）', () => {
    const txt = buildRobotsTxt('https://docs.example.com/')
    expect(txt).toContain('User-agent: *')
    expect(txt).toContain('Allow: /')
    expect(txt).toContain('Sitemap: https://docs.example.com/sitemap.xml')
  })

  it('buildRobotsTxt 无 siteUrl 时只有放行规则、无 Sitemap 行', () => {
    const txt = buildRobotsTxt()
    expect(txt).toBe('User-agent: *\nAllow: /\n')
    expect(txt).not.toContain('Sitemap')
  })
})

/* ── toc.ts：slug 与分配器 ───────────────────────────────────── */

describe('slugify / SlugAllocator', () => {
  it('slugify：小写化、空白折叠连字符、去非法字符、连续连字符折叠、中文保留', () => {
    expect(slugify('  Hello   World  ')).toBe('hello-world')
    // & 去除后两侧连字符折叠为一个
    expect(slugify('安装 & 使用!')).toBe('安装-使用')
    expect(slugify('API（v2）reference')).toBe('apiv2reference')
    expect(slugify('a--b')).toBe('a-b')
  })

  it('SlugAllocator：重名标题分配 x、x-1、x-2 互不重复', () => {
    const allocator = new SlugAllocator()
    const slugs = [allocator.allocate('指南'), allocator.allocate('指南'), allocator.allocate('指南')]
    expect(slugs).toEqual(['指南', '指南-1', '指南-2'])
    expect(new Set(slugs).size).toBe(3)
  })

  it('SlugAllocator：slugify 后为空的标题回退 section 且同样去重', () => {
    const allocator = new SlugAllocator()
    expect(allocator.allocate('!!!')).toBe('section')
    expect(allocator.allocate('???')).toBe('section-1')
  })
})

/* ── i18n.ts：词表与回退链 ───────────────────────────────────── */

/** 全部语种键清单：17 语种基础 + zh-CN / zh-TW / zh-HK 别名。 */
const ALL_LANG_KEYS = [
  'zh',
  'zh-CN',
  'zh-Hant',
  'zh-TW',
  'zh-HK',
  'en',
  'ja',
  'ko',
  'de',
  'fr',
  'es',
  'pt',
  'pt-BR',
  'ru',
  'ar',
  'hi',
  'th',
  'uk',
  'he',
  'fa',
] as const

/** 内置键集（zh 基准）。 */
const BASE_KEYS = Object.keys(uiStrings('zh')).sort()

describe('uiStrings 词表', () => {
  it('全部语种词表键集与 zh 基准一致且每个键值非空字符串', () => {
    expect(ALL_LANG_KEYS.length).toBe(20)
    for (const lang of ALL_LANG_KEYS) {
      const set = uiStrings(lang)
      expect(Object.keys(set).sort(), `${lang} 键集不一致`).toEqual(BASE_KEYS)
      for (const key of BASE_KEYS) {
        expect(typeof set[key as keyof UiStrings], `${lang}.${key} 类型`).toBe('string')
        expect((set[key as keyof UiStrings] as string).length, `${lang}.${key} 为空`).toBeGreaterThan(0)
      }
    }
  })

  it('17 语种唯一词表抽验：zh / en / ja / ko / de / fr / es / pt / ru / ar / hi / th / uk / he / fa / zh-Hant / pt-BR 全部非英文且回退正确', () => {
    const uniqueLangs = ['zh', 'zh-Hant', 'en', 'ja', 'ko', 'de', 'fr', 'es', 'pt', 'pt-BR', 'ru', 'ar', 'hi', 'th', 'uk', 'he', 'fa']
    const seen = new Set<string>()
    for (const lang of uniqueLangs) {
      const set = uiStrings(lang)
      seen.add(set.tocHeading)
      expect(set.tocHeading.length).toBeGreaterThan(0)
    }
    // 17 语种文案互不雷同：点验关键键（copy）的代表性差异（简繁不同、亚欧文字不同）
    expect(uiStrings('zh').copy).toBe('复制')
    expect(uiStrings('zh-Hant').copy).not.toBe(uiStrings('zh').copy)
    expect(uiStrings('ja').copy).not.toBe(uiStrings('en').copy)
    expect(uiStrings('ko').copy).not.toBe(uiStrings('en').copy)
    expect(uiStrings('ar').copy).not.toBe(uiStrings('en').copy)
    expect(uiStrings('ru').copy).not.toBe(uiStrings('en').copy)
    // pt-BR 与 pt 同文种，允许同串；其余语种与英文 copy 均应不同
    for (const lang of ['de', 'fr', 'es', 'hi', 'th', 'uk', 'he', 'fa']) {
      expect(uiStrings(lang).copy, `${lang}.copy 与英文同串`).not.toBe(uiStrings('en').copy)
    }
  })

  it('fr-CA 逐段截断回退命中 fr 词表', () => {
    expect(uiStrings('fr-CA')).toBe(uiStrings('fr'))
  })

  it('大小写写法不敏感（JA / PT-BR 均命中）', () => {
    expect(uiStrings('JA')).toBe(uiStrings('ja'))
    expect(uiStrings('pt-br')).toBe(uiStrings('pt-BR'))
  })

  it('未知语言回落英文词表', () => {
    expect(uiStrings('xx-YY')).toBe(uiStrings('en'))
    expect(uiStrings('')).toBe(uiStrings('en'))
  })

  it('zh-TW / zh-HK 别名命中繁体中文词表', () => {
    expect(uiStrings('zh-TW')).toBe(uiStrings('zh-Hant'))
    expect(uiStrings('zh-HK')).toBe(uiStrings('zh-Hant'))
  })
})

describe('effectiveUiStrings 覆写', () => {
  /** 构造最小 locale。 */
  function makeLocale(ui?: Partial<UiStrings>, lang = 'zh-CN'): ResolvedLocale {
    return { key: 'root', prefix: '', label: '中文', lang, dir: 'ltr', ui }
  }

  it('locale.ui 覆写优先于内置词表，未覆写键回退内置值', () => {
    const strings = effectiveUiStrings(makeLocale({ tocHeading: '页面目录' }))
    expect(strings.tocHeading).toBe('页面目录')
    expect(strings.pagerPrev).toBe('上一页')
  })

  it('locale.ui 为 undefined 时返回内置词表（同一引用不克隆）', () => {
    const locale = makeLocale()
    expect(effectiveUiStrings(locale)).toBe(uiStrings('zh-CN'))
  })

  it('多语言 resolveLocales：root 排最前、localeDirKeys 只含非 root key', () => {
    const info = resolveLocales({
      sidebar: [],
      locales: {
        en: { label: 'English' },
        root: { label: '中文' },
      },
    })
    expect(info.locales[0]!.key).toBe('root')
    expect(info.localeDirKeys).toEqual(['en'])
    expect(info.multiLocale).toBe(true)
  })
})
