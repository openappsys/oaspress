/**
 * 构建期 `<oaspress-demo>` 源码捕获。
 *
 * 在 markdown 管线之前把示例块的原文完整抽出（不依赖运行时序列化），
 * 以 HTML 注释占位符过境 markdown 解析，渲染完成后回填为带
 * `data-source`（base64）的最终元素——组件升级不会改写页面里的源码。
 *
 * 约定：开标签与闭标签必须各独占一行（块级元素写法）。这样行内正文里
 * 提及 `<oaspress-demo>`（如行内代码、说明文字）不会被误认为示例块开标签。
 */

const OPEN_LINE_RE = /^<oaspress-demo([^>]*)>[ \t]*$/
const CLOSE_LINE_RE = /^[ \t]*<\/oaspress-demo>[ \t]*$/
const PLACEHOLDER_RE = /<!--oaspress-demo:(\d+)-->/g

export interface DemoBlock {
  /** 作者写在开标签上的属性串（如 ` title="按钮示例"`）。 */
  attrs: string
  /** 示例块的原始 HTML 源码（运行期展示用）。 */
  source: string
}

export interface ExtractedDemo {
  /** 替换后的 markdown 源。 */
  md: string
  /** 按出现顺序的示例块列表。 */
  demos: DemoBlock[]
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
      demos.push({
        attrs: capture.attrs,
        source: capture.body.join('\n').replace(/^\n+/, '').replace(/\s+$/, ''),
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

/** 把占位注释回填为带 `data-source` 的 `<oaspress-demo>` 元素。 */
export function restoreDemoBlocks(html: string, demos: DemoBlock[]): string {
  return html.replace(PLACEHOLDER_RE, (_match, index: string) => {
    const demo = demos[Number(index)]
    if (!demo) return ''
    const encoded = Buffer.from(demo.source, 'utf8').toString('base64')
    const attrs = demo.attrs ? ` ${demo.attrs}` : ''
    return `<oaspress-demo${attrs} data-source="${encoded}">\n${demo.source}\n</oaspress-demo>`
  })
}
