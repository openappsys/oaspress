/**
 * 多版本核心与插件钩子执行器单测：路径归属判定（前缀相似陷阱）、版本链接前缀、
 * 当前版本标签解析链、版本切换三级回退、钩子严格串行 / HTML 变更 / 错误包装。
 */

import { describe, expect, it } from 'vitest'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import {
  isInsideDir,
  filterMainContentFiles,
  findMainVersionRouteConflicts,
  versionInnerLink,
  resolveCurrentVersionLabel,
  computeVersionSwitchLinks,
} from '../../packages/oaspress/src/versions.js'
import { runTransformHeadHooks, runTransformHtmlHooks, runBuildEndHooks } from '../../packages/oaspress/src/plugins.js'
import { normalizeUserConfig } from '../../packages/oaspress/src/config.js'
import type { DocsConfig, DocsPlugin, DocsPluginContext } from '../../packages/oaspress/src/types.js'

/** 合法最小站点配置。 */
function makeConfig(extra: Record<string, unknown> = {}): DocsConfig {
  return normalizeUserConfig({
    sidebar: [{ text: '指南', items: [{ text: '介绍', link: '/' }] }],
    ...extra,
  })
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/* ── versions.ts：路径归属与过滤 ─────────────────────────────── */

describe('isInsideDir', () => {
  it('子文件在内（true）、目录本身与外部文件不在（false）', () => {
    const site = path.join(tmpdir(), 'oaspress-isinside-site')
    const ver = path.join(site, 'ver')
    expect(isInsideDir(path.join(ver, 'a.md'), ver)).toBe(true)
    expect(isInsideDir(path.join(ver, 'sub', 'a.md'), ver)).toBe(true)
    expect(isInsideDir(ver, ver)).toBe(false)
    expect(isInsideDir(path.join(site, 'a.md'), ver)).toBe(false)
    expect(isInsideDir(path.join(tmpdir(), 'oaspress-isinside-other', 'ver', 'a.md'), ver)).toBe(false)
  })

  it('前缀相似陷阱：兄弟目录 ver 与 ver2 中 ver2 内文件不误判为 ver 子树', () => {
    const base = path.join(tmpdir(), 'oaspress-isinside-similar', 'a')
    const ver = path.join(base, 'ver')
    expect(isInsideDir(path.join(base, 'ver2', 'b.md'), ver)).toBe(false)
    expect(isInsideDir(path.join(ver, 'b.md'), ver)).toBe(true)
    expect(isInsideDir(path.join(base, 'ver-x', 'c.md'), ver)).toBe(false)
  })

  it('filterMainContentFiles：临时目录下剔除版本目录子树、保留主内容', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'oaspress-versions-'))
    try {
      const verDir = path.join(root, 'ver-1')
      mkdirSync(path.join(verDir, 'guide'), { recursive: true })
      mkdirSync(path.join(root, 'guide'), { recursive: true })
      const inVersion = path.join(verDir, 'guide', 'old.md')
      const mainFile = path.join(root, 'guide', 'new.md')
      const siblingSimilar = path.join(root, 'ver-1-similar', 'x.md')
      mkdirSync(path.dirname(siblingSimilar), { recursive: true })
      writeFileSync(inVersion, 'old')
      writeFileSync(mainFile, 'new')
      writeFileSync(siblingSimilar, 'x')
      const config = makeConfig({
        versions: { items: [{ label: 'v0.1', prefix: 'v0-1', dir: './ver-1' }] },
      })
      const filtered = filterMainContentFiles([inVersion, mainFile, siblingSimilar], config, root)
      expect(filtered).toEqual([mainFile, siblingSimilar])
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})

describe('versionInnerLink', () => {
  it('外链 http(s) / 协议相对 / mailto / tel / 锚点原样返回', () => {
    expect(versionInnerLink('v0-1', 'https://example.com/x')).toBe('https://example.com/x')
    expect(versionInnerLink('v0-1', 'http://example.com')).toBe('http://example.com')
    expect(versionInnerLink('v0-1', '//cdn.example.com/a.js')).toBe('//cdn.example.com/a.js')
    expect(versionInnerLink('v0-1', 'mailto:a@b.c')).toBe('mailto:a@b.c')
    expect(versionInnerLink('v0-1', 'tel:+86100')).toBe('tel:+86100')
    expect(versionInnerLink('v0-1', '#section')).toBe('#section')
  })

  it('站内链接套前缀：/ → /{prefix}；相对路径补 /；已带前缀不重复加', () => {
    expect(versionInnerLink('v0-1', '/')).toBe('/v0-1')
    expect(versionInnerLink('v0-1', '/guide/a')).toBe('/v0-1/guide/a')
    expect(versionInnerLink('v0-1', 'guide/a')).toBe('/v0-1/guide/a')
    expect(versionInnerLink('v0-1', '/v0-1')).toBe('/v0-1')
    expect(versionInnerLink('v0-1', '/v0-1/guide/a')).toBe('/v0-1/guide/a')
    // 前缀相似段不误判：/v0-12 不是 /v0-1 的已带前缀形态
    expect(versionInnerLink('v0-1', '/v0-12/guide')).toBe('/v0-1/v0-12/guide')
  })
})

describe('resolveCurrentVersionLabel 优先级链', () => {
  it('versions.currentLabel 优先于 config.version', () => {
    const config = makeConfig({
      version: { text: 'v2.0' },
      versions: { items: [{ label: 'v0.1', prefix: 'v0-1', dir: './ver' }], currentLabel: '当前版' },
    })
    expect(resolveCurrentVersionLabel(config)).toBe('当前版')
  })

  it('无 currentLabel 时回退 config.version 的 text（字符串或对象形态）', () => {
    expect(resolveCurrentVersionLabel(makeConfig({ version: 'v2.0' }))).toBe('v2.0')
    expect(resolveCurrentVersionLabel(makeConfig({ version: { text: 'v2.0' } }))).toBe('v2.0')
  })

  it('全部缺省回退 latest；空串 currentLabel 跳过下一级', () => {
    expect(resolveCurrentVersionLabel(makeConfig())).toBe('latest')
    const config = makeConfig({
      version: { text: 'v2.0' },
      versions: { items: [{ label: 'v0.1', prefix: 'v0-1', dir: './ver' }], currentLabel: '' },
    })
    expect(resolveCurrentVersionLabel(config)).toBe('v2.0')
  })
})

describe('computeVersionSwitchLinks 回退链', () => {
  /** 构造带一个本地版本的配置。 */
  function versionedConfig(): DocsConfig {
    return makeConfig({
      locales: { root: { label: '中文' }, en: { label: 'English' } },
      versions: { items: [{ label: 'v0.1', prefix: 'v0-1', dir: './ver' }] },
    })
  }

  it('同语言对应页存在时直接命中（en 版本页 → /en/v0-1/guide）', () => {
    const routes = new Set(['/guide', '/en/guide', '/v0-1/guide', '/en/v0-1/guide', '/v0-1', '/en'])
    const entries = computeVersionSwitchLinks(versionedConfig(), '/en/guide', routes)
    expect(entries[0]).toEqual({ label: 'latest', value: '/en/guide' })
    expect(entries[1]).toEqual({ label: 'v0.1', value: '/en/v0-1/guide' })
    expect(entries.every((entry) => routes.has(entry.value) || /^https?:/.test(entry.value))).toBe(true)
  })

  it('对应页不存在回退同语言版本首页；再不存在回退 root 版本首页', () => {
    const routes = new Set(['/guide', '/v0-1/guide', '/v0-1', '/en'])
    const entries = computeVersionSwitchLinks(versionedConfig(), '/en/guide', routes)
    // /en/v0-1/guide 不存在 → /en/v0-1 也不存在 → root 版本首页 /v0-1
    expect(entries[1]!.value).toBe('/v0-1')
    expect(routes.has(entries[1]!.value)).toBe(true)
  })

  it('当前路由已在版本空间时：剥离版本前缀得核心路由，版本项勾选目标正确', () => {
    const routes = new Set(['/guide', '/v0-1/guide', '/v0-1'])
    const entries = computeVersionSwitchLinks(versionedConfig(), '/v0-1/guide', routes)
    // 当前主版本项：/guide 存在 → value /guide
    expect(entries[0]!.value).toBe('/guide')
    expect(entries[1]!.value).toBe('/v0-1/guide')
  })

  it('外链版本项 value = item.href；全部输出落在给定路由集合或外链内', () => {
    const config = makeConfig({
      versions: {
        items: [
          { label: 'v0.1', prefix: 'v0-1', dir: './ver' },
          { label: '官网文档', href: 'https://docs.example.com' },
        ],
      },
    })
    const routes = new Set(['/guide', '/v0-1', '/v0-1/guide'])
    const entries = computeVersionSwitchLinks(config, '/guide', routes)
    expect(entries[2]).toEqual({ label: '官网文档', value: 'https://docs.example.com' })
    for (const entry of entries) {
      expect(routes.has(entry.value) || /^https?:/.test(entry.value)).toBe(true)
    }
  })
})

/* ── versions.ts：回退链真实性与主内容路由冲突检测 ─────────────── */

describe('computeVersionSwitchLinks 末级回退校验路由存在（零死链）', () => {
  it('本地版本无 root 首页：回退到该版本真实存在的第一个路由（不生成死链 /v-noidx）', () => {
    const config = makeConfig({
      versions: { items: [{ label: 'v-noidx', prefix: 'v-noidx', dir: './ver' }] },
    })
    // 该版本只有 /v-noidx/guide/a，没有 root 首页 /v-noidx
    const routes = new Set(['/guide', '/v-noidx/guide/a'])
    const entries = computeVersionSwitchLinks(config, '/', routes)
    const vEntry = entries.find((entry) => entry.label === 'v-noidx')
    expect(vEntry?.value).toBe('/v-noidx/guide/a')
    expect(routes.has(vEntry!.value)).toBe(true)
  })

  it('主版本第④级回退只按路径首段判定版本归属：中段含版本名的主页面不被误判为版本页', () => {
    const config = makeConfig({
      versions: { items: [{ label: 'v1', prefix: 'v1', dir: './v1-docs' }] },
    })
    // 无 / 与首页（①②③均 miss）；主版本页字典序排在版本路由之后且中段含 v1，首段是 z-guide
    const routes = new Set(['/z-guide/v1/migration', '/v1/guide', '/v1'])
    const entries = computeVersionSwitchLinks(config, '/z-guide/other', routes)
    expect(entries[0]!.value).toBe('/z-guide/v1/migration')
    expect(routes.has(entries[0]!.value)).toBe(true)
  })

  it('en 本地版本只有 en 对应页：root 与 en 视角都回退到真实路由（绝不含不存在的 /v-en）', () => {
    const config = makeConfig({
      locales: { root: { label: '中文' }, en: { label: 'English' } },
      versions: { items: [{ label: 'v-en', prefix: 'v-en', dir: './ver' }] },
    })
    const routes = new Set(['/guide/x', '/en/guide/x', '/en/v-en/guide/a'])
    // en 视角：①/en/v-en/guide/x ②/en/v-en ③/v-en 都不存在 → ④ 真实路由
    const enEntries = computeVersionSwitchLinks(config, '/en/guide/x', routes)
    expect(enEntries.find((entry) => entry.label === 'v-en')?.value).toBe('/en/v-en/guide/a')
    // root 视角：①/v-en/guide/x ②/v-en ③/v-en 都不存在 → ④ 真实路由（root 语言优先无则取语言版）
    const rootEntries = computeVersionSwitchLinks(config, '/guide/x', routes)
    expect(rootEntries.find((entry) => entry.label === 'v-en')?.value).toBe('/en/v-en/guide/a')
    for (const entry of [...enEntries, ...rootEntries]) {
      expect(/^https?:/.test(entry.value) || routes.has(entry.value)).toBe(true)
    }
  })

  it('空版本目录（allRoutes 无任何该版本路由）：跳过该项不生成菜单项（无死链）', () => {
    const config = makeConfig({
      versions: { items: [{ label: 'v-empty', prefix: 'v-empty', dir: './ver' }] },
    })
    const routes = new Set(['/guide'])
    const entries = computeVersionSwitchLinks(config, '/guide', routes)
    expect(entries.some((entry) => entry.label === 'v-empty')).toBe(false)
    for (const entry of entries) {
      expect(routes.has(entry.value)).toBe(true)
    }
  })

  it('通用不变量：混合外链/多本地版本场景下所有站内 value 都真实存在于 allRoutes', () => {
    const config = makeConfig({
      locales: { root: { label: '中文' }, en: { label: 'English' } },
      versions: {
        items: [
          { label: '官网文档', href: 'https://docs.example.com' },
          { label: 'v0.1', prefix: 'v0-1', dir: './a' },
          { label: 'v0.2', prefix: 'v0-2', dir: './b' },
          { label: 'v-en', prefix: 'v-en', dir: './c' },
        ],
      },
    })
    const routes = new Set([
      '/',
      '/guide/x',
      '/en/guide/x',
      '/v0-1',
      '/v0-1/guide/start',
      '/en/v0-2/guide/start',
      '/en/v-en/guide/a',
    ])
    for (const current of ['/', '/guide/x', '/en/guide/x', '/v0-1/guide/start', '/en/v-en/guide/a']) {
      const entries = computeVersionSwitchLinks(config, current, routes)
      for (const entry of entries) {
        const ok = entry.value.startsWith('/') ? routes.has(entry.value) : /^https?:/.test(entry.value)
        expect(ok).toBe(true)
      }
    }
  })
})

describe('findMainVersionRouteConflicts', () => {
  it('root 主内容顶层段与本地版本 prefix 同名 → 报冲突（v1/intro.md 与 v1.md 都算）', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'oaspress-conflict-'))
    try {
      mkdirSync(path.join(root, 'v1'), { recursive: true })
      writeFileSync(path.join(root, 'v1', 'intro.md'), 'x', 'utf8')
      writeFileSync(path.join(root, 'v1.md'), 'x', 'utf8')
      const config = makeConfig({
        versions: { items: [{ label: 'v1.0-old', prefix: 'v1', dir: './ver' }] },
      })
      // /v1/intro 与 /v1（v1.md）首段都是 v1，同样冲突
      expect(findMainVersionRouteConflicts([path.join(root, 'v1', 'intro.md'), path.join(root, 'v1.md')], root, config)).toEqual(['v1'])
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('语言目录下的首段同名同样冲突（en/v1/guide.md 的 v1）', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'oaspress-conflict-en-'))
    try {
      const config = makeConfig({
        locales: { root: { label: '中文' }, en: { label: 'English' } },
        versions: { items: [{ label: 'v1.0-old', prefix: 'v1', dir: './ver' }] },
      })
      expect(findMainVersionRouteConflicts([path.join(root, 'en', 'v1', 'guide.md')], root, config)).toEqual(['v1'])
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('无关顶层段不冲突（v1-docs 前缀相似不误报；无 versions 配置返回空）', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'oaspress-conflict-none-'))
    try {
      const config = makeConfig({
        versions: { items: [{ label: 'v1.0-old', prefix: 'v1', dir: './ver' }] },
      })
      // /v1-docs 首段是 v1-docs，与 prefix v1 不相等 → 不冲突
      expect(findMainVersionRouteConflicts([path.join(root, 'v1-docs', 'intro.md')], root, config)).toEqual([])
      // 未配置 versions：直接空数组
      expect(findMainVersionRouteConflicts([path.join(root, 'v1', 'intro.md')], root, makeConfig())).toEqual([])
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})

/* ── plugins.ts：钩子执行器 ──────────────────────────────────── */

/** 插件执行上下文（单测里只关心串行与参数传递，ctx 内容不参与断言）。 */
const ctx: DocsPluginContext = { config: makeConfig(), configDir: '.', route: '/demo' }
const buildEndCtx = { config: makeConfig(), configDir: '.', outDir: 'dist', pageCount: 1, routes: ['/demo'] }

describe('runTransformHtmlHooks 串行与非字符串返回', () => {
  it('两个不同 sleep 时长的 async 插件严格串行（第一个完成前第二个不开始）', async () => {
    const trace: string[] = []
    const plugins: DocsPlugin[] = [
      {
        name: 'slow-first',
        transformHtml: async (html: string) => {
          trace.push('start1')
          await sleep(40)
          trace.push('end1')
          return `${html}<!--p1-->`
        },
      },
      {
        name: 'fast-second',
        transformHtml: async (html: string) => {
          trace.push('start2')
          await sleep(1)
          trace.push('end2')
          return `${html}<!--p2-->`
        },
      },
    ]
    const result = await runTransformHtmlHooks('<body/>', plugins, ctx)
    expect(trace).toEqual(['start1', 'end1', 'start2', 'end2'])
    expect(result).toBe('<body/><!--p1--><!--p2-->')
  })

  it('返回 undefined / null / 非字符串视为不变更，HTML 原样保留', async () => {
    const plugins: DocsPlugin[] = [
      { name: 'noop', transformHtml: async () => undefined },
      { name: 'null-ret', transformHtml: async () => null },
      { name: 'num-ret', transformHtml: async () => 42 as unknown as string },
      { name: 'valid', transformHtml: () => 'replaced' },
    ]
    const result = await runTransformHtmlHooks('<original/>', plugins, ctx)
    expect(result).toBe('replaced')
    const onlyInvalid: DocsPlugin[] = [{ name: 'x', transformHtml: () => 1 as unknown as string }]
    expect(await runTransformHtmlHooks('<keep/>', onlyInvalid, ctx)).toBe('<keep/>')
  })
})

describe('runTransformHeadHooks', () => {
  it('收集全部插件返回的标签并经白名单清洗（非法 base 标签被剔除）', async () => {
    const plugins: DocsPlugin[] = [
      { name: 'a', transformHead: () => [['meta', { name: 'a', content: '1' }], ['base', { href: 'x' }]] },
      { name: 'b', transformHead: () => [['script', { src: 'b.js' }]] },
    ]
    const tags = await runTransformHeadHooks(plugins, ctx)
    expect(tags).toEqual([
      ['meta', { name: 'a', content: '1' }],
      ['script', { src: 'b.js' }],
    ])
  })

  it('无插件快路径返回空数组；返回非数组的插件视为未提供', async () => {
    expect(await runTransformHeadHooks(undefined, ctx)).toEqual([])
    expect(await runTransformHeadHooks([], ctx)).toEqual([])
    const plugins: DocsPlugin[] = [{ name: 'bad', transformHead: () => 'not-array' as unknown as string[] }]
    expect(await runTransformHeadHooks(plugins, ctx)).toEqual([])
  })
})

describe('runBuildEndHooks 与错误包装', () => {
  it('buildEnd 按序执行全部钩子；无插件快路径直接返回', async () => {
    const calls: string[] = []
    const plugins: DocsPlugin[] = [{ name: 'a', buildEnd: () => void calls.push('a') }, { name: 'b', buildEnd: () => void calls.push('b') }]
    await runBuildEndHooks(plugins, buildEndCtx)
    expect(calls).toEqual(['a', 'b'])
    await expect(runBuildEndHooks(undefined, buildEndCtx)).resolves.toBeUndefined()
  })

  it('钩子抛错包装为中文错误：含插件 name、cause 等于原错误对象', async () => {
    const original = new Error('boom')
    const plugins: DocsPlugin[] = [{ name: 'my-plugin', buildEnd: () => Promise.reject(original) }]
    const error = await runBuildEndHooks(plugins, buildEndCtx).then(
      () => null,
      (err: unknown) => err,
    )
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toContain('my-plugin')
    expect((error as Error).message).toContain('buildEnd')
    expect((error as Error).message).toContain('boom')
    expect((error as Error).cause).toBe(original)
  })

  it('插件缺 name 时错误信息用 plugin-<idx> 占位（非字符串错误同样包装）', async () => {
    const plugins: DocsPlugin[] = [{ transformHtml: () => Promise.reject('plain string failure') }]
    const error = await runTransformHtmlHooks('<a/>', plugins, ctx).then(
      () => null,
      (err: unknown) => err,
    )
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toContain('plugin-0')
    expect((error as Error).message).toContain('transformHtml')
    expect((error as Error).message).toContain('plain string failure')
  })
})
