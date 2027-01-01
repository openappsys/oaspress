/**
 * 对拍测试：抽取器 vs markdown-it 渲染语义——「渲染产物里真实可执行的
 * `<script type="module">`」必须与「抽取器抽出的 script」一一对应。
 * 任何一边多了都是 bug：多抽 = 占位符泄漏 / 误打包代码示例；少抽 = 原始
 * inline script 静默进产物（来源 import 在生产 dist 失效、门禁被绕过）。
 *
 * 已知有意分歧（documented divergence）：
 * - `<pre>` 块内的 script 不抽取——pre 是逐字展示上下文，包进 pre 的 script
 *   按文档示例语义处理（抽取器从第一轮评审起的设计口径）。
 */
import { it, expect } from 'vitest'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { extractInlineModuleScripts } from '../../packages/oaspress/src/page-inline-scripts.js'

const require = createRequire(
  path.join(path.dirname(fileURLToPath(import.meta.url)), '../../packages/oaspress/package.json'),
)
const MarkdownIt = require('markdown-it')

const md = new MarkdownIt({ html: true, linkify: false })

const ALIGNED_CASES: Array<[string, string]> = [
  ['行内单反引号', '用法：`<script type="module">x</script>` 标签。\n\n<script type="module">real</script>'],
  ['行内双反引号', '示例：``<script type="module">x</script>`` 用法。\n\n<script type="module">真</script>'],
  ['跨行 span（普通文本行）', '开头 `<code>\n普通文本\n</code>` 尾。\n\n<script type="module">真</script>'],
  ['HTML 块（script 行首）打断段落', '说明 ` 开始\n<script type="module">内文</script>\n另一处 ` 结束'],
  ['HTML 块（双反引号变体）', '说明 `` 开始\n<script type="module">内文2</script>\n另一处 `` 结束'],
  ['code span 以反斜杠结尾', '路径 `C:\\`\n<script type="module">real</script>\n后文 `x`。'],
  ['CRLF 跨段落', '说明 ` 未闭合\r\n\r\n<script type="module">real</script>\r\n\r\n另一处 ` 未闭合'],
  ['围栏内孤立反引号', '```sh\necho `date\n```\n<script type="module">real</script>\n说明 `code`。'],
  ['frontmatter 内反引号', '---\ntitle: 含`引号`题\n---\n\n<script type="module">real</script>\n正文 `x`。'],
  ['模板字面量在围栏内', '```js\nconst s = `\n```\n<script type="module">\nconst t = `hi`\n</script>'],
  ['缩进代码块', '段落。\n\n    <script type="module">ind</script>\n\n<script type="module">真</script>'],
  ['blockquote 内围栏', '> ```\n> <script type="module">qf</script>\n> ```\n\n<script type="module">真</script>'],
  ['行内 span 与同行 script 共存', '前文 `x` 后文 <script type="module">inline</script> 尾。'],
  ['blockquote 标记行的可执行 script', '说明 ` 开始\n> <script type="module">real</script>\n另一处 ` 结束'],
  ['列表项标记行的可执行 script', '说明 ` 开始\n- <script type="module">real</script>\n另一处 ` 结束'],
  ['非声明 <! 不打断配对（整段为 code span）', '说明 ` 开始\n<!1 <script type="module">x</script>\n另一处 ` 结束'],
]

it('抽取数量与 markdown-it 可执行 script 数量逐例一致', () => {
  for (const [name, src] of ALIGNED_CASES) {
    const executable = (md.render(src).match(/<script type="module">/g) ?? []).length
    const extracted = extractInlineModuleScripts(src).scripts.length
    expect(extracted, `${name}：抽取 ${extracted} ≠ 渲染可执行 ${executable}`).toBe(executable)
  }
})

it('pre 块内 script 有意不抽取（逐字展示上下文，文档口径）', () => {
  const src = '<pre><script type="module">pre内</script></pre>\n\n<script type="module">真</script>'
  const result = extractInlineModuleScripts(src)
  expect(result.scripts).toHaveLength(1)
  expect(result.scripts[0]!.code).toContain('真')
})
