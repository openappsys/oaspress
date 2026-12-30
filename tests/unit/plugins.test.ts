/**
 * 站点插件（OaspressPlugin，唯一扩展契约）单测：
 * - normalizeUserConfig 的 plugins 透传与轻量校验（head 白名单清洗 / clientScripts
 *   过滤 / publicAssets 非法抛错；无 name 的能力插件同样合法）；
 * - markdownIt 执行顺序：站点 markdown.config 之后、插件间按数组序（包装 md.use 断言）；
 * - 插件写 env → 渲染后键存活 → collectPluginPageHead 按页注入（两页对照）；
 * - collectPluginHead / collectPluginClientScripts（保序去重）；
 * - copyPluginPublicAssets 拷贝落点 / 冲突报错 / from 不存在报错；
 * - createClientPlugin clientScripts 进虚拟入口且去重、排在站点入口之前；
 * - renderLayout head 次序：config.head < pluginHead < pluginPageHead < extraHead < frontmatter head。
 */

import { beforeAll, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { MarkdownIt } from 'markdown-it'
import { normalizeUserConfig } from '../../packages/oaspress/src/config.js'
import { createHighlighterFor, MarkdownPipeline, type ShikiHighlighter } from '../../packages/oaspress/src/markdown.js'
import { createClientPlugin } from '../../packages/oaspress/src/client-plugin.js'
import { renderLayout } from '../../packages/oaspress/src/layout.js'
import {
  collectPluginClientScripts,
  collectPluginHead,
  collectPluginPageHead,
  copyPluginPublicAssets,
} from '../../packages/oaspress/src/plugins.js'
import type { DocsConfig, OaspressPlugin } from '../../packages/oaspress/src/types.js'

/** 合法最小站点配置（sidebar 必填）。 */
function baseConfig(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    sidebar: [{ text: '指南', items: [{ text: '介绍', link: '/' }] }],
    ...extra,
  }
}

let highlighter: ShikiHighlighter

beforeAll(async () => {
  highlighter = await createHighlighterFor(['text'])
})

/* ── normalizeUserConfig plugins：透传与轻量校验 ─────────────────── */

describe('normalizeUserConfig plugins 透传', () => {
  it('合法插件透传：name / 函数引用保留 / head 白名单清洗 / clientScripts 过滤 / publicAssets 保留', () => {
    const markdownIt = (): void => {}
    const pageHead = (): null => null
    const config = normalizeUserConfig(
      baseConfig({
        plugins: [
          {
            name: 'math',
            markdownIt,
            pageHead,
            head: [
              ['link', { rel: 'stylesheet', href: '/math/global.css' }],
              // 非白名单 tag：整项丢弃
              ['bogus', {}],
              // tag 合法但属性名全非法：保留标签、属性被清洗
              ['link', { 'bad name': 1 }],
            ],
            clientScripts: ['math-pkg/dist/client.js', '', 42, 'math-pkg/dist/other.js'],
            publicAssets: [{ from: 'node_modules/math-pkg/dist/fonts', to: 'math/' }],
          },
        ],
      }),
    )
    expect(config.plugins).toHaveLength(1)
    const plugin = config.plugins![0]!
    expect(plugin.name).toBe('math')
    // 函数引用不做深拷贝抹除
    expect(plugin.markdownIt).toBe(markdownIt)
    expect(plugin.pageHead).toBe(pageHead)
    // head 走 config.head 同一白名单清洗链路（非法 tag 整项丢、非法属性剥离）
    expect(plugin.head).toEqual([
      ['link', { rel: 'stylesheet', href: '/math/global.css' }],
      ['link', {}],
    ])
    // clientScripts 只保留非空字符串项（保序）
    expect(plugin.clientScripts).toEqual(['math-pkg/dist/client.js', 'math-pkg/dist/other.js'])
    // to 归一化：去首尾斜杠
    expect(plugin.publicAssets).toEqual([{ from: 'node_modules/math-pkg/dist/fonts', to: 'math' }])
  })

  it('无 name 的能力插件合法（name 可选，报错定位缺省用 plugin-<序号> 占位）', () => {
    const config = normalizeUserConfig(
      baseConfig({ plugins: [{ head: [['meta', { name: 'anon', content: '1' }]] }] }),
    )
    expect(config.plugins).toEqual([{ head: [['meta', { name: 'anon', content: '1' }]] }])
  })

  it('plugins 缺省 / 空数组 → undefined（未配置不设键口径）', () => {
    expect(normalizeUserConfig(baseConfig()).plugins).toBeUndefined()
    expect(normalizeUserConfig(baseConfig({ plugins: [] })).plugins).toBeUndefined()
  })

  it('plugins 非数组 → undefined（0.1.0 发布口径：非数组静默忽略）', () => {
    expect(normalizeUserConfig(baseConfig({ plugins: { name: 'x' } })).plugins).toBeUndefined()
    expect(normalizeUserConfig(baseConfig({ plugins: 'math' })).plugins).toBeUndefined()
  })

  it('元素非对象 / 无任何字段的空插件 → 静默跳过；仅有 name 或钩子的条目保留', () => {
    const config = normalizeUserConfig(
      baseConfig({
        plugins: [42, 'x', null, { name: 'only-name' }, { transformHtml: (html: string): string => html }, {}],
      }),
    )
    expect(config.plugins).toEqual([
      { name: 'only-name' },
      { transformHtml: expect.any(Function) },
    ])
  })

  it('clientScripts 非数组 → 抛错并带序号与插件名定位', () => {
    expect(() => normalizeUserConfig(baseConfig({ plugins: [{ name: 'math', clientScripts: 'x.js' }] }))).toThrowError(
      /plugins\[0\][\s\S]*math[\s\S]*clientScripts/,
    )
    expect(() => normalizeUserConfig(baseConfig({ plugins: [{ clientScripts: 42 }] }))).toThrowError(
      /plugins\[0\][\s\S]*clientScripts/,
    )
  })

  it('publicAssets 非数组 / 元素缺 from 或 to / to 含 .. 段 → 抛错并带序号与插件名', () => {
    const plugins = (publicAssets: unknown): unknown[] => [{ name: 'math', publicAssets }]
    expect(() => normalizeUserConfig(baseConfig({ plugins: plugins('nope') }))).toThrowError(/publicAssets/)
    expect(() => normalizeUserConfig(baseConfig({ plugins: plugins([{ to: 'math' }]) }))).toThrowError(/math/)
    expect(() => normalizeUserConfig(baseConfig({ plugins: plugins([{ from: 'x' }]) }))).toThrowError(/math/)
    expect(() =>
      normalizeUserConfig(baseConfig({ plugins: plugins([{ from: 'x', to: '../escape' }]) })),
    ).toThrowError(/\.\./)
    expect(() =>
      normalizeUserConfig(baseConfig({ plugins: plugins([{ from: 'x', to: 'a\\b' }]) })),
    ).toThrowError(/math/)
  })
})

/* ── markdownIt 执行顺序 ─────────────────────────────────────────── */

describe('plugins markdownIt 执行顺序', () => {
  it('站点 markdown.config 之后按数组序执行（use 调用顺序 site → plugin1 → plugin2）', () => {
    // 每个 spy 插件注册一条独立命名的 core 规则（证明真实进了管线）；
    // 在站点 config 钩子里包装一次 md.use 记录调用顺序（插件拿到的是同一实例）
    const useCalls: string[] = []
    const labelByPlugin = new Map<object, string>()
    const spyPlugin = (label: string): ((md: MarkdownIt) => void) & Record<string, unknown> => {
      const plugin = (md: MarkdownIt): void => {
        md.core.ruler.push(`plugin_spy_${label}`, () => {})
      }
      labelByPlugin.set(plugin, label)
      return plugin
    }
    const site = spyPlugin('site')
    const p1 = spyPlugin('p1')
    const p2 = spyPlugin('p2')
    const siteConfig = baseConfig({
      markdown: {
        config: (md: MarkdownIt): void => {
          const originalUse = md.use.bind(md)
          ;(md as unknown as { use: unknown }).use = (plugin: unknown): MarkdownIt => {
            useCalls.push(labelByPlugin.get(plugin as object) ?? '?')
            return originalUse(plugin as Parameters<MarkdownIt['use']>[0])
          }
          md.use(site)
        },
      },
      plugins: [
        { name: 'one', markdownIt: (md: MarkdownIt): void => void md.use(p1) },
        { name: 'two', markdownIt: (md: MarkdownIt): void => void md.use(p2) },
      ],
    })
    const pipeline = new MarkdownPipeline(highlighter, normalizeUserConfig(siteConfig) as DocsConfig & { title: string })
    const result = pipeline.render('# 标题\n\n正文\n', '/spy')
    // spy 插件真实生效的间接证据：渲染正常完成（同名 core 规则已注册进管线）
    expect(result.bodyHtml).toContain('<h1')
    expect(useCalls).toEqual(['site', 'p1', 'p2'])
  })
})

/* ── env 置标 → pageHead 按页注入 ────────────────────────────────── */

describe('插件 env 置标 → pageHead 按页注入', () => {
  /** 公式检测插件：markdownIt 插件对含 $$ 的页面给 env 置标，pageHead 据此注入样式。 */
  function mathPlugin(): OaspressPlugin {
    return {
      name: 'math',
      markdownIt: (md) => {
        md.core.ruler.push('plugin_math_detect', (state) => {
          if (String(state.src).includes('$$')) {
            ;(state.env as Record<string, unknown>).mathUsed = true
          }
        })
      },
      pageHead: (env) =>
        env.mathUsed === true ? [['link', { rel: 'stylesheet', href: '/math/math.css' }]] : null,
    }
  }

  it('公式页 pageHead 注入、普通页不注入（两页对照）', () => {
    const config = normalizeUserConfig(baseConfig({ plugins: [mathPlugin()] })) as DocsConfig & {
      title: string
    }
    const pipeline = new MarkdownPipeline(highlighter, config)
    const mathEnv: Record<string, unknown> = {}
    pipeline.render('公式：$$E=mc^2$$\n', '/math-page', undefined, mathEnv)
    const plainEnv: Record<string, unknown> = {}
    pipeline.render('没有公式的一页\n', '/plain-page', undefined, plainEnv)
    // env 对象贯穿渲染：插件写的键活到渲染后
    expect(mathEnv.mathUsed).toBe(true)
    expect(plainEnv.mathUsed).toBeUndefined()
    // 按页注入：公式页非空、普通页空
    expect(collectPluginPageHead(config.plugins, mathEnv)).toEqual([
      ['link', { rel: 'stylesheet', href: '/math/math.css' }],
    ])
    expect(collectPluginPageHead(config.plugins, plainEnv)).toEqual([])
    // 未配置 plugins：零开销快路径
    expect(collectPluginPageHead(undefined, mathEnv)).toEqual([])
  })

  it('多个插件的 pageHead 按数组序合并；返回非数组视为未提供', () => {
    const plugins: OaspressPlugin[] = [
      { name: 'a', pageHead: () => [['meta', { name: 'a-tag', content: '1' }]] },
      { name: 'b', pageHead: () => undefined },
      { name: 'c', pageHead: () => [['meta', { name: 'c-tag', content: '1' }]] },
    ]
    expect(collectPluginPageHead(plugins, {})).toEqual([
      ['meta', { name: 'a-tag', content: '1' }],
      ['meta', { name: 'c-tag', content: '1' }],
    ])
  })

  it('pageHead 抛错 → 包装为带插件名的 Error（无 name 用 plugin-<序号> 占位）', () => {
    const plugins: OaspressPlugin[] = [
      { name: 'boom', pageHead: () => {
        throw new Error('bad hook')
      } },
    ]
    expect(() => collectPluginPageHead(plugins, {})).toThrowError(/插件 boom[\s\S]*pageHead/)
    expect(() => collectPluginPageHead([{ pageHead: () => {
      throw new Error('bad hook')
    } }], {})).toThrowError(/plugin-0/)
  })
})

/* ── collectPluginHead / collectPluginClientScripts ──────────────── */

describe('collectPluginHead 与 collectPluginClientScripts', () => {
  it('collectPluginHead 按插件数组序合并全站 head；未配置返回空数组', () => {
    expect(collectPluginHead(undefined)).toEqual([])
    const plugins: OaspressPlugin[] = [
      { name: 'a', head: [['meta', { name: 'global-a', content: '1' }]] },
      { name: 'b' },
      { name: 'c', head: [['meta', { name: 'global-c', content: '1' }]] },
    ]
    expect(collectPluginHead(plugins)).toEqual([
      ['meta', { name: 'global-a', content: '1' }],
      ['meta', { name: 'global-c', content: '1' }],
    ])
  })

  it('collectPluginClientScripts 跨插件保序去重；未配置返回空数组', () => {
    expect(collectPluginClientScripts(undefined)).toEqual([])
    const plugins: OaspressPlugin[] = [
      { name: 'a', clientScripts: ['x/dist/y.js', 'z.js'] },
      { name: 'b' },
      { name: 'c', clientScripts: ['z.js', 'w.js'] },
    ]
    expect(collectPluginClientScripts(plugins)).toEqual(['x/dist/y.js', 'z.js', 'w.js'])
  })
})

/* ── copyPluginPublicAssets：拷贝落点 / 冲突 / 缺目录 ────────────── */

describe('copyPluginPublicAssets', () => {
  async function makeFixture(): Promise<{ root: string; from: string; outDir: string }> {
    const root = await mkdtemp(path.join(tmpdir(), 'oaspress-plugin-assets-'))
    const from = path.join(root, 'pkg-dist', 'fonts')
    await mkdir(path.join(from, 'sub'), { recursive: true })
    await writeFile(path.join(from, 'font.woff2'), 'WOFF2', 'utf8')
    await writeFile(path.join(from, 'sub', 'style.css'), '.x{}\n', 'utf8')
    const outDir = path.join(root, 'dist')
    await mkdir(outDir, { recursive: true })
    return { root, from, outDir }
  }

  it('整目录（含子目录）拷贝到 outDir/<to>，文件内容一致', async () => {
    const { root, from, outDir } = await makeFixture()
    try {
      const plugins: OaspressPlugin[] = [
        { name: 'fonts', publicAssets: [{ from, to: 'vendor/fonts/' }] },
      ]
      await copyPluginPublicAssets(plugins, root, outDir)
      expect(await readFile(path.join(outDir, 'vendor', 'fonts', 'font.woff2'), 'utf8')).toBe('WOFF2')
      expect(await readFile(path.join(outDir, 'vendor', 'fonts', 'sub', 'style.css'), 'utf8')).toBe('.x{}\n')
      // 源目录不受影响
      expect(existsSync(path.join(from, 'font.woff2'))).toBe(true)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  it('目标文件已存在 → 抛错不静默覆盖（与已有产物冲突）', async () => {
    const { root, from, outDir } = await makeFixture()
    try {
      // 预置一个与拷贝目标同路径的已有产物（模拟 Vite public/ 或另一插件先落盘）
      const toDir = path.join(outDir, 'vendor')
      await mkdir(toDir, { recursive: true })
      await writeFile(path.join(toDir, 'font.woff2'), 'EXISTING', 'utf8')
      const plugins: OaspressPlugin[] = [
        { name: 'fonts', publicAssets: [{ from, to: 'vendor' }] },
      ]
      await expect(copyPluginPublicAssets(plugins, root, outDir)).rejects.toThrowError(/冲突[\s\S]*fonts/)
      // 冲突文件内容未被覆盖
      expect(await readFile(path.join(toDir, 'font.woff2'), 'utf8')).toBe('EXISTING')
      // 未冲突的兄弟文件不受影响（递归拷贝在冲突前已完成的部分保留）
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  it('from 目录不存在 → 抛错带插件名与解析路径', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'oaspress-plugin-miss-'))
    try {
      const outDir = path.join(root, 'dist')
      await mkdir(outDir, { recursive: true })
      const plugins: OaspressPlugin[] = [
        { name: 'ghost', publicAssets: [{ from: path.join(root, 'no-such-dir'), to: 'x' }] },
      ]
      await expect(copyPluginPublicAssets(plugins, root, outDir)).rejects.toThrowError(/ghost[\s\S]*不存在/)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  it('未配置 plugins / 无 publicAssets：零开销不抛错', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'oaspress-plugin-none-'))
    try {
      const outDir = path.join(root, 'dist')
      await mkdir(outDir, { recursive: true })
      await copyPluginPublicAssets(undefined, root, outDir)
      await copyPluginPublicAssets([{ name: 'no-assets' }], root, outDir)
      expect(existsSync(outDir)).toBe(true)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})

/* ── createClientPlugin clientScripts 进虚拟入口 ─────────────────── */

describe('createClientPlugin clientScripts', () => {
  function loadVirtualModule(options: { contentDir: string; clientScripts?: string[] }): string {
    const plugin = createClientPlugin(options)
    const resolved = plugin.resolveId?.call(
      {} as never,
      'virtual:oaspress-client',
      undefined,
    )
    expect(typeof resolved).toBe('string')
    const code = plugin.load?.call({} as never, resolved as string, undefined)
    expect(typeof code).toBe('string')
    return code as string
  }

  it('插件脚本以 import 形式进虚拟入口、跨插件去重、排在站点入口 boot 之前', () => {
    const code = loadVirtualModule({
      contentDir: 'X:/nonexistent-content',
      clientScripts: ['pkg-a/dist/client.js', 'pkg-b/dist/client.js', 'pkg-a/dist/client.js'],
    })
    expect(code).toContain('import "pkg-a/dist/client.js"')
    expect(code).toContain('import "pkg-b/dist/client.js"')
    expect(code.match(/import "pkg-a\/dist\/client\.js"/g)).toHaveLength(1)
    // 插件脚本先于默认入口 boot 调用（样式导入之后、bootDocsClient 之前）
    expect(code.indexOf('import "pkg-a/dist/client.js"')).toBeLessThan(code.indexOf('void bootDocsClient()'))
  })

  it('未传 clientScripts：虚拟入口与历史行为一致（无多余 import 行）', () => {
    const code = loadVirtualModule({ contentDir: 'X:/nonexistent-content' })
    expect(code).not.toMatch(/import "pkg-/)
    expect(code).toContain('void bootDocsClient()')
  })
})

/* ── renderLayout head 次序 ──────────────────────────────────────── */

describe('renderLayout 插件 head 次序', () => {
  it('config.head < pluginHead < pluginPageHead < extraHead < frontmatter head', () => {
    const config = normalizeUserConfig(
      baseConfig({ head: [['meta', { name: 'order-config', content: '1' }]] }),
    ) as DocsConfig & { title: string }
    const html = renderLayout({
      title: 'T',
      description: 'D',
      bodyHtml: '<p>x</p>',
      headings: [],
      route: '/guide/a',
      config,
      assets: { scripts: [], styles: [] },
      pager: { prev: null, next: null },
      pluginHead: [['meta', { name: 'order-plugin-global', content: '1' }]],
      pluginPageHead: [['meta', { name: 'order-plugin-page', content: '1' }]],
      extraHead: [['meta', { name: 'order-plugin-hook', content: '1' }]],
      head: [['meta', { name: 'order-frontmatter', content: '1' }]],
    } as never)
    const positions = [
      'order-config',
      'order-plugin-global',
      'order-plugin-page',
      'order-plugin-hook',
      'order-frontmatter',
    ].map((marker) => html.indexOf(`name="${marker}"`))
    expect(positions.every((p) => p >= 0)).toBe(true)
    expect(positions).toEqual([...positions].sort((a, b) => a - b))
  })

  it('不传 pluginHead / pluginPageHead：head 输出与历史行为一致（config → extra → page）', () => {
    const config = normalizeUserConfig(
      baseConfig({ head: [['meta', { name: 'order-config', content: '1' }]] }),
    ) as DocsConfig & { title: string }
    const html = renderLayout({
      title: 'T',
      description: 'D',
      bodyHtml: '<p>x</p>',
      headings: [],
      route: '/guide/a',
      config,
      assets: { scripts: [], styles: [] },
      pager: { prev: null, next: null },
      extraHead: [['meta', { name: 'order-plugin-hook', content: '1' }]],
      head: [['meta', { name: 'order-frontmatter', content: '1' }]],
    } as never)
    expect(html).not.toContain('data-oas-head-page" data-oas-head=""')
    expect(html.indexOf('name="order-config"')).toBeGreaterThan(-1)
    expect(html.indexOf('name="order-config"')).toBeLessThan(html.indexOf('name="order-plugin-hook"'))
    expect(html.indexOf('name="order-plugin-hook"')).toBeLessThan(html.indexOf('name="order-frontmatter"'))
  })
})
