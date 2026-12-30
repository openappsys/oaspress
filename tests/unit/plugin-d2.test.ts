/**
 * oaspress-plugin-d2 单测（构建期 SSR 契约）：
 * - ` ```d2 ` 围栏经 MarkdownPipeline + transformHtml 渲染出内联 SVG（亮/暗双份、
 *   role="img"、自然尺寸回填）；
 * - alt 约定 → svg <title>（缺省「图（d2）」）；
 * - 语法错误不抛：输出 oaspress-d2-error 错误块 + data 属性，同页其余内容完好；
 * - 多图互不干扰：不同源各自 svg 与独立 id、同源重复 id 不冲突、非 d2 围栏回落；
 * - pageHead：含图页注入内联样式（html.dark 切换规则）、无图页返回 null；
 * - buildEnd 释放 worker 并重置实例态。
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createHighlighterFor, MarkdownPipeline, type ShikiHighlighter } from '../../packages/oaspress/src/markdown.js'
import type { DocsConfig, OaspressPlugin } from '../../packages/oaspress/src/types.js'
import { d2 } from '../../packages/plugin-d2/src/index.js'

let highlighter: ShikiHighlighter

beforeAll(async () => {
  highlighter = await createHighlighterFor(['text'])
})

afterAll(async () => {
  // 释放 d2 worker，vitest 进程不悬挂
  await plugin.buildEnd?.()
})

const plugin: OaspressPlugin = d2()

/** 最小站点配置（sidebar 必填）挂载 d2 插件。 */
function pipeline(): MarkdownPipeline {
  return new MarkdownPipeline(highlighter, {
    sidebar: [{ text: '指南', items: [{ text: '介绍', link: '/' }] }],
    plugins: [plugin],
  } as DocsConfig)
}

/** 渲染 markdown → transformHtml 回填 → 最终 HTML。 */
async function render(source: string): Promise<{ html: string; env: Record<string, unknown> }> {
  const pipe = pipeline()
  const env: Record<string, unknown> = {}
  const rendered = pipe.render(source, '/guide/a', undefined, env)
  const out = await plugin.transformHtml!(rendered.bodyHtml, {
    config: {} as DocsConfig,
    configDir: '.',
    route: '/guide/a',
  })
  return { html: out ?? rendered.bodyHtml, env }
}

describe('plugin-d2 fence 渲染', () => {
  it('d2 围栏输出内联 SVG：亮/暗双份、role="img"、自然尺寸回填、零占位残留', async () => {
    const { html } = await render('before\n\n```d2\na -> b\n```\n\nafter\n')
    expect(html).toContain('before')
    expect(html).toContain('after')
    expect(html).toContain('<div class="oaspress-d2">')
    // 亮/暗两份 SVG
    expect(html).toContain('<svg class="oaspress-d2-light"')
    expect(html).toContain('<svg class="oaspress-d2-dark"')
    // 无障碍：d2 title 选项保证 role="img" + aria-labelledby + <title>
    expect(html).toContain('role="img"')
    expect(html).toContain('aria-labelledby=')
    expect((html.match(/<title /g) ?? []).length).toBe(2)
    // 自然尺寸回填（viewBox → width/height）
    expect(html).toMatch(/<svg class="oaspress-d2-light" width="\d+" height="\d+"/)
    // 占位已全部替换
    expect(html).not.toContain('data-oaspress-d2="')
    // 未误伤：占位属性不出现在错误块以外的位置
    expect(html).not.toContain('oaspress-d2-error')
  })

  it('alt 约定 → svg <title>；无 alt 缺省「图（d2）」', async () => {
    const { html } = await render(
      '```d2 alt="登录判断流程图"\na -> b\n```\n\n```d2\nx -> y\n```\n',
    )
    expect((html.match(/<title [^>]*>登录判断流程图<\/title>/g) ?? []).length).toBe(2)
    expect((html.match(/<title [^>]*>图（d2）<\/title>/g) ?? []).length).toBe(2)
  })

  it('语法错误不抛：错误块 + data 属性 + 诊断信息，页面其余内容完好', async () => {
    const { html } = await render('kept\n\n```d2\na -> -> b\n```\n\ntail\n')
    expect(html).toContain('kept')
    expect(html).toContain('tail')
    expect(html).toContain('<pre class="oaspress-d2-error" data-oaspress-d2-error="d2">')
    // d2 JSON 诊断被解析为可读 errmsg
    expect(html).toContain('connection missing destination')
    // 错误块不出现在无错页面（上一用例已断言），此处无 svg
    expect(html).not.toContain('oaspress-d2-light')
  })

  it('多图互不干扰：不同源独立 svg、同源重复 id 不冲突、非 d2 围栏回落代码高亮', async () => {
    const { html } = await render(
      '```d2\na -> b\n```\n\n```d2\nc -> d\n```\n\n```d2\na -> b\n```\n\n```ts\nconst x = 1\n```\n',
    )
    // 三张 d2 图 × 亮/暗两份
    expect((html.match(/class="oaspress-d2-light"/g) ?? []).length).toBe(3)
    expect((html.match(/class="oaspress-d2-dark"/g) ?? []).length).toBe(3)
    // aria-labelledby 引用的 id 全局唯一（同源第三张靠 salt 序号区分）
    const labelled = html.match(/aria-labelledby="([^"]+)"/g) ?? []
    expect(new Set(labelled).size).toBe(labelled.length)
    // 非 d2 围栏：不进入 d2 管线（内容保留为代码文本，未被替换为 svg）
    expect(html).toContain('<pre')
    expect(html).toContain('const x = 1')
    expect(html).not.toMatch(/const x = 1[\s\S]{0,200}?<svg/)
  })
})

describe('plugin-d2 pageHead', () => {
  it('含 d2 页注入内联样式（html.dark 切换规则）；无 d2 页返回 null', async () => {
    const { html, env } = await render('```d2\na -> b\n```\n')
    expect(env.oaspressD2).toBe(true)
    const head = plugin.pageHead!(env)
    expect(head).not.toBeNull()
    expect(head![0]![0]).toBe('style')
    const css = head![0]![2] ?? ''
    expect(css).toContain('html.dark .oaspress-d2 .oaspress-d2-light{display:none}')
    expect(css).toContain('html.dark .oaspress-d2 .oaspress-d2-dark{display:inline}')
    expect(css).toContain('.oaspress-d2-error')

    const { env: plainEnv } = await render('plain paragraph\n')
    expect(plainEnv.oaspressD2).toBeUndefined()
    expect(plugin.pageHead!(plainEnv)).toBeNull()
  })
})
