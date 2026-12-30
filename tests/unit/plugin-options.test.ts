/**
 * 官方插件工厂选项单测（plugin-mermaid / plugin-katex）：
 * - mermaid SSR 占位：theme / autoDark / className 落 div（data 属性是客户端脚本的
 *   取参通道——框架 clientScripts 契约是无参副作用 import，插件经 SSR HTML 传选项）；
 * - mermaid 客户端脚本：按 data 属性初始化主题；autoDark=false 不挂载暗色重渲染
 *   Observer，autoDark=true（缺省）挂载且暗色切换后以 dark 主题重新 initialize；
 * - katex：macros / strict / trust 直通 katex 渲染的行为断言（含未配置对照组）；
 * - 两工厂运行时校验：非对象 / 未知键 / 字段类型不符在工厂调用期抛错。
 */

import { beforeAll, afterEach, describe, expect, it, vi } from 'vitest'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { normalizeUserConfig } from '../../packages/oaspress/src/config.js'
import { createHighlighterFor, MarkdownPipeline, type ShikiHighlighter } from '../../packages/oaspress/src/markdown.js'
import type { DocsConfig } from '../../packages/oaspress/src/types.js'
import { mermaid } from '../../packages/plugin-mermaid/src/index.js'
import type { MermaidOptions } from '../../packages/plugin-mermaid/src/index.js'
import { katex } from '../../packages/plugin-katex/src/index.js'
import type { KatexOptions } from '../../packages/plugin-katex/src/index.js'

/** 构造绕过类型层的非法选项对象（运行时校验的测试输入）。 */
function badOptions(o: unknown): MermaidOptions {
  return o as MermaidOptions
}

function badKatexOptions(o: unknown): KatexOptions {
  return o as KatexOptions
}

let highlighter: ShikiHighlighter

beforeAll(async () => {
  highlighter = await createHighlighterFor(['text'])
})

/** 最小合法站点配置（sidebar 必填）。 */
function siteConfigWith(plugin: ReturnType<typeof mermaid> | ReturnType<typeof katex>): DocsConfig & { title: string } {
  return normalizeUserConfig({
    sidebar: [{ text: '指南', items: [{ text: '介绍', link: '/' }] }],
    plugins: [plugin],
  }) as DocsConfig & { title: string }
}

const MERMAID_FENCE = '```mermaid\ngraph TD\nA-->B\n```\n'

/* ── mermaid SSR 占位：选项落 div ─────────────────────────────────── */

describe('mermaid SSR 占位：选项落 div', () => {
  it('缺省选项：class="mermaid"、theme=default、autoDark=true', () => {
    const html = new MarkdownPipeline(highlighter, siteConfigWith(mermaid()))
      .render(MERMAID_FENCE, '/p').bodyHtml
    expect(html).toContain('<div class="mermaid"')
    expect(html).toContain('data-mermaid-theme="default"')
    expect(html).toContain('data-mermaid-auto-dark="true"')
  })

  it('theme / className / autoDark=false 落占位 div', () => {
    const plugin = mermaid({ theme: 'forest', className: 'diagram wide', autoDark: false })
    const html = new MarkdownPipeline(highlighter, siteConfigWith(plugin))
      .render(MERMAID_FENCE, '/p').bodyHtml
    expect(html).toContain('<div class="mermaid diagram wide"')
    expect(html).toContain('data-mermaid-theme="forest"')
    expect(html).toContain('data-mermaid-auto-dark="false"')
  })

  it('data 属性与 alt 约定共存；非 mermaid 围栏回落不受影响', () => {
    const src = '```mermaid alt="登录判断流程图"\ngraph TD\nA-->B\n```\n\n```text\nhello\n```\n'
    const html = new MarkdownPipeline(highlighter, siteConfigWith(mermaid())).render(src, '/p').bodyHtml
    expect(html).toContain('data-alt="登录判断流程图"')
    expect(html).toContain('data-mermaid-theme="default"')
    // 非 mermaid 围栏走内置高亮（<pre>），全页只有一个 mermaid 占位 div
    expect(html).toContain('<pre')
    expect(html.match(/<div class="mermaid"/g)).toHaveLength(1)
  })

  it('clientScripts 契约不变：单条 client.js（选项经 data 属性传递，无 set-options 模块）', () => {
    const scripts = mermaid({ theme: 'forest' }).clientScripts
    expect(scripts).toHaveLength(1)
    expect(scripts![0]!.endsWith('client.js')).toBe(true)
  })
})

/* ── mermaid 客户端脚本：data 属性 → initialize / Observer 挂载 ──── */

/** mermaid 引擎 mock（client.ts 经动态 import('mermaid') 取 default）。 */
const mermaidEngine = {
  initialize: vi.fn(),
  parse: vi.fn(async () => true),
  render: vi.fn(async () => ({ svg: '<svg role="img"></svg>' })),
}

/**
 * client.ts 的 'mermaid' 解析到 plugin-mermaid 的私有依赖（pnpm 隔离，测试文件
 * 上下文解析不到同一份），vi.mock 裸说明符注册不命中——改按真实解析路径在运行期
 * 用 vi.doMock 注册（非提升调用，路径变量可用；doUnmock 免泄漏进其他用例）。
 */
const pluginMermaidDir = fileURLToPath(new URL('../../packages/plugin-mermaid/src', import.meta.url))
const mermaidResolved = createRequire(import.meta.url).resolve('mermaid', { paths: [pluginMermaidDir] })

/** 记录型 MutationObserver 替身：捕获实例与回调，observe 不真订阅。 */
class FakeMutationObserver {
  static instances: FakeMutationObserver[] = []
  readonly callback: MutationCallback
  readonly observe = vi.fn()
  readonly disconnect = vi.fn()

  constructor(callback: MutationCallback) {
    this.callback = callback
    FakeMutationObserver.instances.push(this)
  }
}

interface ClientDomHandle {
  readonly node: { dataset: Record<string, string | undefined>; innerHTML: string }
  setDark(dark: boolean): void
}

/** 替换 document / MutationObserver 全局，返回句柄供断言与暗色切换。 */
function stubClientDom(data: { theme?: string; autoDark?: string } = {}): ClientDomHandle {
  const node = {
    textContent: 'graph TD\nA-->B',
    innerHTML: '',
    dataset: { mermaidTheme: data.theme, mermaidAutoDark: data.autoDark, mermaidRendered: '' } as Record<string, string | undefined>,
    querySelector: () => null,
  }
  let dark = false
  const htmlEl = {
    classList: { contains: (cls: string): boolean => cls === 'dark' && dark },
  }
  vi.stubGlobal(
    'document',
    { querySelectorAll: () => [node], documentElement: htmlEl },
  )
  vi.stubGlobal('MutationObserver', FakeMutationObserver)
  return { node, setDark: (v: boolean): void => { dark = v } }
}

async function runClientModule(): Promise<void> {
  vi.resetModules()
  vi.doMock(mermaidResolved, () => ({ default: mermaidEngine }))
  try {
    await import('../../packages/plugin-mermaid/src/client.js')
  } finally {
    vi.doUnmock(mermaidResolved)
  }
}

describe('mermaid 客户端脚本：按 data 属性取参', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetModules()
    mermaidEngine.initialize.mockClear()
    mermaidEngine.parse.mockClear()
    mermaidEngine.render.mockClear()
    FakeMutationObserver.instances = []
  })

  it('缺省（无 data 属性）：theme=default 初始化，挂载暗色重渲染 Observer', async () => {
    stubClientDom()
    await runClientModule()
    expect(mermaidEngine.initialize).toHaveBeenCalledTimes(1)
    expect(mermaidEngine.initialize).toHaveBeenCalledWith(
      expect.objectContaining({ theme: 'default' }),
    )
    expect(FakeMutationObserver.instances).toHaveLength(1)
    expect(FakeMutationObserver.instances[0]!.observe).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ attributeFilter: ['class'] }),
    )
  })

  it('data-mermaid-theme=forest 透传 initialize（light 主题）', async () => {
    const dom = stubClientDom({ theme: 'forest' })
    await runClientModule()
    expect(mermaidEngine.initialize).toHaveBeenCalledWith(
      expect.objectContaining({ theme: 'forest' }),
    )
    expect(dom.node.dataset.mermaidRendered).toBe('forest')
  })

  it('autoDark=false：不挂载 Observer，暗色切换不触发重渲染', async () => {
    const dom = stubClientDom({ theme: 'forest', autoDark: 'false' })
    await runClientModule()
    expect(mermaidEngine.initialize).toHaveBeenCalledTimes(1)
    expect(FakeMutationObserver.instances).toHaveLength(0)
    // 页面切到暗色：没有任何机制在监听——initialize 仍只有启动那一次
    dom.setDark(true)
    expect(mermaidEngine.initialize).toHaveBeenCalledTimes(1)
  })

  it('autoDark=true：暗色切换经 Observer 重渲染（dark 主题重新 initialize）', async () => {
    const dom = stubClientDom()
    await runClientModule()
    const observer = FakeMutationObserver.instances[0]!
    dom.setDark(true)
    observer.callback([], observer as unknown as MutationObserver)
    expect(mermaidEngine.initialize).toHaveBeenCalledTimes(2)
    expect(mermaidEngine.initialize).toHaveBeenLastCalledWith(
      expect.objectContaining({ theme: 'dark' }),
    )
    // 重渲染（异步）完成后：完成标记更新为当时主题
    await vi.waitFor(() => expect(dom.node.dataset.mermaidRendered).toBe('dark'))
  })
})

/* ── katex 选项直通 katex 渲染 ───────────────────────────────────── */

describe('katex 选项直通 katex 渲染', () => {
  function renderKatex(options: KatexOptions, src: string): string {
    return new MarkdownPipeline(highlighter, siteConfigWith(katex(options))).render(src, '/m').bodyHtml
  }

  it('macros：\\RR 展开为 \\mathbb{R}；未配置则同一输入报语法错误标记', () => {
    const on = renderKatex({ macros: { '\\RR': '\\mathbb{R}' } }, '$\\RR$\n')
    expect(on).toContain('mathbb')
    expect(on).not.toContain('katex-error')
    // 对照组：katex 无 \RR 原生定义，未配宏渲染为错误标记
    const off = renderKatex({}, '$\\RR$\n')
    expect(off).toContain('katex-error')
    expect(off).not.toContain('mathbb')
  })

  it('trust：true 放开 \\href 生成链接；缺省不生成链接', () => {
    const src = '$\\href{https://example.com}{link}$\n'
    const on = renderKatex({ trust: true }, src)
    expect(on).toContain('href="https://example.com"')
    const off = renderKatex({}, src)
    expect(off).not.toContain('href="https://example.com"')
  })

  it('strict：error 把非严格语法渲染为错误标记；缺省 warn 与 ignore 放行', () => {
    // katex 默认 strict='warn' 会向 console 发警告——测试期静音
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const src = '$aé$\n'
      expect(renderKatex({ strict: 'error' }, src)).toContain('katex-error')
      expect(renderKatex({}, src)).not.toContain('katex-error')
      expect(renderKatex({ strict: 'ignore' }, src)).not.toContain('katex-error')
    } finally {
      warnSpy.mockRestore()
    }
  })

  it('公式页 env 置标不受选项影响（pageHead 联动契约保持）', () => {
    const env: Record<string, unknown> = {}
    new MarkdownPipeline(highlighter, siteConfigWith(katex({ macros: { '\\RR': '\\mathbb{R}' } })))
      .render('$\\RR$\n', '/m', undefined, env)
    expect(env.oasKatexMath).toBe(true)
  })
})

/* ── 工厂选项运行时校验 ──────────────────────────────────────────── */

describe('工厂选项运行时校验', () => {
  it('mermaid：非对象 / 未知键 / 字段类型不符在工厂调用期抛错', () => {
    expect(() => mermaid(badOptions(null))).toThrowError(/mermaid\(\)[\s\S]*options/)
    expect(() => mermaid(badOptions(['theme']))).toThrowError(/mermaid\(\)[\s\S]*options/)
    expect(() => mermaid(badOptions({ teme: 'forest' }))).toThrowError(/mermaid\(\)[\s\S]*未知键[\s\S]*teme/)
    expect(() => mermaid(badOptions({ theme: 42 }))).toThrowError(/mermaid\(\)[\s\S]*theme/)
    expect(() => mermaid(badOptions({ theme: '' }))).toThrowError(/mermaid\(\)[\s\S]*theme/)
    expect(() => mermaid(badOptions({ autoDark: 'yes' }))).toThrowError(/mermaid\(\)[\s\S]*autoDark/)
    expect(() => mermaid(badOptions({ className: 'a"b' }))).toThrowError(/mermaid\(\)[\s\S]*className/)
    expect(() => mermaid(badOptions({ className: '' }))).toThrowError(/mermaid\(\)[\s\S]*className/)
  })

  it('mermaid：合法选项原样通过（含全字段组合）', () => {
    expect(() => mermaid()).not.toThrow()
    expect(() => mermaid({})).not.toThrow()
    expect(() => mermaid({ theme: 'forest', autoDark: false, className: 'a b-1_c' })).not.toThrow()
  })

  it('katex：非对象 / 未知键 / 字段类型不符在工厂调用期抛错', () => {
    expect(() => katex(badKatexOptions(null))).toThrowError(/katex\(\)[\s\S]*options/)
    expect(() => katex(badKatexOptions({ macros: 'x' }))).toThrowError(/katex\(\)[\s\S]*macros/)
    expect(() => katex(badKatexOptions({ macros: [] }))).toThrowError(/katex\(\)[\s\S]*macros/)
    expect(() => katex(badKatexOptions({ macros: { '\\X': 42 } }))).toThrowError(/katex\(\)[\s\S]*macros/)
    expect(() => katex(badKatexOptions({ strict: 'verbose' }))).toThrowError(/katex\(\)[\s\S]*strict/)
    expect(() => katex(badKatexOptions({ trust: 'yes' }))).toThrowError(/katex\(\)[\s\S]*trust/)
    expect(() => katex(badKatexOptions({ bogus: 1 }))).toThrowError(/katex\(\)[\s\S]*未知键[\s\S]*bogus/)
  })

  it('katex：合法选项原样通过（含全字段组合）', () => {
    expect(() => katex()).not.toThrow()
    expect(() => katex({})).not.toThrow()
    expect(() => katex({ macros: { '\\RR': '\\mathbb{R}' }, strict: 'ignore', trust: true })).not.toThrow()
    expect(() => katex({ strict: false })).not.toThrow()
    expect(() => katex({ strict: 'since' })).not.toThrow()
    expect(() => katex({ trust: false })).not.toThrow()
  })
})
