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
 * 护栏口径（与 demo-source 同族）：
 * - 代码围栏（``` / ~~~）与 demo 块内的 script 一律跳过——前者是展示文本，
 *   后者属 `<oaspress-demo>` 预览机制（demo-source.ts 已另行处理）；
 * - 非 module 的 classic script 原样保留（onclick 助手场景不动）；
 * - 开标签引号感知（属性值内的 `>` 不截断）；未闭合的 module script 原样放回
 *   （防误吞后续文档）。
 *
 * 本模块只做「抽取」：依赖门禁（禁 barrel 导入）与打包在 ssg / dev 的消费侧。
 */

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

/** 内联 script 的 Vite 虚拟模块 id 前缀（build 输入与 dev /@id/ 服务同此名）。 */
export const INLINE_VIRTUAL_PREFIX = 'virtual:oaspress-inline/'
export const inlineVirtualId = (key: string): string => `${INLINE_VIRTUAL_PREFIX}${key}`

/**
 * 内联 script 虚拟模块插件（dev 与 build 共用工厂）：registry 为
 * 「虚拟 id → 当前代码」的活注册表——build 一次性填充；dev 每次渲染前
 * 更新（内容热更后 load 拿到新代码，查询串缓存钉扎见 dev.ts）。
 * resolveId / load 均剥查询串（dev 的 ?t= 缓存钉扎不影响命中）。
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

/** 代码围栏行（与 demo-source 同口径：至多 3 前导空格 + 3+ 反引号/波浪号）。 */
const FENCE_LINE_RE = /^ {0,3}(`{3,}|~{3,})/
/** demo 块开/闭（行内出现即认；demo 自身配对逻辑见下方扫描）。 */
const DEMO_OPEN_RE = /<oaspress-demo\b/g
const DEMO_CLOSE_RE = /<\/oaspress-demo>/g
const SCRIPT_OPEN_ANCHOR = '<script'
const SCRIPT_CLOSE = '</script>'
/** type 属性 = module（属性值引号两式；大小写不敏感——HTML 语义如此）。 */
const TYPE_MODULE_RE = /\btype\s*=\s*("module"|'module')/i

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

/** 计算「跳过区间」：代码围栏 + demo 块（升序、不重叠）。 */
function maskedRanges(source: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = []
  const lines = source.split('\n')
  let fenceMarker: string | null = null
  let fenceStart = 0
  let offset = 0
  let demoDepth = 0
  let demoStart = 0
  for (const line of lines) {
    const lineStart = offset
    const lineEnd = offset + line.length
    offset = lineEnd + 1
    const fenceMatch = line.match(FENCE_LINE_RE)
    if (fenceMarker !== null) {
      // 围栏内：仅看出仓行
      if (fenceMatch !== null && fenceMatch[1]!.startsWith(fenceMarker[0]!)) {
        ranges.push([fenceStart, lineEnd])
        fenceMarker = null
      }
      continue
    }
    if (fenceMatch !== null) {
      fenceMarker = fenceMatch[1]!
      fenceStart = lineStart
      continue
    }
    // demo 块配对（行级计数；未闭合则吞到文末——保守不抽取）
    const opens = line.match(DEMO_OPEN_RE)?.length ?? 0
    const closes = line.match(DEMO_CLOSE_RE)?.length ?? 0
    if (demoDepth === 0 && opens > 0) demoStart = lineStart
    if (demoDepth > 0 || opens > 0) {
      demoDepth = Math.max(0, demoDepth + opens - closes)
      if (demoDepth === 0) ranges.push([demoStart, lineEnd])
    }
  }
  // 未闭合的围栏 / demo：吞到文末
  if (fenceMarker !== null) ranges.push([fenceStart, source.length])
  if (demoDepth > 0) ranges.push([demoStart, source.length])
  return ranges
}

/**
 * 抽取 md 源码里的顶层 `<script type="module">` 块为占位注释。
 * 只认 demo 块与代码围栏之外的出现；其余原样保留。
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
    const anchor = source.indexOf(SCRIPT_OPEN_ANCHOR, cursor)
    if (anchor < 0) break
    // 边界：前一个字符必须是行首 / 空白 / >（防 data-src 之类误认）
    const prev = anchor === 0 ? '\n' : source[anchor - 1]!
    if (!/[\s>]/.test(prev) || inMask(anchor)) {
      cursor = anchor + SCRIPT_OPEN_ANCHOR.length
      continue
    }
    const tagEnd = findTagEnd(source, anchor + SCRIPT_OPEN_ANCHOR.length)
    if (tagEnd < 0) break
    const attrText = source.slice(anchor + SCRIPT_OPEN_ANCHOR.length, tagEnd)
    if (!TYPE_MODULE_RE.test(attrText)) {
      // classic / 其他 type：不抽取，越过整个开标签继续
      cursor = tagEnd + 1
      continue
    }
    const closeStart = source.indexOf(SCRIPT_CLOSE, tagEnd + 1)
    if (closeStart < 0 || inMask(closeStart)) {
      // 未闭合（或闭标签落在跳过区）：整段原样保留防误吞
      cursor = tagEnd + 1
      continue
    }
    const rawCode = source.slice(tagEnd + 1, closeStart)
    const code = rawCode.replace(/^\r?\n/, '').replace(/\r?\n$/, '')
    replacements.push({ start: anchor, end: closeStart + SCRIPT_CLOSE.length, index: replacements.length, code })
    cursor = closeStart + SCRIPT_CLOSE.length
  }

  if (replacements.length === 0) return { source, scripts: [] }
  // 自尾向头替换，偏移不失效
  let out = source
  for (let i = replacements.length - 1; i >= 0; i -= 1) {
    const r = replacements[i]!
    out = out.slice(0, r.start) + inlineScriptPlaceholder(r.index) + out.slice(r.end)
  }
  return { source: out, scripts: replacements.map(({ index, code }) => ({ index, code })) }
}
