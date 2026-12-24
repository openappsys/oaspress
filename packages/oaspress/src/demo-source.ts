/**
 * 构建期 `<oaspress-demo>` 源码捕获。
 *
 * 在 markdown 管线之前把示例块的原文完整抽出（不依赖运行时序列化），
 * 以 HTML 注释占位符过境 markdown 解析，渲染完成后回填为带
 * `data-source`（base64）的最终元素——组件升级不会改写页面里的源码。
 *
 * 脚本源码：示例块内的**内联** `<script>`（有标签体的）在构建期把标签体
 * 抽出注入 `data-script-source`（base64）与语言标记 `data-script-lang`
 * （lang="ts" / type 含 typescript → ts，默认 js）；脚本本身保留在预览
 * body 中照常执行，`data-source`（HTML 源码）中去掉内联 script 标签避免
 * 重复展示。`src=` 外链脚本标签原样保留在 HTML 源码里（内容不在此展示）。
 *
 * 约定：开标签与闭标签必须各独占一行（块级元素写法）。这样行内正文里
 * 提及 `<oaspress-demo>`（如行内代码、说明文字）不会被误认为示例块开标签。
 */

const OPEN_LINE_RE = /^<oaspress-demo([^>]*)>[ \t]*$/
const CLOSE_LINE_RE = /^[ \t]*<\/oaspress-demo>[ \t]*$/
const PLACEHOLDER_RE = /<!--oaspress-demo:(\d+)-->/g

/** 内联 script 标签（有标签体的）：<script 属性串>标签体</script>。 */
const INLINE_SCRIPT_RE = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi

/** 脚本语言标记（展示用代码块语言）：ts 或 js（默认）。 */
export type DemoScriptLang = 'ts' | 'js'

export interface DemoBlock {
  /** 作者写在开标签上的属性串（如 ` title="按钮示例"`）。 */
  attrs: string
  /** 示例块的原始 HTML 源码（预览 body 原样保留，含脚本照常执行）。 */
  source: string
  /** 去掉内联 script 标签后的 HTML 源码（运行期「查看源码」的 HTML 块展示用）。 */
  htmlSource: string
  /** 内联脚本标签体（多个以空行连接；无内联脚本时 undefined）。 */
  scriptSource?: string
  /** 脚本语言标记（有 scriptSource 时给；默认 js）。 */
  scriptLang?: DemoScriptLang
}

export interface ExtractedDemo {
  /** 替换后的 markdown 源。 */
  md: string
  /** 按出现顺序的示例块列表。 */
  demos: DemoBlock[]
}

/**
 * 从示例块源码中提取内联脚本：返回（去内联脚本后的 HTML，脚本标签体合并，
 * 语言标记）。外链 src= 脚本标签原样保留在 HTML 里、不参与提取。
 */
function splitScripts(
  source: string,
): { html: string; scriptSource?: string; scriptLang?: DemoScriptLang } {
  const codes: string[] = []
  let lang: DemoScriptLang = 'js'
  let hasTs = false
  const html = source.replace(
    INLINE_SCRIPT_RE,
    (match: string, attrs: string, code: string): string => {
      // 外链脚本（src=）：保留在 HTML 源码里，标签体为空也无内容可提取
      //（(?:^|\s) 防 data-src= 之类属性误判）
      if (/(?:^|\s)src\s*=/i.test(attrs)) return match
      const trimmed = code.trim()
      if (trimmed === '') return match // 空脚本标签无展示价值，原样保留
      if (/lang\s*=\s*(?:"ts"|'ts')/.test(attrs) || /type\s*=\s*(?:"[^"]*typescript[^"]*"|'[^']*typescript[^']*')/i.test(attrs)) {
        hasTs = true
      }
      codes.push(trimmed)
      return ''
    },
  )
  if (codes.length === 0) return { html: source }
  if (hasTs) lang = 'ts'
  // 移除脚本标签后压掉多余空行（连续 3+ 换行 → 1 个空行），源码更干净
  return {
    html: html.replace(/\n{3,}/g, '\n\n').trim(),
    scriptSource: codes.join('\n\n'),
    scriptLang: lang,
  }
}

/** 按行抽出全部 `<oaspress-demo>` 块，替换为占位注释。 */
export function extractDemoBlocks(source: string): ExtractedDemo {
  const demos: DemoBlock[] = []
  const out: string[] = []
  let capture: { attrs: string; body: string[] } | null = null

  for (const line of source.split(/\r?\n/)) {
    if (capture === null) {
      const open = line.match(OPEN_LINE_RE)
      if (open) {
        capture = { attrs: open[1].replace(/\sdata-source="[^"]*"/g, '').trim(), body: [] }
        continue
      }
      out.push(line)
    } else if (CLOSE_LINE_RE.test(line)) {
      const full = capture.body.join('\n').replace(/^\n+/, '').replace(/\s+$/, '')
      const { html, scriptSource, scriptLang } = splitScripts(full)
      demos.push({
        attrs: capture.attrs,
        source: full,
        htmlSource: html,
        scriptSource,
        scriptLang,
      })
      out.push('', `<!--oaspress-demo:${demos.length - 1}-->`, '')
      capture = null
    } else {
      capture.body.push(line)
    }
  }
  // 未闭合的示例块：按原文放回，交由 markdown 原样输出（M0 不做容错重写）
  if (capture !== null) {
    out.push(`<oaspress-demo${capture.attrs ? ` ${capture.attrs}` : ''}>`, ...capture.body)
  }
  return { md: out.join('\n'), demos }
}

/** 把占位注释回填为带 `data-source` / `data-script-source` 的 `<oaspress-demo>` 元素。 */
export function restoreDemoBlocks(html: string, demos: DemoBlock[]): string {
  return html.replace(PLACEHOLDER_RE, (_match, index: string) => {
    const demo = demos[Number(index)]
    if (!demo) return ''
    const encoded = Buffer.from(demo.htmlSource, 'utf8').toString('base64')
    const attrs = demo.attrs ? ` ${demo.attrs}` : ''
    const scriptAttrs = demo.scriptSource
      ? ` data-script-source="${Buffer.from(demo.scriptSource, 'utf8').toString('base64')}"` +
        ` data-script-lang="${demo.scriptLang ?? 'js'}"`
      : ''
    return `<oaspress-demo${attrs}${scriptAttrs} data-source="${encoded}">\n${demo.source}\n</oaspress-demo>`
  })
}
