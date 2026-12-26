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
    expect(isInsideDir('C:\\site\\ver\\a.md', 'C:\\site\\ver')).toBe(true)
    expect(isInsideDir('C:\\site\\ver\\sub\\a.md', 'C:\\site\\ver')).toBe(true)
    expect(isInsideDir('C:\\site\\ver', 'C:\\site\\ver')).toBe(false)
    expect(isInsideDir('C:\\site\\a.md', 'C:\\site\\ver')).toBe(false)
    expect(isInsideDir('C:\\other\\ver\\a.md', 'C:\\site\\ver')).toBe(false)
  })

  it('前缀相似陷阱：/a/ver 与 /a/ver2 是兄弟目录，ver2 内文件不误判为 ver 子树', () => {
    expect(isInsideDir('/a/ver2/b.md', '/a/ver')).toBe(false)
    expect(isInsideDir('/a/ver/b.md', '/a/ver')).toBe(true)
    expect(isInsideDir('/a/ver-x/c.md', '/a/ver')).toBe(false)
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

describe('computeVersionSwitchLinks 三级回退链', () => {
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
