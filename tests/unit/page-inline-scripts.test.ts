/**
 * md 内联 module script 抽取单测：护栏（围栏/行内代码/demo 块/classic 不碰）、
 * 引号感知、多块保序、占位形态、type 属性变体。
 */

import { describe, expect, it } from 'vitest'
import {
  extractInlineModuleScripts,
  INLINE_PLACEHOLDER_RE,
  inlineScriptPlaceholder,
  type InlineScriptExtraction,
} from '../../packages/oaspress/src/page-inline-scripts.js'

/** 便捷断言：source 只含 N 个占位且 scripts 长度对得上。 */
function expectShape(result: InlineScriptExtraction, count: number): void {
  const hits = result.source.match(INLINE_PLACEHOLDER_RE) ?? []
  expect(hits).toHaveLength(count)
  expect(result.scripts).toHaveLength(count)
}

describe('extractInlineModuleScripts', () => {
  it('抽取单个内联 module script 为占位注释，代码入册', () => {
    const src = [
      '---',
      'title: 页',
      '---',
      '',
      '正文。',
      '',
      '<script type="module">',
      "import { x } from './helper.js'",
      'window.__x = x',
      '</script>',
      '',
      '尾部。',
    ].join('\n')
    const result = extractInlineModuleScripts(src)
    expectShape(result, 1)
    expect(result.scripts[0]!.code).toContain("import { x } from './helper.js'")
    expect(result.source).toContain(inlineScriptPlaceholder(0))
    expect(result.source).not.toContain('window.__x')
  })

  it('多块保序（N 递增）', () => {
    const src = [
      '<script type="module">window.__a = 1</script>',
      '中间',
      '<script type="module">',
      'window.__b = 2',
      '</script>',
    ].join('\n')
    const result = extractInlineModuleScripts(src)
    expectShape(result, 2)
    expect(result.scripts[0]!.code).toContain('__a')
    expect(result.scripts[1]!.code).toContain('__b')
    expect(result.source.indexOf(inlineScriptPlaceholder(0))).toBeLessThan(
      result.source.indexOf(inlineScriptPlaceholder(1)),
    )
  })

  it('classic script（无 type=module）原样保留不抽取', () => {
    const src = '<script>window.__c = 3</script>\n\n<script type="module">window.__m = 1</script>'
    const result = extractInlineModuleScripts(src)
    expectShape(result, 1)
    expect(result.source).toContain('<script>window.__c = 3</script>')
    expect(result.scripts[0]!.code).toContain('__m')
  })

  it('type 属性单引号 / 属性序变体同样识别', () => {
    const src = [
      "<script type='module'>window.__q = 1</script>",
      '<script defer type="module">window.__d = 1</script>',
    ].join('\n')
    const result = extractInlineModuleScripts(src)
    expectShape(result, 2)
  })

  it('代码围栏与行内代码中的 script 文本不抽取', () => {
    const src = [
      '```html',
      '<script type="module">展示用</script>',
      '```',
      '',
      '行内 `<script type="module">x</script>` 提及',
      '',
      '<script type="module">真实</script>',
    ].join('\n')
    const result = extractInlineModuleScripts(src)
    expectShape(result, 1)
    expect(result.source).toContain('<script type="module">展示用</script>')
    expect(result.scripts[0]!.code).toContain('真实')
  })

  it('<oaspress-demo> 块内的 script 跳过（属 demo 预览机制）', () => {
    const src = [
      '<oaspress-demo>',
      '<script type="module">demo 内</script>',
      '<button>按钮</button>',
      '</oaspress-demo>',
      '',
      '<script type="module">页级</script>',
    ].join('\n')
    const result = extractInlineModuleScripts(src)
    expectShape(result, 1)
    expect(result.scripts[0]!.code).toContain('页级')
    expect(result.source).toContain('demo 内')
  })

  it('开标签属性值含 > 的引号感知不截断', () => {
    const src = '<script data-note="a>b" type="module">window.__g = 1</script>'
    const result = extractInlineModuleScripts(src)
    expectShape(result, 1)
    expect(result.scripts[0]!.code).toContain('__g')
  })

  it('无 script 时原样零改动', () => {
    const src = '纯文本\n\n```js\n1 + 1\n```'
    const result = extractInlineModuleScripts(src)
    expectShape(result, 0)
    expect(result.source).toBe(src)
  })

  it('未闭合 module script 原样保留（防误吞）', () => {
    const src = '<script type="module">没写完'
    const result = extractInlineModuleScripts(src)
    expectShape(result, 0)
    expect(result.source).toBe(src)
  })
})
