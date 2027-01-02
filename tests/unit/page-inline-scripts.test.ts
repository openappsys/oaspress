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

describe('extractInlineModuleScripts 评审加固（H2/H3/H4/M3/M4）', () => {
  it('行内代码内的 script 文本不抽取（占位符不泄漏正文）', () => {
    const src = '用法：`<script type="module">x</script>` 标签即可。\n\n<script type="module">真</script>'
    const result = extractInlineModuleScripts(src)
    expect(result.scripts).toHaveLength(1)
    expect(result.source).toContain('<script type="module">x</script>')
    expect(result.scripts[0]!.code).toContain('真')
  })

  it('`data-type="module"` 是 classic 属性，不抽取', () => {
    const src = '<script data-type="module">c</script>'
    const result = extractInlineModuleScripts(src)
    expect(result.scripts).toHaveLength(0)
    expect(result.source).toBe(src)
  })

  it('带 src 的 module script 跳过抽取（交页面脚本管线，防丢 src）', () => {
    const src = '<script type="module" src="/assets/helper.ts"></script>'
    const result = extractInlineModuleScripts(src)
    expect(result.scripts).toHaveLength(0)
    expect(result.source).toBe(src)
  })

  it('围栏闭合须同字符且长度 ≥ 开启（长围栏内短围栏不闭合）', () => {
    const src = ['````', '```', '<script type="module">x</script>', '```', '````'].join('\n')
    const result = extractInlineModuleScripts(src)
    expect(result.scripts).toHaveLength(0)
  })

  it('大写标签与无引号 type 合法识别', () => {
    const src = '<SCRIPT TYPE="MODULE">a</SCRIPT>\n\n<script type=module>b</script>'
    const result = extractInlineModuleScripts(src)
    expect(result.scripts).toHaveLength(2)
  })

  it('frontmatter 值里的 script 文本不抽取', () => {
    const src = ['---', 'title: x', 'demo: <script type="module">fm</script>', '---', '', '<script type="module">体</script>'].join('\n')
    const result = extractInlineModuleScripts(src)
    expect(result.scripts).toHaveLength(1)
    expect(result.scripts[0]!.code).toContain('体')
  })

  it('4 空格缩进代码行的 script 不抽取（保守 mask）', () => {
    const src = '段落。\n\n    <script type="module">indented</script>\n\n<script type="module">真</script>'
    const result = extractInlineModuleScripts(src)
    expect(result.scripts).toHaveLength(1)
    expect(result.scripts[0]!.code).toContain('真')
  })

  it('HTML 注释与 pre 块内的 script 不抽取', () => {
    const src = [
      '<!-- <script type="module">注释</script> -->',
      '',
      '<pre><script type="module">pre内</script></pre>',
      '',
      '<script type="module">真</script>',
    ].join('\n')
    const result = extractInlineModuleScripts(src)
    expect(result.scripts).toHaveLength(1)
    expect(result.scripts[0]!.code).toContain('真')
  })
})


describe('extractInlineModuleScripts 复审加固（H2 残留变体）', () => {
  it('5+/Tab 缩进代码行的 script 不抽取', () => {
    const cases = [
      '段落。\n\n        <script type="module">deep8</script>\n\n<script type="module">真</script>',
      '段落。\n\n\t<script type="module">tabbed</script>\n\n<script type="module">真</script>',
    ]
    for (const src of cases) {
      const result = extractInlineModuleScripts(src)
      expect(result.scripts, src.slice(0, 30)).toHaveLength(1)
      expect(result.scripts[0]!.code).toContain('真')
    }
  })

  it('多反引号行内代码（``x``）不抽取，内容区间整体 mask', () => {
    const src = '示例：``<script type="module">x</script>`` 用法。\n\n<script type="module">真</script>'
    const result = extractInlineModuleScripts(src)
    expect(result.scripts).toHaveLength(1)
    expect(result.scripts[0]!.code).toContain('真')
    expect(result.source).toContain('<script type="module">x</script>')
  })

  it('跨行行内代码不抽取（等长反引号跑跨普通文本行配对）', () => {
    const src = '开头 `<code>\n普通文本行\n</code>` 结尾。\n\n<script type="module">真</script>'
    const result = extractInlineModuleScripts(src)
    expect(result.scripts).toHaveLength(1)
    expect(result.scripts[0]!.code).toContain('真')
  })

  it('行首 script 是 HTML 块（打断段落）——反引号不成 span，script 抽取（markdown-it 口径）', () => {
    const single = '说明 ` 开始\n<script type="module">内文</script>\n另一处 ` 结束'
    const dbl = '说明 `` 开始\n<script type="module">内文2</script>\n另一处 `` 结束'
    for (const src of [single, dbl]) {
      const result = extractInlineModuleScripts(src)
      expect(result.scripts).toHaveLength(1)
      expect(result.scripts[0]!.code).toContain('内文')
    }
  })

  it('code span 以反斜杠结尾（`C:\\`）正常闭合，不吞后续 script', () => {
    const src = '路径 `C:\\`\n<script type="module">real</script>\n后文 `x` 说明。'
    const result = extractInlineModuleScripts(src)
    expect(result.scripts).toHaveLength(1)
    expect(result.scripts[0]!.code).toContain('real')
  })

  it('CRLF 空行隔断孤立反引号（跨段落不误配）', () => {
    const src = '说明 ` 未闭合\r\n\r\n<script type="module">real</script>\r\n\r\n另一处 ` 未闭合'
    const result = extractInlineModuleScripts(src)
    expect(result.scripts).toHaveLength(1)
    expect(result.scripts[0]!.code).toContain('real')
  })

  it('blockquote 内的围栏与缩进代码不抽取', () => {
    const fence = ['> ```', '> <script type="module">qfence</script>', '> ```', '', '<script type="module">真</script>'].join('\n')
    const indented = ['>     <script type="module">qindent</script>', '', '<script type="module">真</script>'].join('\n')
    for (const src of [fence, indented]) {
      const result = extractInlineModuleScripts(src)
      expect(result.scripts, src.slice(0, 20)).toHaveLength(1)
      expect(result.scripts[0]!.code).toContain('真')
    }
  })

  it('相邻两个 pre 块（无间隔行）内的 script 都不抽取（无 lastIndex 状态污染）', () => {
    const src = [
      '<pre><script type="module">a</script></pre>',
      '<pre><script type="module">b</script></pre>',
      '',
      '<script type="module">真</script>',
    ].join('\n')
    const result = extractInlineModuleScripts(src)
    expect(result.scripts).toHaveLength(1)
    expect(result.scripts[0]!.code).toContain('真')
  })

  it('围栏闭合行带 info 串不闭合（```js 不关闭 ``` 围栏）', () => {
    const src = ['```', '```js', '<script type="module">x</script>', '```', '', '<script type="module">真</script>'].join('\n')
    const result = extractInlineModuleScripts(src)
    expect(result.scripts).toHaveLength(1)
    expect(result.scripts[0]!.code).toContain('真')
  })
})


describe('extractInlineModuleScripts 行内代码配对边界（High 回归守卫）', () => {
  it('围栏内的孤立反引号不与正文配对（防跨结构区间误 mask）', () => {
    const src = ['```sh', 'echo `date', '```', '<script type="module">real</script>', '说明 `code` 用法。'].join('\n')
    const result = extractInlineModuleScripts(src)
    expect(result.scripts).toHaveLength(1)
    expect(result.scripts[0]!.code).toContain('real')
  })

  it('frontmatter 内的反引号不参与配对', () => {
    const src = ['---', 'title: 含`反引号`的标题', '---', '', '<script type="module">real</script>', '正文 `x` 说明。'].join('\n')
    const result = extractInlineModuleScripts(src)
    expect(result.scripts).toHaveLength(1)
    expect(result.scripts[0]!.code).toContain('real')
  })

  it('空行隔断的孤立反引号不成 span（不跨段落配对）', () => {
    const src = '说明 ` 未闭合\n\n<script type="module">real</script>\n\n另一处 ` 未闭合'
    const result = extractInlineModuleScripts(src)
    expect(result.scripts).toHaveLength(1)
    expect(result.scripts[0]!.code).toContain('real')
  })

  it('转义反引号（\\`）不作行内代码定界', () => {
    const src = 'shell 转义 \\`date\\` 示例。\n\n<script type="module">real</script>\n\n后文 `code`。'
    const result = extractInlineModuleScripts(src)
    expect(result.scripts).toHaveLength(1)
    expect(result.scripts[0]!.code).toContain('real')
  })

  it('长围栏闭合后，后续围栏的反引号不与区间外内容错配', () => {
    const src = ['```', '示例', '````', '<script type="module">between</script>', '', '```js', '别的代码', '```'].join('\n')
    const result = extractInlineModuleScripts(src)
    expect(result.scripts).toHaveLength(1)
    expect(result.scripts[0]!.code).toContain('between')
  })

  it('行首 HTML 块起点（div/table 等）同样打断行内配对', () => {
    const src = '说明 ` 开始\n<div class="x">块</div>\n<script type="module">real</script>\n另一处 ` 结束'
    const result = extractInlineModuleScripts(src)
    expect(result.scripts).toHaveLength(1)
    expect(result.scripts[0]!.code).toContain('real')
  })

  it('CRLF 文件：围栏（含 info 串 / 四反引号）正确闭合，块内 script 不抽取（GitHub Windows runner autocrlf 实证）', () => {
    const crlf = (s) => s.replace(/\n/g, '\r\n')
    const cases = [
      crlf('```js\n<script type="module">x</script>\n```\n\n<script type="module">real</script>'),
      crlf('````md\n<script type="module">y</script>\n````\n\n<script type="module">real</script>'),
      crlf('```\n<script type="module">z</script>\n```\n\n<script type="module">real</script>'),
    ]
    for (const src of cases) {
      const result = extractInlineModuleScripts(src)
      expect(result.scripts).toHaveLength(1)
      expect(result.scripts[0]!.code).toContain('real')
    }
  })

  it('嵌套 blockquote 内的围栏不抽取（多层 > 剥除）', () => {
    const src = ['> > ```', '> > <script type="module">nested</script>', '> > ```', '', '<script type="module">真</script>'].join('\n')
    const result = extractInlineModuleScripts(src)
    expect(result.scripts).toHaveLength(1)
    expect(result.scripts[0]!.code).toContain('真')
  })

  it('混合缩进（空格+Tab / Tab+空格）的代码行不抽取', () => {
    const cases = [
      '段落。\n\n    \t<script type="module">mix1</script>\n\n<script type="module">真</script>',
      '段落。\n\n\t <script type="module">mix2</script>\n\n<script type="module">真</script>',
    ]
    for (const src of cases) {
      const result = extractInlineModuleScripts(src)
      expect(result.scripts, src.slice(0, 24)).toHaveLength(1)
      expect(result.scripts[0]!.code).toContain('真')
    }
  })
})
