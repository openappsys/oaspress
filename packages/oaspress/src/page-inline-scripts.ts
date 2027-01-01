/**
 * md 内联 module script 抽取（v0.1.3 发布阻塞项 / T65-③ 前置能力）。
 *
 * 作者在 markdown 正文直接写 `<script type="module">`（可 import 依赖）——
 * 本模块在 markdown 解析**之前**把这类代码块抽出为占位注释（防 markdown
 * 记号污染 JS 源码），构建期经 Vite 打成外链 hash 产物后回填（见 ssg.ts /
 * dev.ts 的消费方）。通行形态（内容框架内联 script 构建期打包）：
 * 输出 = 外链 module script（CSP `script-src 'self'` 兼容），SPA 换页重执行
 * 语义由客户端 reviveScripts 现成承载，本模块零客户端改动。
 *
 * 护栏口径（属性级解析 + 全区间 mask，评审加固版）：
 * - **属性级解析**：开标签做引号感知的 name=value 分词（非正则猜）——
 *   `data-type="module"` 不误判、`type=module` 无引号形态合法、大小写不敏感；
 * - **带 `src` 的 module script 一律跳过**（交既有页面脚本管线打包改写，
 *   防静默丢 src 回归）；
 * - **mask 区间**（升序合并后统一判定）：frontmatter 块、代码围栏
 *   （闭合须同字符且长度 ≥ 开启）、行内代码（行内反引号奇偶粗判，
 *   与 demo-source 同策略）、4 空格缩进代码行、`<pre>` 块、HTML 注释区间、
 *   `<oaspress-demo>` 块（demo 预览机制已另行处理）；
 * - classic script 原样保留（onclick 助手场景不动）；未闭合 / 闭标签落在
 *   mask 内 → 整段原样放回（防误吞）。
 *
 * 本模块只做「抽取」：依赖门禁（禁 barrel 导入）与打包在 ssg / dev 的消费侧。
 * import 说明符约定：虚拟模块无文件系统基准——只用裸包名或 `/` 内容根
 * 绝对路径（与 Vite root=contentDir 同口径），相对路径不支持（构建期即报错）。
 */

import { createHash } from 'node:crypto'

/** 页内占位注释（写进剥离后的 source，构建/改写期回填产物地址）。 */
export const INLINE_PLACEHOLDER_PREFIX = 'oaspress-inline-script:'
export const INLINE_PLACEHOLDER_RE = /<!--oaspress-inline-script:(\d+)-->/g
export const inlineScriptPlaceholder = (index: number): string =>
  `<!--${INLINE_PLACEHOLDER_PREFIX}${index}-->`

export interface ExtractedInlineScript {
  /** 页内序号（占位注释里的 N，回填时一一对应）。 */
  index: number
  /** 抽出的 JS 源码（首尾至多一个换行已剥离）。 */
  code: string
}

export interface InlineScriptExtraction {
  /** 剥离后的 markdown 源（占位注释过境管线）。 */
  source: string
  scripts: ExtractedInlineScript[]
}

/** 内联 script 的 Vite 虚拟模块 id 前缀（build 输入与 manifest 同此名）。 */
export const INLINE_VIRTUAL_PREFIX = 'virtual:oaspress-inline/'
export const inlineVirtualId = (key: string): string => `${INLINE_VIRTUAL_PREFIX}${key}`

/**
 * 内联 script 的稳定键（route + 页内序号 → `<routeHash>-<index>.ts`）——
 * 路由段不再参与命名（`/a/b` 与 `/a_b` 下划线归一碰撞，M2 修复）；
 * build 虚拟入口与 dev 真实文件名同此键。
 */
export function inlineKeyFor(route: string, index: number): string {
  const routeHash = createHash('sha256').update(route).digest('base64url').slice(0, 8)
  return `${routeHash}-${index}.ts`
}

/**
 * 内联 script 虚拟模块插件（build 用；dev 走真实文件不经此插件）：
 * registry 为「虚拟 id → 代码」注册表。resolveId / load 均剥查询串。
 */
export function createInlineScriptsPlugin(registry: ReadonlyMap<string, string>): {
  name: string
  resolveId(id: string): string | null
  load(id: string): string | null
} {
  const bareOf = (id: string): string => id.replace(/^\0/, '').split('?')[0]!
  return {
    name: 'oaspress:inline-scripts',
    resolveId(id) {
      const bare = bareOf(id)
      if (bare.startsWith(INLINE_VIRTUAL_PREFIX)) return `\0${bare}`
      return null
    },
    load(id) {
      const bare = bareOf(id)
      if (!bare.startsWith(INLINE_VIRTUAL_PREFIX)) return null
      return registry.get(bare) ?? null
    },
  }
}

/** 代码围栏行（至多 3 前导空格 + 3+ 反引号/波浪号 + 任意 info 串）。 */
const FENCE_LINE_RE = /^ {0,3}(`{3,}|~{3,})(.*)$/
/** 闭合围栏行：围栏串后仅允许空白（info string 只属开启行，CommonMark 口径）。 */
const FENCE_CLOSE_RE = /^ {0,3}(`{3,}|~{3,})\s*$/
/** 缩进代码行（4+ 空格或制表符；保守 mask——宁可漏抽不可错吞；blockquote 前缀剥除后判定）。 */
const INDENTED_CODE_RE = /^(?: {4,}|\t)\S/
/** blockquote 行首前缀（≤3 空格 + > + 至多一个空格）。 */
const BLOCKQUOTE_PREFIX_RE = /^ {0,3}>[ \t]?/
/** demo 开/闭（行内出现即认）。 */
const DEMO_OPEN_RE = /<oaspress-demo\b/g
const DEMO_CLOSE_RE = /<\/oaspress-demo>/g
/** pre 开/闭（非全局——.test 不受 lastIndex 状态污染）。 */
const PRE_OPEN_RE = /<pre\b[^>]*>/i
const PRE_CLOSE_RE = /<\/pre>/i
const HTML_COMMENT_RE = /<!--[\s\S]*?-->/g
const SCRIPT_OPEN_RE = /<script\b/i
const SCRIPT_CLOSE_RE = /<\/script\s*>/gi

/** frontmatter 块匹配（文件头 `---` … `---`，至少一行内容）。 */
function frontmatterEnd(source: string): number {
  if (!source.startsWith('---')) return 0
  const close = source.indexOf('\n---', 3)
  if (close < 0) return 0
  return close + '\n---'.length
}

/** 引号感知地解析开标签属性（name[=value] 分词；value 引号两式或裸值）。 */
function parseAttrs(
  attrText: string,
): Map<string, string | true> {
  const attrs = new Map<string, string | true>()
  let i = 0
  const skipSpace = (): void => {
    while (i < attrText.length && /\s/.test(attrText[i]!)) i += 1
  }
  for (;;) {
    skipSpace()
    if (i >= attrText.length) break
    // 属性名（到空白或 = 为止）
    let name = ''
    while (i < attrText.length && !/[\s=]/.test(attrText[i]!)) {
      name += attrText[i]!
      i += 1
    }
    if (name === '') {
      i += 1 // 防御：怪字符跳一个
      continue
    }
    skipSpace()
    if (attrText[i] !== '=') {
      attrs.set(name.toLowerCase(), true)
      continue
    }
    i += 1 // 吃 =
    skipSpace()
    const quote = attrText[i]
    if (quote === '"' || quote === "'") {
      i += 1
      let value = ''
      while (i < attrText.length && attrText[i] !== quote) {
        value += attrText[i]!
        i += 1
      }
      i += 1 // 吃闭引号
      attrs.set(name.toLowerCase(), value)
    } else {
      let value = ''
      while (i < attrText.length && !/\s/.test(attrText[i]!)) {
        value += attrText[i]!
        i += 1
      }
      attrs.set(name.toLowerCase(), value)
    }
  }
  return attrs
}

/** 引号感知地找开标签结束 `>` 的偏移（找不到返回 -1）。 */
function findTagEnd(text: string, from: number): number {
  let quote: "'" | '"' | null = null
  for (let i = from; i < text.length; i += 1) {
    const ch = text[i]!
    if (quote !== null) {
      if (ch === quote) quote = null
      continue
    }
    if (ch === "'" || ch === '"') {
      quote = ch
      continue
    }
    if (ch === '>') return i
  }
  return -1
}

/** 行内代码遮蔽：CommonMark 口径——反引号按「等长跑」配对，可跨行。 */
function inlineCodeRanges(source: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = []
  // 收集全部反引号跑（起点 + 长度）
  const runs: Array<{ start: number; len: number }> = []
  let i = 0
  while (i < source.length) {
    if (source[i] !== '`') {
      i += 1
      continue
    }
    let j = i
    while (j < source.length && source[j] === '`') j += 1
    runs.push({ start: i, len: j - i })
    i = j
  }
  // 配对：一个跑若其后存在等长跑，则二者配对（中间区间即代码段，含跨行）
  const consumed = new Set<number>()
  for (let a = 0; a < runs.length; a += 1) {
    if (consumed.has(a)) continue
    for (let b = a + 1; b < runs.length; b += 1) {
      if (consumed.has(b)) continue
      if (runs[b]!.len !== runs[a]!.len) continue
      consumed.add(a)
      consumed.add(b)
      ranges.push([runs[a]!.start, runs[b]!.start + runs[b]!.len])
      break
    }
  }
  return ranges
}

/** 计算「跳过区间」（升序合并后统一判定）。 */
function maskedRanges(source: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = []
  // frontmatter 块
  const fmEnd = frontmatterEnd(source)
  if (fmEnd > 0) ranges.push([0, fmEnd])
  // HTML 注释区间
  for (const m of source.matchAll(HTML_COMMENT_RE)) {
    ranges.push([m.index, m.index + m[0].length])
  }

  const lines = source.split('\n')
  let fenceMarker = ''
  let fenceStart = 0
  let offset = 0
  let demoDepth = 0
  let demoStart = 0
  let inPre = false
  let preStart = 0
  for (const line of lines) {
    const lineStart = offset
    const lineEnd = offset + line.length
    offset = lineEnd + 1
    // blockquote 前缀剥除后判定（`> ``` / >     code` 同口径）
    const stripped = line.replace(BLOCKQUOTE_PREFIX_RE, '')
    const fenceMatch = stripped.match(FENCE_LINE_RE)
    if (fenceMarker !== '') {
      // 围栏内：闭合须同字符、长度 ≥ 开启、且闭合行围栏串后仅允许空白
      if (
        FENCE_CLOSE_RE.test(stripped) &&
        fenceMatch !== null &&
        fenceMatch[1]![0] === fenceMarker[0] &&
        fenceMatch[1]!.length >= fenceMarker.length
      ) {
        ranges.push([fenceStart, lineEnd])
        fenceMarker = ''
      }
      continue
    }
    if (fenceMatch !== null) {
      fenceMarker = fenceMatch[1]!
      fenceStart = lineStart
      continue
    }
    if (INDENTED_CODE_RE.test(stripped)) {
      // 缩进代码行整体 mask（保守——宁可漏抽不可错吞；列表内缩进行不抽取，文档口径）
      ranges.push([lineStart, lineEnd])
      continue
    }
    // pre 块
    if (inPre) {
      const close = PRE_CLOSE_RE.test(line)
      if (close) {
        ranges.push([preStart, lineEnd])
        inPre = false
      }
      continue
    }
    if (PRE_OPEN_RE.test(line)) {
      if (PRE_CLOSE_RE.test(line)) {
        ranges.push([lineStart, lineEnd]) // 同行开闭
      } else {
        inPre = true
        preStart = lineStart
      }
      continue
    }
    // demo 块配对（行级计数；未闭合则吞到文末）
    const opens = line.match(DEMO_OPEN_RE)?.length ?? 0
    const closes = line.match(DEMO_CLOSE_RE)?.length ?? 0
    if (demoDepth === 0 && opens > 0) demoStart = lineStart
    if (demoDepth > 0 || opens > 0) {
      demoDepth = Math.max(0, demoDepth + opens - closes)
      if (demoDepth === 0) ranges.push([demoStart, lineEnd])
    }
  }
  if (fenceMarker !== '') ranges.push([fenceStart, source.length])
  if (demoDepth > 0) ranges.push([demoStart, source.length])
  if (inPre) ranges.push([preStart, source.length])
  ranges.push(...inlineCodeRanges(source))
  ranges.sort((a, b) => a[0] - b[0])
  // 合并重叠
  const merged: Array<[number, number]> = []
  for (const range of ranges) {
    const last = merged[merged.length - 1]
    if (last !== undefined && range[0] <= last[1]) {
      last[1] = Math.max(last[1], range[1])
    } else {
      merged.push([range[0], range[1]])
    }
  }
  return merged
}

/**
 * 抽取 md 源码里的顶层 `<script type="module">`（无 src）块为占位注释。
 * mask 区间（frontmatter / 围栏 / 行内代码 / 缩进代码 / pre / 注释 / demo）内的
 * 出现一律跳过；带 src 的 module script 跳过（交页面脚本管线）。
 */
export function extractInlineModuleScripts(source: string): InlineScriptExtraction {
  const masks = maskedRanges(source)
  const inMask = (pos: number): boolean => {
    for (const [start, end] of masks) {
      if (pos < start) return false
      if (pos < end) return true
    }
    return false
  }

  const replacements: Array<{ start: number; end: number; index: number; code: string }> = []
  let cursor = 0
  for (;;) {
    SCRIPT_CLOSE_RE.lastIndex = 0
    const openMatch = SCRIPT_OPEN_RE.exec(source.slice(cursor))
    if (openMatch === null) break
    const anchor = cursor + openMatch.index
    const tagEnd = findTagEnd(source, anchor + openMatch[0].length)
    if (tagEnd < 0) break
    const attrText = source.slice(anchor + openMatch[0].length, tagEnd)
    if (inMask(anchor)) {
      cursor = tagEnd + 1
      continue
    }
    const attrs = parseAttrs(attrText)
    const type = attrs.get('type')
    const isModule =
      typeof type === 'string' && type.toLowerCase() === 'module'
    const hasSrc = attrs.has('src')
    if (!isModule || hasSrc) {
      // classic / 非 module / 带 src（交页面脚本管线）：不抽取，越过整个开标签
      cursor = tagEnd + 1
      continue
    }
    const closeMatch = SCRIPT_CLOSE_RE.exec(source.slice(tagEnd + 1))
    if (closeMatch === null) {
      cursor = tagEnd + 1
      continue
    }
    const closeStart = tagEnd + 1 + closeMatch.index
    if (inMask(closeStart)) {
      cursor = tagEnd + 1
      continue
    }
    const rawCode = source.slice(tagEnd + 1, closeStart)
    const code = rawCode.replace(/^\r?\n/, '').replace(/\r?\n$/, '')
    replacements.push({
      start: anchor,
      end: closeStart + closeMatch[0].length,
      index: replacements.length,
      code,
    })
    cursor = closeStart + closeMatch[0].length
  }

  if (replacements.length === 0) return { source, scripts: [] }
  let out = source
  for (let i = replacements.length - 1; i >= 0; i -= 1) {
    const r = replacements[i]!
    out = out.slice(0, r.start) + inlineScriptPlaceholder(r.index) + out.slice(r.end)
  }
  return { source: out, scripts: replacements.map(({ index, code }) => ({ index, code })) }
}
