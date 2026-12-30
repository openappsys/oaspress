/**
 * 页面级脚本 src 的「标签边界感知」扫描与改写。
 *
 * 只认真实 `<script ...>` 开标签内的 src 属性，展示用的源码文本永不误伤：
 * - 代码围栏 / 行内代码的展示文本在 markdown 渲染期已被转义（`&lt;script`、
 *   `src=&quot;…&quot;`），与 `<script` 锚定和带引号捕获天然不匹配；
 * - HTML 注释区间整体跳过（注释里的示例写法既不收集也不改写）；
 * - src 属性名前必须有空白（`\s`），`data-src` 之类属性名不会被误认；
 * - 同一标签内出现多个 src 时取第一个（HTML 规范：重复属性首个生效）。
 */

/**
 * 匹配真实 script 开标签里的 src 属性：捕获 1 = `src=` 前缀，2 = 含引号值，3/4 = 去引号值。
 * 开标签前缀引号感知：'…' / "…" 包住的整段值里的 `>` 不截断开标签（前部属性值含
 * `>` 时 src 不再漏收集/漏改写）；前缀非贪婪保持「首个 src 生效」语义；分支首字符
 * 互斥——裸字符不含引号反斜杠、引号分支吃成对引号与 `\` 转义对，回退线性不爆炸。
 */
const SCRIPT_TAG_SRC_RE =
  /<script\b(?:[^"'>\\]|'(?:\\[\s\S]|[^'\\])*'|"(?:\\[\s\S]|[^"\\])*")*?\s(src\s*=\s*)("([^"]*)"|'([^']*)')/gi

/** HTML 注释区间（非贪婪；属性值里出现 `<!--` 的病态写法不承诺识别）。 */
const HTML_COMMENT_RE = /<!--[\s\S]*?-->/g

export interface ScriptSrcMatch {
  /** src 属性值（去引号）。 */
  src: string
  /** 属性值使用的引号（改写时保留原样式）。 */
  quote: '"' | "'"
  /** 含引号属性值文本的起止偏移（[valueStart, valueEnd)）。 */
  valueStart: number
  valueEnd: number
}

/** 定位正文中真实 script 开标签的 src 全部匹配（跳过 HTML 注释区间内的出现）。 */
export function findScriptSrcMatches(html: string): ScriptSrcMatch[] {
  const commentRanges: Array<[number, number]> = []
  for (const comment of html.matchAll(HTML_COMMENT_RE)) {
    commentRanges.push([comment.index, comment.index + comment[0].length])
  }
  const inComment = (pos: number): boolean =>
    commentRanges.some(([start, end]) => pos >= start && pos < end)
  const matches: ScriptSrcMatch[] = []
  // 每次调用用全新正则实例，避免 /g 的 lastIndex 在调用方复用时串状态
  const re = new RegExp(SCRIPT_TAG_SRC_RE.source, 'gi')
  for (let m = re.exec(html); m !== null; m = re.exec(html)) {
    if (inComment(m.index)) continue
    const quoted = m[2] ?? ''
    const src = m[3] ?? m[4] ?? ''
    matches.push({
      src,
      quote: quoted.startsWith('"') ? '"' : "'",
      valueStart: m.index + m[0].length - quoted.length,
      valueEnd: m.index + m[0].length,
    })
  }
  return matches
}

/** 只把真实 script 开标签内 src 值恰为 from 的出现改写为 to（保留原引号样式）。 */
export function rewriteScriptSrc(html: string, from: string, to: string): string {
  const hits = findScriptSrcMatches(html).filter((m) => m.src === from)
  if (hits.length === 0) return html
  let result = html
  // 从后往前按偏移替换，前面的偏移不受影响
  for (let i = hits.length - 1; i >= 0; i--) {
    const hit = hits[i]!
    const q = hit.quote
    result = result.slice(0, hit.valueStart) + q + to + q + result.slice(hit.valueEnd)
  }
  return result
}
