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
 * 开闭标签形态（三种都识别）：
 * - 独占行（经典块级写法）：开标签 / 闭标签各自独占一行；
 * - 同行成对：`前文 <oaspress-demo …>内容</oaspress-demo> 后文`；
 * - 跨行混排：开 / 闭任一侧不独占行（标签前的行文与闭标签后的行文原样保留）。
 *
 * 开标签属性串引号感知：`'` / `"` 包住的属性值里的 `>` 不视为标签结束
 * （`title="查看 <use> 引用"` 之类写法不会在引号内提前截断）；值内
 * 反斜杠转义对（`\"` / `\'`）不改变引号态。
 *
 * 防误认护栏：行内代码 span（反引号奇偶粗判）与围栏代码块（``` / ~~~ 配对
 * 跟踪）内的标签提及一律不识别；未闭合的示例块在文末按原文原样放回
 * （行内提及不会被吞并），交由 markdown 原样输出。缩进代码块内的标签提及
 * 不在护栏范围（与围栏形态在行级无法区分），但未闭合回填兜底保证无吞并。
 */

/** 开标签名（扫描起点；行内出现也认）。 */
const OPEN_TAG_NAME = '<oaspress-demo'
/** 闭标签（无属性；行内出现也认）。 */
const CLOSE_TAG_RE = /<\/oaspress-demo>/g
/** 围栏代码块行：至多 3 个前导空格 + 3 个以上反引号 / 波浪号（可带 info 串）。 */
const FENCE_LINE_RE = /^ {0,3}(`{3,}|~{3,})(.*)$/
const PLACEHOLDER_RE = /<!--oaspress-demo:(\d+)-->/g

/**
 * 内联 script 标签（有标签体的）：<script 属性串>标签体</script>。
 * 属性串引号感知：'…' / "…" 包住的整段值里的 `>` 不截断开标签；值内
 * `\` 转义对（含 \" / \'）不改变引号态。分支首字符互斥——裸字符不含
 * 引号反斜杠、引号分支吃成对引号与转义对，回退线性不爆炸。
 */
const INLINE_SCRIPT_RE =
  /<script\b((?:(?:[^"'>\\])|'(?:\\[\s\S]|[^'\\])*'|"(?:\\[\s\S]|[^"\\])*")*)>([\s\S]*?)<\/script>/gi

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

interface TagHit {
  index: number
  text: string
  attrs: string
}

/**
 * 在一行里找第一个不在行内代码 span 内的标签匹配（反引号奇偶粗判：匹配位置
 * 之前的同行反引号为偶数个则视为不在 span 内；围栏态由调用方先行处理）。
 */
function findOutsideCode(line: string, pattern: RegExp): TagHit | null {
  const re = new RegExp(pattern.source, 'g')
  for (let m = re.exec(line); m !== null; m = re.exec(line)) {
    let ticks = 0
    for (let i = 0; i < m.index; i++) {
      if (line[i] === '`') ticks++
    }
    if (ticks % 2 === 0) {
      return { index: m.index, text: m[0], attrs: m[1] ?? '' }
    }
  }
  return null
}

/**
 * 引号感知的开标签扫描：从 `from` 起找第一个不在行内代码 span 内的
 * `<oaspress-demo …>` 开标签。逐字符跟踪 `'` / `"` 引号态，`>` 仅在
 * 引号外闭合——属性值含 `>`（如 `title="查看 <use> 引用"`）不会提前截断。
 * 行内代码护栏与旧正则一致：候选位置之前同行反引号为偶数个才认。
 * 行级线性扫描（O(行长)）；所有候选都找不到引号外闭合 `>` 时返回 null，
 * 交由未闭合兜底把原文原样放回。
 */
function findDemoOpenTag(line: string, from = 0): TagHit | null {
  let pos = from
  for (;;) {
    const index = line.indexOf(OPEN_TAG_NAME, pos)
    if (index < 0) return null
    pos = index + 1
    let ticks = 0
    for (let i = 0; i < index; i++) {
      if (line[i] === '`') ticks++
    }
    if (ticks % 2 !== 0) continue // 行内代码 span 内的提及不认，继续找下一个候选
    let quote: string | null = null
    for (let i = index + OPEN_TAG_NAME.length; i < line.length; i++) {
      const ch = line[i]
      if (quote !== null) {
        if (ch === '\\') {
          i++ // 反斜杠转义下一字符（含 \" / \' 形态），不改变引号态
        } else if (ch === quote) {
          quote = null // 引号内：任何其他字符（含 >）都不闭合标签
        }
      } else if (ch === '"' || ch === "'") {
        quote = ch
      } else if (ch === '>') {
        return {
          index,
          text: line.slice(index, i + 1),
          attrs: line.slice(index + OPEN_TAG_NAME.length, i),
        }
      }
    }
    // 该候选引号未闭合 / 无引号外 `>`：继续找更靠后的候选（均失败则返回 null）
  }
}

/** 产出示例块并写入占位注释（body 行去首尾空行）。 */
function pushDemo(demos: DemoBlock[], out: string[], attrs: string, bodyLines: string[]): void {
  const full = bodyLines.join('\n').replace(/^\n+/, '').replace(/\s+$/, '')
  const { html, scriptSource, scriptLang } = splitScripts(full)
  demos.push({
    attrs: attrs.replace(/\sdata-source="[^"]*"/g, '').trim(),
    source: full,
    htmlSource: html,
    scriptSource,
    scriptLang,
  })
  out.push('', `<!--oaspress-demo:${demos.length - 1}-->`, '')
}

/** 处理「闭标签命中」：闭标签前残余入 body，闭标签后的行文原样保留为输出。 */
function consumeClose(
  line: string,
  close: TagHit,
  capture: { attrs: string; body: string[] },
  demos: DemoBlock[],
  out: string[],
): void {
  const before = line.slice(0, close.index).trim()
  const after = line.slice(close.index + close.text.length)
  if (before !== '') capture.body.push(before)
  pushDemo(demos, out, capture.attrs, capture.body)
  if (after.trim() !== '') out.push(after)
}

/**
 * 按行抽出全部 `<oaspress-demo>` 块（独占行 / 同行成对 / 跨行混排三种形态），
 * 替换为占位注释；围栏与行内代码内的标签提及不识别，未闭合时原文放回。
 */
export function extractDemoBlocks(source: string): ExtractedDemo {
  const demos: DemoBlock[] = []
  const out: string[] = []
  let capture: { attrs: string; body: string[]; raw: string[] } | null = null
  let pendingPrefix: string | null = null // 本捕获开标签前已单独输出的行文（未闭合回填时并回）
  let fence: { char: string; len: number } | null = null

  for (const line of source.split(/\r?\n/)) {
    // 围栏代码块（``` / ~~~ 配对跟踪）：围栏内一律不做标签识别，原样保留
    const fenceLine = line.match(FENCE_LINE_RE)
    if (fenceLine) {
      const marker = fenceLine[1]!
      const info = fenceLine[2]!.trim()
      if (fence === null) {
        fence = { char: marker[0]!, len: marker.length }
      } else if (marker[0] === fence.char && marker.length >= fence.len && info === '') {
        fence = null
      }
      ;(capture === null ? out : capture.body).push(line)
      continue
    }
    if (fence !== null) {
      ;(capture === null ? out : capture.body).push(line)
      continue
    }

    if (capture !== null) {
      capture.raw.push(line)
      const close = findOutsideCode(line, CLOSE_TAG_RE)
      if (close) {
        consumeClose(line, close, capture, demos, out)
        capture = null
      } else {
        capture.body.push(line)
      }
      continue
    }

    const open = findDemoOpenTag(line)
    if (!open) {
      out.push(line)
      continue
    }
    // 标签前的行文（含纯空白）原样保留为本行输出，保证未闭合回填时不重不漏
    const prefix = open.index > 0 ? line.slice(0, open.index) : null
    if (prefix !== null) out.push(prefix)
    const rawOpen = line.slice(open.index) // 未闭合回填用：从开标签起的原文
    // 同行成对：开标签后同一行直接出现闭标签（闭标签前的残余才是 body）
    const close = findOutsideCode(line.slice(open.index + open.text.length), CLOSE_TAG_RE)
    if (close) {
      const capture = { attrs: open.attrs, body: [], raw: [rawOpen] }
      consumeClose(line.slice(open.index + open.text.length), close, capture, demos, out)
      continue
    }
    const rest = line.slice(open.index + open.text.length)
    capture = {
      attrs: open.attrs,
      body: rest.trim() !== '' ? [rest] : [],
      raw: [rawOpen],
    }
    pendingPrefix = prefix
  }
  // 未闭合的示例块：开标签起的原文原样放回（行内提及不被吞并），交由 markdown 原样输出；
  // 开标签前单独输出的行文并回原行，保证输出与输入逐字节一致
  if (capture !== null) {
    const rawOpen = capture.raw[0]!
    if (pendingPrefix !== null && out.length > 0 && out[out.length - 1] === pendingPrefix) {
      out[out.length - 1] = pendingPrefix + rawOpen
      out.push(...capture.raw.slice(1))
    } else {
      out.push(...capture.raw)
    }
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
