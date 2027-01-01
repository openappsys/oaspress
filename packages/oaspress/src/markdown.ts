/**
 * markdown 管线：markdown-it + 自写容器插件 + 标题锚点 + Shiki 构建期高亮。
 *
 * 高亮器在管线创建时一次性预加载（扫描全部内容源后建实例），
 * 渲染是同步的；前端不加载 markdown-it / shiki。
 */

import MarkdownIt from 'markdown-it'
import type { MarkdownIt as MarkdownItInstance, StateBlock, StateCore, Token } from 'markdown-it'
import footnotePlugin from 'markdown-it-footnote'
import { bundledLanguages, createHighlighter } from 'shiki'
import type { BundledLanguage, ShikiTransformer } from 'shiki'
import {
  transformerMetaDiff,
  transformerMetaFocus,
  transformerMetaHighlight,
  transformerNotationDiff,
  transformerNotationFocus,
  transformerNotationHighlight,
} from '@shikijs/transformers'
import { extractDemoBlocks, restoreDemoBlocks } from './demo-source.js'
import { slugify } from './toc.js'
import { withBase } from './base.js'
import { uiStrings, effectiveUiStrings, type ResolvedLocale, type UiStrings } from './i18n.js'
import type { DocsConfig, Heading, RenderedPage } from './types.js'

/** createHighlighter 的返回实例类型（不直引内部命名，随版本演进稳定）。 */
export type ShikiHighlighter = Awaited<ReturnType<typeof createHighlighter>>

/**
 * 容器嵌套深度计数键：挂在单次 render 独享的 `state.env` 上随递归传递
 * （env 每次渲染独立创建，计数天然按次隔离），递归进入容器子块前 +1、
 * finally 恢复原值，配合 markdown-it `maxNesting` 封顶递归深度防栈溢出。
 */
const CONTAINER_DEPTH_ENV_KEY = '__oasContainerNestingDepth'

/** 代码围栏语言别名 → Shiki bundled 语言 id。 */
const LANG_ALIAS: Record<string, string> = {
  ts: 'typescript',
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  sh: 'bash',
  shell: 'bash',
  zsh: 'bash',
  md: 'markdown',
  yml: 'yaml',
  txt: 'text',
  plain: 'text',
  plaintext: 'text',
}

/** HTML 转义（属性值 / 文本节点通用）。 */
export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** frontmatter（真 YAML 解析 + 白名单字段归一）。 */
export type { Frontmatter } from './types.js'
import { parse as parseYaml } from 'yaml'
import type { FeatureItem, Frontmatter, HeadTag, HeroAction, HeroConfig, PagerOverride } from './types.js'
import { normalizeHeadTags } from './page-meta.js'

/** 非空字符串守卫（frontmatter 字段归一用）。 */
function nonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value : undefined
}

/** 归一页级上下页覆写（三种形态；非法类型忽略 → undefined）。 */
function normalizePagerOverride(value: unknown): PagerOverride | undefined {
  if (value === false) return false
  if (typeof value === 'string' && value.trim() !== '') return value
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    const record = value as { text?: unknown; link?: unknown }
    const override: { text?: string; link?: string } = {}
    const text = nonEmptyString(record.text)
    const link = nonEmptyString(record.link)
    if (text !== undefined) override.text = text
    if (link !== undefined) override.link = link
    // 空对象没有覆写语义，视为未提供
    if (override.text === undefined && override.link === undefined) return undefined
    return override
  }
  return undefined
}

/** 归一 outline：false / 有限整数 / [min, max]（两整数且 min<=max）；其余忽略。 */
function normalizeOutline(value: unknown): Frontmatter['outline'] {
  if (value === false || value === true) return value
  if (typeof value === 'number' && Number.isInteger(value) && Number.isFinite(value)) return value
  if (
    Array.isArray(value) &&
    value.length === 2 &&
    value.every((item) => typeof item === 'number' && Number.isInteger(item) && Number.isFinite(item))
  ) {
    const [min, max] = value as [number, number]
    if (min <= max) return [min, max]
  }
  return undefined
}

/** 归一 Hero 行动按钮组：只保留 text 与 link 均为非空字符串的项。 */
function normalizeHeroActions(value: unknown): HeroAction[] | undefined {
  if (!Array.isArray(value)) return undefined
  const actions: HeroAction[] = []
  for (const entry of value) {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) continue
    const record = entry as { text?: unknown; link?: unknown; theme?: unknown }
    const text = nonEmptyString(record.text)
    const link = nonEmptyString(record.link)
    if (text === undefined || link === undefined) continue
    const action: HeroAction = { text, link }
    if (record.theme === 'alt') action.theme = 'alt'
    actions.push(action)
  }
  return actions.length > 0 ? actions : undefined
}

/** 归一 hero 配置：浅校验字段类型（未知键忽略，actions 过滤非法项）。 */
function normalizeHero(value: unknown): HeroConfig | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const hero: HeroConfig = {}
  const name = nonEmptyString(record.name)
  const text = nonEmptyString(record.text)
  const tagline = nonEmptyString(record.tagline)
  const image = nonEmptyString(record.image)
  if (name !== undefined) hero.name = name
  if (text !== undefined) hero.text = text
  if (tagline !== undefined) hero.tagline = tagline
  if (image !== undefined) hero.image = image
  const actions = normalizeHeroActions(record.actions)
  if (actions !== undefined) hero.actions = actions
  return Object.keys(hero).length > 0 ? hero : undefined
}

/** 归一特性卡片数组：只保留 title 为非空字符串的项，其余字符串键可选。 */
function normalizeFeatures(value: unknown): FeatureItem[] | undefined {
  if (!Array.isArray(value)) return undefined
  const items: FeatureItem[] = []
  for (const entry of value) {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) continue
    const record = entry as Record<string, unknown>
    const title = nonEmptyString(record.title)
    if (title === undefined) continue
    const item: FeatureItem = { title }
    const details = nonEmptyString(record.details)
    const icon = nonEmptyString(record.icon)
    const link = nonEmptyString(record.link)
    const linkText = nonEmptyString(record.linkText)
    if (details !== undefined) item.details = details
    if (icon !== undefined) item.icon = icon
    if (link !== undefined) item.link = link
    if (linkText !== undefined) item.linkText = linkText
    items.push(item)
  }
  return items.length > 0 ? items : undefined
}

/** 把 YAML 原始对象按白名单归一成 `Frontmatter`（未知键忽略；错误类型字段忽略）。 */
function normalizeFrontmatterData(raw: Record<string, unknown>): Frontmatter {
  const data: Frontmatter = {}
  const title = nonEmptyString(raw.title)
  const description = nonEmptyString(raw.description)
  if (title !== undefined) data.title = title
  if (description !== undefined) data.description = description
  // false 或空字符串 '' 都表示只输出页面标题（不拼站点后缀）；缺省 undefined 回退配置级
  if (raw.titleTemplate === false || raw.titleTemplate === '') data.titleTemplate = raw.titleTemplate
  else {
    const template = nonEmptyString(raw.titleTemplate)
    if (template !== undefined) data.titleTemplate = template
  }
  const head: HeadTag[] | undefined = normalizeHeadTags(raw.head)
  if (head !== undefined) data.head = head
  const prev = normalizePagerOverride(raw.prev)
  const next = normalizePagerOverride(raw.next)
  if (prev !== undefined) data.prev = prev
  if (next !== undefined) data.next = next
  const outline = normalizeOutline(raw.outline)
  if (outline !== undefined) data.outline = outline
  if (raw.sidebar === false) data.sidebar = false
  if (raw.footer === false) data.footer = false
  if (raw.layout === 'doc' || raw.layout === 'home') data.layout = raw.layout
  const hero = normalizeHero(raw.hero)
  if (hero !== undefined) data.hero = hero
  const features = normalizeFeatures(raw.features)
  if (features !== undefined) data.features = features
  // blog 字段（v0.1.3）：类型不符按白名单惯例忽略（date 必填性由 blog 收集层硬校验，
  // draft 仅 true 显式生效，tags 仅纯字符串数组收下，slug 非空字符串收下）
  if (typeof raw.date === 'string' || raw.date instanceof Date) data.date = raw.date
  if (raw.draft === true) data.draft = true
  if (Array.isArray(raw.tags) && raw.tags.every((tag) => typeof tag === 'string')) {
    data.tags = raw.tags
  }
  const blogSlug = nonEmptyString(raw.slug)
  if (blogSlug !== undefined) data.slug = blogSlug
  return data
}

/** 解析并剥离文件头部的 frontmatter（真 YAML；同步签名保持不变）。 */
export function parseFrontmatter(source: string): { data: Frontmatter; body: string } {
  const match = source.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)
  if (!match) return { data: {}, body: source }
  const raw = match[1].trim()
  if (raw === '') return { data: {}, body: source.slice(match[0].length) }
  let parsed: unknown
  try {
    parsed = parseYaml(raw)
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    throw new Error(`Frontmatter YAML 解析失败：${reason}`)
  }
  if (parsed === null || parsed === undefined) {
    return { data: {}, body: source.slice(match[0].length) }
  }
  if (typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Frontmatter 必须是键值映射对象（如 title: xxx），不能是数组或标量')
  }
  return { data: normalizeFrontmatterData(parsed as Record<string, unknown>), body: source.slice(match[0].length) }
}

/** 容器类型 → 输出的自定义元素与属性。 */
const CONTAINERS: Record<string, { tag: string; open: (title: string) => string }> = {
  tip: { tag: 'oas-alert', open: (t) => alertOpen('info', t) },
  info: { tag: 'oas-alert', open: (t) => alertOpen('info', t) },
  success: { tag: 'oas-alert', open: (t) => alertOpen('success', t) },
  warning: { tag: 'oas-alert', open: (t) => alertOpen('warning', t) },
  danger: { tag: 'oas-alert', open: (t) => alertOpen('error', t) },
  error: { tag: 'oas-alert', open: (t) => alertOpen('error', t) },
  details: {
    tag: 'oas-collapsible',
    open: (t) => (t ? ` header="${escapeHtml(t)}" default-open` : ' default-open'),
  },
}

/** 代码组容器名：容器插件里与 CONTAINERS 并列的内置名，token 交给代码组 core 规则重写。 */
const CODE_GROUP_CONTAINER = 'code-group'

function alertOpen(type: string, title: string): string {
  return ` type="${type}"${title ? ` title="${escapeHtml(title)}"` : ''}`
}

/**
 * GitHub 式提示块（`> [!NOTE]` 等 blockquote 扩展）：标记 → oas-alert 的
 * type 映射与缺省标题。IMPORTANT 与 WARNING 同为 warning（琥珀）色，
 * CAUTION 独占 error（红）色，五类标记的可见区分见文档映射表。
 */
const ALERT_TYPES: Record<string, { type: string; defaultTitle: string }> = {
  NOTE: { type: 'info', defaultTitle: 'Note' },
  TIP: { type: 'success', defaultTitle: 'Tip' },
  IMPORTANT: { type: 'warning', defaultTitle: 'Important' },
  WARNING: { type: 'warning', defaultTitle: 'Warning' },
  CAUTION: { type: 'error', defaultTitle: 'Caution' },
}

/** GitHub 式提示块首行标记：`[!TYPE]` 后可接同行的自定义标题（空格分隔）。 */
const ALERT_MARKER_RE = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:[ \t]+([^\n]*))?(?:\r?\n|$)/i

/** 任务列表前缀：`[x]` / `[X]` 已完成，`[ ]` 未完成（后接至少一个空白）。 */
const TASK_PREFIX_RE = /^\[([ xX])\][ \t]+/

/** 标题行尾自定义锚点后缀：`{#custom-id}`（只认行尾形态，行中花括号内容不受影响）。 */
const HEADING_CUSTOM_ID_RE = /\s*\{#([^}]*)\}$/

/** 容器开标记：≤3 空格缩进 + `:{3,}` + 空白 + 容器名（字母开头可含连字符）+ 可选标题。 */
const CONTAINER_OPEN_RE = /^(:{3,})[ \t]+([A-Za-z][A-Za-z-]*)(?:[ \t]+(.*?))?[ \t]*$/

/** 容器闭标记：≤3 空格缩进 + 仅冒号（无名称无标题；数量在匹配处另行比较）。 */
const CONTAINER_CLOSE_RE = /^(:{3,})[ \t]*$/

/** 代码围栏开行：捕获缩进与标记串（≥3 个反引号或波浪号）。 */
const FENCE_OPEN_RE = /^([ \t]*)(`{3,}|~{3,})/

/** 代码组面板标签：fence info 末尾的 `[标签]`（要求前方是空白或 info 为空）。 */
const FENCE_TAB_LABEL_RE = /(?:^|\s)\[([^\]]+)\]$/

/**
 * 从 fence info 里剥离末尾的 `[标签]`（代码组面板用）：
 * 有非空标签 → 返回剥除后的 info 与标签；否则 info 原样、标签 null。
 */
function splitFenceTabLabel(info: string): { info: string; label: string | null } {
  const trimmed = info.replace(/[ \t]+$/, '')
  const match = FENCE_TAB_LABEL_RE.exec(trimmed)
  if (!match) return { info, label: null }
  const label = match[1].trim()
  if (label === '') return { info, label: null }
  return { info: trimmed.slice(0, match.index).trimEnd(), label }
}

/** 行文本（按 block 状态的行标记切原始源文）。 */
function rawLineOf(state: StateBlock, line: number): string {
  return state.src.slice(state.bMarks[line], state.eMarks[line])
}

/** fence info 的规范化语言名（LANG_ALIAS 映射后的第一词；空回落 'text'）。 */
function normalizedLangLabel(info: string): string {
  const langRaw = info.trim().split(/\s+/)[0]?.toLowerCase() ?? ''
  return (LANG_ALIAS[langRaw] ?? langRaw) || 'text'
}

/** 剥掉行首 ≤3 个空白（缩进 >3 的容器标记视为代码块内容，不识别）。 */
function stripUpToThreeSpaces(line: string): string {
  return line.replace(/^[ \t]{0,3}/, '')
}

/**
 * 旧容器预处理器（字符串行替换）：**已废弃**，`MarkdownPipeline` 内部已改用
 * 标准 markdown-it block 容器插件（token 流，代码围栏内的 `:::` 原样保留）。
 * 导出名保留供既有消费方过渡；新代码请勿使用。
 *
 * @deprecated 由管线内置的 `oas_container` block 规则取代。
 */
export function transformContainers(md: string): string {
  const lines = md.split(/\r?\n/)
  const out: string[] = []
  /** 已开容器栈（栈顶 = 最内层；值为对应自定义元素标签）。 */
  const stack: string[] = []
  for (const line of lines) {
    const open: RegExpMatchArray | null = line.match(/^(:{3,})\s*([A-Za-z]+)(?:[ \t]+(.+?))?\s*$/)
    if (open) {
      const container: { tag: string; open: (title: string) => string } | undefined =
        CONTAINERS[open[2]!.toLowerCase()]
      if (container) {
        stack.push(container.tag)
        out.push('', `<${container.tag}${container.open((open[3] ?? '').trim())}>`, '')
        continue
      }
      // 未知名容器：按普通文本保留（可能只是正文里的字面冒号记号）
      out.push(line)
      continue
    }
    if (/^:{3,}\s*$/.test(line) && stack.length > 0) {
      out.push('', `</${stack.pop()!}>`, '')
      continue
    }
    out.push(line)
  }
  // 未闭合容器：文末按开闭逆序补闭合（优雅降级，不让未闭合标签吞掉后续文档）
  while (stack.length > 0) {
    out.push('', `</${stack.pop()!}>`, '')
  }
  return out.join('\n')
}

/**
 * 容器 block 规则（标准 block ruler 算法，精简原创实现）：
 * 开标记行（≤3 空格缩进 + `:{3,}` + 空白 + 已知容器名 + 可选标题）后，
 * 从下一行向后扫描匹配的闭标记（冒号数 ≥ 开标记；**跳过代码围栏段**——
 * 围栏内部的 `:::` 属于代码内容，绝不当作容器标记），命中后取内部行区间
 * 交回 markdown-it 默认 block 解析器解析（列表 / 围栏 / 嵌套容器全部原生
 * 支持），再收 `oas_container_close`。到块尾仍无闭标记时内部区间取到父块
 * 结束，优雅闭合；未知名容器与孤立的闭标记行 `return false` 按普通文本保留。
 */
function containerBlockRule(
  state: StateBlock,
  startLine: number,
  endLine: number,
  silent: boolean,
): boolean {
  const lineTrimmed = stripUpToThreeSpaces(rawLineOf(state, startLine))
  // 纯冒号闭标记行：作为 paragraph 终止器（silent=true）返回 true 让前一段落干净断开，
  // 避免无空行时「正文\n:::」把 ::: 吞成段落内懒续文本；正常块模式（silent=false）返回 false 按普通文本独立渲染
  if (CONTAINER_CLOSE_RE.test(lineTrimmed)) return silent
  const openMatch = CONTAINER_OPEN_RE.exec(lineTrimmed)
  if (!openMatch) return false
  const colonCount = openMatch[1]!.length
  const name = openMatch[2]!.toLowerCase()
  const isKnown = name in CONTAINERS || name === CODE_GROUP_CONTAINER
  if (!isKnown) return false
  const title = (openMatch[3] ?? '').trim()
  if (silent) return true

  // 递归深度封顶（防栈溢出）：嵌套计数挂在单次 render 独享的 state.env 上，
  // 达到 maxNesting 时本容器按普通文本降级（`:::` 字面量保留在段落里，
  // 优雅降级不抛错、不吞内容）
  const env = state.env as Record<string, unknown>
  const depth =
    typeof env[CONTAINER_DEPTH_ENV_KEY] === 'number'
      ? (env[CONTAINER_DEPTH_ENV_KEY] as number)
      : 0
  const maxNesting =
    typeof state.md.options.maxNesting === 'number' && state.md.options.maxNesting > 0
      ? state.md.options.maxNesting
      : 100
  if (depth >= maxNesting) return false

  // 栈式扫描闭标记（跳过代码围栏段）：开栈记录各级冒号数，嵌套开容器入栈、
  // 裸闭标记先闭最内层（冒号数 ≥ 栈顶开冒号数才匹配），栈清空那一行才是外层闭标记——
  // 因此「外层 3 冒号 + 内层 3 冒号」同栈嵌套与「外层更多冒号」两种写法都原生支持。
  const stack: number[] = [colonCount]
  let closeLine = -1
  for (let line = startLine + 1; line < endLine; line++) {
    const raw = rawLineOf(state, line)
    const fence = FENCE_OPEN_RE.exec(raw)
    if (fence && fence[1]!.length < 4) {
      const markerChar = fence[2]![0]!
      const markerLen = fence[2]!.length
      const fenceChar = markerChar === '~' ? '~' : String.fromCharCode(96)
      const fenceCloseRe = new RegExp('^[ \\t]{0,3}' + fenceChar + '{' + markerLen + ',}[ \\t]*$')
      line++
      while (line < endLine && !fenceCloseRe.test(rawLineOf(state, line))) line++
      continue
    }
    const lineText = stripUpToThreeSpaces(raw)
    const innerOpen = CONTAINER_OPEN_RE.exec(lineText)
    if (innerOpen) {
      const innerName = innerOpen[2]!.toLowerCase()
      if (innerName in CONTAINERS || innerName === CODE_GROUP_CONTAINER) {
        stack.push(innerOpen[1]!.length)
        continue
      }
    }
    const closeMatch = CONTAINER_CLOSE_RE.exec(lineText)
    if (closeMatch && closeMatch[1]!.length >= stack[stack.length - 1]!) {
      stack.pop()
      if (stack.length === 0) {
        closeLine = line
        break
      }
    }
  }

  const innerEnd = closeLine === -1 ? endLine : closeLine
  const open = state.push('oas_container_open', '', 1)
  open.block = true
  open.markup = ':'.repeat(colonCount)
  open.meta = { name, title }
  open.map = [startLine, innerEnd + 1]
  // 内部行区间交给默认 block 解析器（子 tokens 追加到当前 token 流），嵌套容器随递归生效。
  // 子块 level 由 block.parse 独立计数保留容器内段落标签；递归深度通过 env 计数受
  // maxNesting 封顶防栈溢出（进入 +1，finally 恢复，兄弟分支互不串扰）
  env[CONTAINER_DEPTH_ENV_KEY] = depth + 1
  try {
    state.md.block.parse(state.getLines(startLine + 1, innerEnd, 0, true), state.md, state.env, state.tokens)
  } finally {
    env[CONTAINER_DEPTH_ENV_KEY] = depth
  }
  const close = state.push('oas_container_close', '', -1)
  close.block = true
  close.markup = ':'.repeat(colonCount)
  close.meta = { name, title }
  state.line = innerEnd + 1
  return true
}

/** 扫描内容源里的代码围栏语言集合（建高亮器前调用）。 */
export function collectLanguages(sources: string[]): string[] {
  const found = new Set<string>()
  for (const source of sources) {
    for (const match of source.matchAll(/^[ \t]*(```|~~~)[ \t]*([\w+-]+)/gm)) {
      const raw = match[2].toLowerCase()
      found.add(LANG_ALIAS[raw] ?? raw)
    }
  }
  return [...found]
}

/** 创建构建期高亮器：双主题、按需语言集合。 */
export async function createHighlighterFor(langs: string[]): Promise<ShikiHighlighter> {
  const requested = langs.filter((lang) => lang === 'text' || lang in bundledLanguages)
  return createHighlighter({
    themes: ['github-light', 'github-dark'],
    langs: requested.length > 0 ? requested : ['text'],
  })
}

/* ── 代码块增强：围栏 meta / 注释标记 → 行级类名 ──────────────────
 *
 * meta 语法（写在语言名后面，空格分隔）：
 *   ```ts {1,3-5}          → 行高亮（transformerMetaHighlight）
 *   ```ts focus={2,4-5}    → 行聚焦（transformerMetaFocus，聚焦行加底色标注）
 *   ```ts add={1} remove={3} → 按行号标增 / 删（transformerMetaDiff）
 *   ```ts diff             → 行首 `+` / `-` 标增 / 删（下方自写 transformer）
 *   ```ts line-numbers     → 行号（容器类 + CSS counter，纯 CSS 实现）
 * 注释标记语法（跟在行尾注释里）：
 *   // [!code highlight] / // [!code focus] / // [!code ++] / // [!code --]
 */

/** 无状态 notation / meta transformer（所有围栏共用一份实例）。 */
const FENCE_TRANSFORMERS: ShikiTransformer[] = [
  transformerMetaHighlight(),
  transformerMetaFocus(),
  transformerMetaDiff(),
  transformerNotationDiff({ matchAlgorithm: 'v3' }),
  transformerNotationHighlight({ matchAlgorithm: 'v3' }),
  transformerNotationFocus({ matchAlgorithm: 'v3' }),
]

/**
 * meta `diff`（或语言本身是 diff）专用：行首以 `+` / `-` 开头的行
 * 分别加 `diff add` / `diff remove` 底色类，内容原样保留不裁剪。
 */
function leadingDiffTransformer(code: string): ShikiTransformer {
  const added = new Set<number>()
  const removed = new Set<number>()
  for (const [index, line] of code.split('\n').entries()) {
    const trimmed = line.trimStart()
    if (trimmed.startsWith('+')) added.add(index + 1)
    else if (trimmed.startsWith('-')) removed.add(index + 1)
  }
  return {
    name: 'oaspress:leading-diff',
    line(node, lineNumber) {
      if (added.has(lineNumber)) this.addClassToHast(node, 'diff add')
      else if (removed.has(lineNumber)) this.addClassToHast(node, 'diff remove')
      return node
    },
    pre(node) {
      if (added.size > 0 || removed.size > 0) this.addClassToHast(node, 'has-diff')
      return node
    },
  }
}

/** 围栏 meta token（如 `diff` / `line-numbers`）：以空白分隔的独立单词。 */
function hasMetaToken(meta: string, token: string): boolean {
  return new RegExp(`(?:^|\\s)${token}(?:\\s|$)`).test(meta)
}

/**
 * 折叠 Shiki 行 span 之间的换行文本节点：站点 CSS 把 `.line` 提升为
 * block 盒（行高亮 / 行号需要整行宽的盒子），保留换行文本节点会产生
 * 匿名盒导致行距翻倍，先在构建期折叠掉。
 */
function collapseLineBreaks(html: string): string {
  return html.replace(/>\n<span class="line/g, '><span class="line')
}

/* ── 双主题代码对比度门禁：低对比度 token 色构建期自动加深 / 提亮 ──────────
 *
 * Shiki 主题（github-light / github-dark）里个别 token 色（如参数橙 / 注释灰）
 * 对代码区背景达不到 WCAG AA（4.5:1），行高亮 / diff 底色会进一步压低对比度。
 * 代码块颜色以每 span 内联 CSS 变量（--shiki-light / --shiki-dark）输出，
 * 在构建期直接修正这些值：light 主题色向黑混合加深、dark 主题色向白混合提亮，
 * 直到对各自主题背景达到目标对比度。目标取 5.6（高于 AA 基线），与站点侧的
 * 半透明 diff 底色（25% 叠加）和行高亮 / 行聚焦底色（--oas-color-bg-hover）
 * 组合后，全部 token 在两种底色上都保有余量。
 */

/** 双主题 token 色的对比度目标（对主题背景，AA 基线 4.5 + 行高亮 / diff 底色余量）。 */
const CODE_CONTRAST_TARGET = 5.6

/** 解析 #rgb / #rrggbb（含 #rrggbbaa）→ [r, g, b]（0-255，丢弃 alpha）。 */
function parseHexColor(hex: string): [number, number, number] | null {
  const raw = hex.slice(1)
  const short = raw.length === 3 || raw.length === 4
  if (!/^[0-9a-fA-F]+$/.test(raw) || ![3, 4, 6, 8].includes(raw.length)) return null
  const channel = (part: string): number => Number.parseInt(short ? part + part : part.slice(0, 2), 16)
  return [channel(raw.slice(0, short ? 1 : 2)), channel(raw.slice(short ? 1 : 2, short ? 2 : 4)), channel(raw.slice(short ? 2 : 4, short ? 3 : 6))]
}

/** WCAG 2.x 相对亮度（sRGB 通道线性化后加权）。 */
function relativeLuminance([r, g, b]: [number, number, number]): number {
  const lin = (value: number): number => {
    const c = value / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

/** 对比度（亮 / 暗背景通用比值 ≥ 1）。 */
function contrastRatio(fg: [number, number, number], bg: [number, number, number]): number {
  const l1 = relativeLuminance(fg)
  const l2 = relativeLuminance(bg)
  const [hi, lo] = l1 >= l2 ? [l1, l2] : [l2, l1]
  return (hi + 0.05) / (lo + 0.05)
}

/** sRGB → hex（小写 6 位）。 */
function toHex([r, g, b]: [number, number, number]): string {
  const part = (value: number): string => Math.round(value).toString(16).padStart(2, '0')
  return `#${part(r)}${part(g)}${part(b)}`
}

/**
 * 调整前景色直到对 bg 达到 targetRatio：
 * 'darken'（浅色主题）向黑混合，'lighten'（深色主题）向白混合。
 * 已达标返回原值；达标不了（极端色）返回调整极限（尽力而为）。
 */
function raiseContrast(
  fg: [number, number, number],
  bg: [number, number, number],
  target: number,
  mode: 'darken' | 'lighten',
): [number, number, number] {
  if (contrastRatio(fg, bg) >= target) return fg
  let best = fg
  for (let mix = 0.02; mix <= 0.9; mix += 0.02) {
    const candidate = fg.map((channel) =>
      mode === 'darken' ? channel * (1 - mix) : channel + (255 - channel) * mix,
    ) as [number, number, number]
    best = candidate
    if (contrastRatio(candidate, bg) >= target) break
  }
  return best
}

/** 从生成的 HTML 里取双主题背景色变量值（缺省回落 github 双主题默认值）。 */
function themeBgFromHtml(html: string, key: '--shiki-light-bg' | '--shiki-dark-bg'): [number, number, number] {
  const fallback = key === '--shiki-light-bg' ? '#ffffff' : '#24292e'
  return parseHexColor(html.match(new RegExp(`${key}:(#[0-9a-fA-F]{3,8})`))?.[1] ?? fallback) ?? [0, 0, 0]
}

/**
 * 修正双主题代码 HTML 的 token 色：--shiki-light / --shiki-dark（不含 -bg 后缀）
 * 逐个对各自主题背景校验并加深 / 提亮。颜色值只出现在内联 style 属性里，
 * 字符串级替换安全且不影响 class / 结构。
 */
function fixDualThemeContrast(html: string, target: number = CODE_CONTRAST_TARGET): string {
  const bgLight = themeBgFromHtml(html, '--shiki-light-bg')
  const bgDark = themeBgFromHtml(html, '--shiki-dark-bg')
  return html.replace(/--shiki-(light|dark):(#[0-9a-fA-F]{3,8})/g, (match, theme: string, hex: string) => {
    const fg = parseHexColor(hex)
    if (!fg) return match
    const fixed =
      theme === 'light'
        ? raiseContrast(fg, bgLight, target, 'darken')
        : raiseContrast(fg, bgDark, target, 'lighten')
    return fixed === fg ? match : `--shiki-${theme}:${toHex(fixed)}`
  })
}

/** 渲染代码块容器外壳：顶部条（语言名 + 复制按钮）+ 代码区。 */
function renderCodeBlockContainer(
  lang: string,
  inner: string,
  lineNumbers: boolean,
  strings: UiStrings,
): string {
  const classes = lineNumbers ? 'docs-code line-numbers' : 'docs-code'
  return (
    `<div class="docs-code-block" data-lang="${escapeHtml(lang)}">` +
    `<div class="docs-code-header">` +
    `<span class="docs-code-lang">${escapeHtml(lang)}</span>` +
    `<button type="button" class="docs-code-copy" aria-label="${escapeHtml(strings.copyCodeLabel)}">${escapeHtml(strings.copy)}</button>` +
    `</div>` +
    `<div class="${classes}">${inner}</div>` +
    `</div>`
  )
}

interface HeadingTokenState {
  tokens: Array<{
    type: string
    tag?: string
    attrSet?: (name: string, value: string) => void
    children?: Array<{ type: string; content: string }> | null
  }>
}

/** 从 inline token 里取纯文本（text / code_inline，其余取软换行空格）。 */
function inlinePlainText(children: Token[] | null | undefined): string {
  const parts: string[] = []
  for (const child of children ?? []) {
    if (child.type === 'text' || child.type === 'code_inline') parts.push(child.content)
    else if (child.type === 'softbreak') parts.push(' ')
  }
  return parts.join('').trim()
}

/** markdown 渲染管线。 */
export class MarkdownPipeline {
  private readonly md: MarkdownItInstance
  private readonly knownLangs: Set<string>
  private headings: Heading[] = []
  private firstH1: string | null = null
  /** 当前渲染页的界面文案（代码块复制按钮等），随 render(locale) 更新。 */
  private strings: UiStrings = uiStrings('en')
  /** 代码组 value 的实例级递增段号（每次 render 重置，页内 id 如 cg-1-0 / cg-1-1）。 */
  private codeGroupSeq = 0

  constructor(
    private readonly highlighter: ShikiHighlighter,
    private readonly siteConfig: DocsConfig,
  ) {
    this.knownLangs = new Set(['text'])
    for (const lang of highlighter.getLoadedLanguages()) {
      this.knownLangs.add(lang)
    }
    const markdownOptions = this.siteConfig.markdown?.options
    this.md = new MarkdownIt({
      html: markdownOptions?.html ?? true,
      linkify: markdownOptions?.linkify ?? true,
    })
    // 表格外包一层可横向滚动且可键盘聚焦的容器：窄屏宽表格不撑破页面，
    // 键盘用户可 Tab 聚焦后用方向键滚动（满足 scrollable-region-focusable，Safari 亦可键盘滚动）。
    // 外层为普通 div（不加 role=region，避免多表格产生重复 landmark 标签问题）。
    const renderTableOpen = this.md.renderer.rules.table_open
    const renderTableClose = this.md.renderer.rules.table_close
    this.md.renderer.rules.table_open = (tokens, idx, options, _env, self) => {
      const inner = renderTableOpen
        ? renderTableOpen(tokens, idx, options, _env, self)
        : self.renderToken(tokens, idx, options)
      return `<div class="docs-table-scroll" tabindex="0">\n${inner}`
    }
    this.md.renderer.rules.table_close = (tokens, idx, options, _env, self) => {
      const inner = renderTableClose
        ? renderTableClose(tokens, idx, options, _env, self)
        : self.renderToken(tokens, idx, options)
      return `${inner}</div>\n`
    }
    // `:::` 容器走标准 block 容器插件（token 流；代码围栏内的 ::: 原样保留）。
    // 挂到 fence 之前：paragraph 规则在链尾会先吞掉 ::: 行，链末 push 不生效
    this.md.block.ruler.before('fence', 'oas_container', containerBlockRule, {
      alt: ['paragraph', 'reference', 'blockquote'],
    })
    // 容器开闭 token → 对应自定义元素标签（映射与历史版本完全一致）
    this.md.renderer.rules.oas_container_open = (tokens: Token[], idx: number) => {
      const token = tokens[idx]!
      const container = CONTAINERS[String(token.meta?.name ?? '')]
      if (!container) return ''
      return `<${container.tag}${container.open(String(token.meta?.title ?? ''))}>\n`
    }
    this.md.renderer.rules.oas_container_close = (tokens: Token[], idx: number) => {
      const container = CONTAINERS[String(tokens[idx]!.meta?.name ?? '')]
      if (!container) return ''
      return `</${container.tag}>\n`
    }
    // 代码组（::: code-group 内的代码围栏 → oas-tabs 面板）token 重写与渲染
    this.md.core.ruler.push('oaspress_code_group', (state: StateCore) => {
      this.rewriteCodeGroups(state)
    })
    this.md.renderer.rules.oas_code_group_open = (tokens: Token[], idx: number) => {
      const active = tokens[idx]!.meta?.active
      return typeof active === 'string' && active !== ''
        ? `<oas-tabs class="docs-code-group" active="${escapeHtml(active)}">\n`
        : '<oas-tabs class="docs-code-group">\n'
    }
    this.md.renderer.rules.oas_code_group_close = () => '</oas-tabs>\n'
    this.md.renderer.rules.oas_code_panel_open = (tokens: Token[], idx: number) => {
      const token = tokens[idx]!
      return (
        `<oas-tab-panel label="${escapeHtml(String(token.meta?.label ?? ''))}"` +
        ` value="${escapeHtml(String(token.meta?.value ?? ''))}">\n`
      )
    }
    this.md.renderer.rules.oas_code_panel_close = () => '</oas-tab-panel>\n'
    // GitHub 式提示块（> [!NOTE] 等）与任务列表（- [x]）token 重写
    this.md.core.ruler.push('oaspress_alerts', (state: StateCore) => {
      this.rewriteAlerts(state)
    })
    this.md.core.ruler.push('oaspress_task_lists', (state: StateCore) => {
      this.rewriteTaskLists(state)
    })
    this.md.core.ruler.push('oaspress_heading_anchor', (state: StateCore) => {
      this.collectHeadings(state)
    })
    // 表头单元格统一补 scope="col"（简单表格读屏列语义增强）：已有 scope 属性
    // 不覆盖；block token 流为扁平结构，列表 / 容器 / 引用内的嵌套表格一并覆盖
    this.md.core.ruler.push('oaspress_table_th_scope', (state: StateCore) => {
      for (const token of state.tokens) {
        if (token.type === 'th_open' && token.attrGet('scope') === null) {
          token.attrSet('scope', 'col')
        }
      }
    })
    this.md.renderer.rules.fence = (tokens: Token[], idx: number) => this.renderFence(tokens[idx])
    // markdown 正文里的站内根绝对链接与图片 src 自动补子路径部署前缀（config.base）：
    // 只改写以 / 开头且不以 // 开头的 href / src——外链 https(s):、协议相对 //、
    // #hash 锚点、相对路径 ./x / x、mailto: / tel: 一律原样（相对链接交由浏览器按
    // 当前页 URL 解析，天然落在 base 挂载点下）；withBase 幂等，已带前缀不双加。
    // 自定义 .html 页不经过本管线，站内引用由作者自行带前缀或用相对路径。
    // 本包装安装于内置规则之后、markdown.config 用户钩子之前——用户钩子若覆盖
    // link_open / image 属自行接管渲染（与覆写其它内置规则同一约定）。
    const siteBasePrefix = this.siteConfig.base
    if (siteBasePrefix !== undefined) {
      const renderLinkOpen = this.md.renderer.rules.link_open
      this.md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
        const href = tokens[idx]!.attrGet('href')
        if (typeof href === 'string' && href.startsWith('/') && !href.startsWith('//')) {
          tokens[idx]!.attrSet('href', withBase(siteBasePrefix, href))
        }
        return renderLinkOpen
          ? renderLinkOpen(tokens, idx, options, env, self)
          : self.renderToken(tokens, idx, options)
      }
      const renderImage = this.md.renderer.rules.image
      this.md.renderer.rules.image = (tokens, idx, options, env, self) => {
        const src = tokens[idx]!.attrGet('src')
        if (typeof src === 'string' && src.startsWith('/') && !src.startsWith('//')) {
          tokens[idx]!.attrSet('src', withBase(siteBasePrefix, src))
        }
        return renderImage
          ? renderImage(tokens, idx, options, env, self)
          : self.renderToken(tokens, idx, options)
      }
    }
    // 脚注语法（markdown-it-footnote；默认输出结构 + 基线样式排版）
    this.md.use(footnotePlugin)
    // 用户 markdown-it 钩子最后执行：框架内置规则全部就位后，覆写与扩展才不被动覆盖
    this.siteConfig.markdown?.config?.(this.md)
    // 插件的 markdownIt 扩展在站点 markdown.config 之后按数组序执行（契约见
    // OaspressPlugin）：插件的覆写生效在用户配置之后；插件给 state.env 置标的
    // 键随 render(src, env) 的 env 对象存活到渲染后，供 pageHead 按需注入 head
    for (const plugin of this.siteConfig.plugins ?? []) {
      plugin.markdownIt?.(this.md)
    }
  }

  /**
   * 剥除标题行尾 `{#custom-id}` 自定义锚点后缀并按剩余内容重建 inline
   * children，返回自定义 id。只认「行尾」形态——行中花括号内容一律不受影响；
   * 剥壳后 id 为空（如 `{#}`）或无该后缀时原样不动并返回 null（标题行为零
   * 变化）。id trim 后原样使用（不做 slugify，中文 id 等保持原样），页内冲突
   * 由统一分配表按既有语义追加 `-1` / `-2`。
   */
  private stripHeadingCustomId(state: StateCore, inline: Token | null | undefined): string | null {
    if (inline?.type !== 'inline') return null
    const match = HEADING_CUSTOM_ID_RE.exec(inline.content)
    if (!match) return null
    const id = match[1]!.trim()
    if (id === '') return null
    inline.content = inline.content.slice(0, match.index)
    inline.children = []
    state.md.inline.parse(inline.content, state.md, state.env, inline.children)
    return id
  }

  /** 标题加 id 锚点、h2/h3 追加可点击锚点链接并收集目录。 */
  private collectHeadings(state: StateCore): void {
    // 页内 slug 统一分配：自动 slug（slugify 语义，空回落 'section'）与自定义
    // 锚点 id（原样使用）共用同一计数表，互相同步去重；重名追加 `-1` / `-2`
    // （与 SlugAllocator 既有去重语义一致）
    const counts = new Map<string, number>()
    const allocate = (base: string): string => {
      const seen = counts.get(base) ?? 0
      counts.set(base, seen + 1)
      return seen === 0 ? base : `${base}-${seen}`
    }
    const headings: Heading[] = []
    for (let i = 0; i < state.tokens.length; i++) {
      const token = state.tokens[i]
      if (token.type !== 'heading_open' || !token.tag) continue
      const level = Number(token.tag.slice(1))
      const inline = state.tokens[i + 1]
      // 行尾 {#custom-id} 自定义锚点：先剥壳（重建 children）再取纯文本
      const customId = this.stripHeadingCustomId(state, inline)
      const text = inlinePlainText(inline?.children)
      // 空文本且无自定义 id 的标题维持原状（不分配 id、不进目录）
      if (text === '' && customId === null) continue
      if (level === 1 && this.firstH1 === null && text !== '') this.firstH1 = text
      const slug = customId !== null ? allocate(customId) : allocate(slugify(text) || 'section')
      token.attrSet('id', slug)
      if ((level === 2 || level === 3) && text !== '') {
        headings.push({ level, text, slug })
        // 标题锚点链接：追加到标题 inline children 末尾（渲染器原样输出）。
        // aria 文案走当前页 locale 词表；data-pagefind-ignore 防止「#」污染
        // 搜索摘要；纯 hash 链接由浏览器原生定位，客户端路由不拦截。
        if (inline?.children) {
          const anchor = new state.Token('html_inline', '', 0)
          anchor.content =
            `<a class="docs-heading-anchor" href="#${slug}"` +
            ` aria-label="${escapeHtml(this.strings.headingAnchorLabel)}" data-pagefind-ignore>` +
            `<span aria-hidden="true">#</span></a>`
          inline.children.push(anchor)
        }
      }
    }
    this.headings = headings
  }

  /**
   * 代码组重写：把 `::: code-group` 容器 token 区间改写为
   * `oas_code_group_open` + 逐个 `oas_code_panel_open`/fence/`oas_code_panel_close`
   * + `oas_code_group_close`。面板标签取 fence info 末尾的 `[标签]`（剥除后
   * 不再传给 Shiki meta），无标签回退规范化语言名；value 用实例级递增段号
   * `cg-<n>-<i>` 保证页内唯一，`active` 指向第一个面板。组内非围栏 token 丢弃
   * （文档约定 code-group 内只放代码围栏）；整组无围栏时整体移除不留空组。
   */
  private rewriteCodeGroups(state: StateCore): void {
    const tokens = state.tokens
    for (let i = 0; i < tokens.length; i++) {
      const open = tokens[i]
      if (!open || open.type !== 'oas_container_open' || open.meta?.name !== CODE_GROUP_CONTAINER) {
        continue
      }
      // 配对本容器的 close token（区间内若出现嵌套容器按深度计数跳过）
      let depth = 1
      let closeIdx = -1
      for (let j = i + 1; j < tokens.length; j++) {
        const token = tokens[j]
        if (!token) continue
        if (token.type === 'oas_container_open') depth++
        else if (token.type === 'oas_container_close') {
          depth--
          if (depth === 0) {
            closeIdx = j
            break
          }
        }
      }
      if (closeIdx === -1) continue
      const seq = this.codeGroupSeq + 1
      const rewritten: Token[] = []
      let activeValue: string | null = null
      let panelIndex = 0
      for (let k = i + 1; k < closeIdx; k++) {
        const fence = tokens[k]
        if (!fence || fence.type !== 'fence') continue
        const { info, label } = splitFenceTabLabel(fence.info)
        const value = `cg-${seq}-${panelIndex}`
        if (activeValue === null) activeValue = value
        const panelOpen = new state.Token('oas_code_panel_open', '', 1)
        panelOpen.block = true
        panelOpen.meta = { label: label ?? normalizedLangLabel(fence.info), value }
        const panelClose = new state.Token('oas_code_panel_close', '', -1)
        panelClose.block = true
        rewritten.push(panelOpen)
        fence.info = info
        rewritten.push(fence)
        rewritten.push(panelClose)
        panelIndex++
      }
      if (panelIndex === 0) {
        // 空代码组：整组移除（组内本就只有会被忽略的非围栏内容）
        tokens.splice(i, closeIdx - i + 1)
        i--
        continue
      }
      this.codeGroupSeq++
      const groupOpen = new state.Token('oas_code_group_open', '', 1)
      groupOpen.block = true
      groupOpen.meta = { active: activeValue }
      const groupClose = new state.Token('oas_code_group_close', '', -1)
      groupClose.block = true
      tokens.splice(i, closeIdx - i + 1, groupOpen, ...rewritten, groupClose)
      i += rewritten.length + 1
    }
  }

  /**
   * GitHub 式提示块重写：顶层 token 流中的 `blockquote_open`…`blockquote_close`
   * 若首段 inline 内容以 `[!TYPE]` 标记开头（大小写不敏感），把这对 token 改为
   * `oas_alert_open` / `oas_alert_close`（渲染 `<oas-alert type title>`），首行标记
   * 从正文剥除（同行剩余文本为自定义标题，缺省用各类型默认标题）并按剩余内容
   * 重建 inline children；首行后无正文时移除空段落。不匹配标记的普通引用保持
   * 原生 `<blockquote>` 不变。
   */
  private rewriteAlerts(state: StateCore): void {
    const tokens = state.tokens
    for (let i = 0; i < tokens.length; i++) {
      const open = tokens[i]
      if (!open || open.type !== 'blockquote_open') continue
      let depth = 1
      let closeIdx = -1
      for (let j = i + 1; j < tokens.length; j++) {
        const token = tokens[j]
        if (!token) continue
        if (token.type === 'blockquote_open') depth++
        else if (token.type === 'blockquote_close') {
          depth--
          if (depth === 0) {
            closeIdx = j
            break
          }
        }
      }
      if (closeIdx === -1) continue
      const paraOpen = tokens[i + 1]
      const inline = tokens[i + 2]
      if (paraOpen?.type !== 'paragraph_open' || inline?.type !== 'inline') continue
      const match = ALERT_MARKER_RE.exec(inline.content)
      if (!match) continue
      const alert = ALERT_TYPES[match[1]!.toUpperCase()]!
      const title = (match[2] ?? '').trim()
      const rest = inline.content.slice(match[0].length)
      // 先改写 open / close token 对象（引用不受后续 splice 影响）
      open.type = 'oas_alert_open'
      open.tag = 'oas-alert'
      open.attrSet('type', alert.type)
      open.attrSet('title', title !== '' ? title : alert.defaultTitle)
      const close = tokens[closeIdx]!
      close.type = 'oas_alert_close'
      close.tag = 'oas-alert'
      if (rest.trim() === '') {
        // 标记行即整段：移除空段落（paragraph_open / inline / paragraph_close）
        tokens.splice(i + 1, 3)
      } else {
        inline.content = rest
        inline.children = []
        state.md.inline.parse(rest, state.md, state.env, inline.children)
      }
    }
  }

  /**
   * 任务列表重写：`list_item_open` 后首段 inline 内容以 `[x]` / `[ ]` 开头时
   * 剥除前缀并重建 children，在其行首插入禁用 checkbox 的 `html_inline`
   * （带 aria-label 保证读屏可读、tabindex=-1 不进 Tab 序），并给该列表项
   * 与其直接父列表加类（样式由基线 CSS 去圆点对齐）。
   */
  private rewriteTaskLists(state: StateCore): void {
    const tokens = state.tokens
    for (let i = 0; i < tokens.length; i++) {
      const item = tokens[i]
      if (!item || item.type !== 'list_item_open') continue
      const paraOpen = tokens[i + 1]
      const inline = tokens[i + 2]
      if (paraOpen?.type !== 'paragraph_open' || inline?.type !== 'inline') continue
      const match = TASK_PREFIX_RE.exec(inline.content)
      if (!match) continue
      const checked = match[1] !== ' '
      const rest = inline.content.slice(match[0].length)
      inline.content = rest
      inline.children = []
      state.md.inline.parse(rest, state.md, state.env, inline.children)
      const checkbox = new state.Token('html_inline', '', 0)
      checkbox.content =
        `<input type="checkbox" class="docs-task-checkbox" disabled${checked ? ' checked' : ''}` +
        ` aria-label="${escapeHtml(checked ? this.strings.taskCompletedLabel : this.strings.taskIncompleteLabel)}" tabindex="-1">`
      inline.children.unshift(checkbox)
      item.attrJoin('class', 'docs-task-item')
      // 向前找直接父列表 open（bullet / ordered；close 深度计数防跨列表误认）；
      // 多个任务项共享同一父列表，重复加类前先查重
      let depth = 0
      for (let k = i - 1; k >= 0; k--) {
        const token = tokens[k]
        if (!token) continue
        if (token.type === 'bullet_list_close' || token.type === 'ordered_list_close' || token.type === 'list_item_close') {
          depth++
        } else if (token.type === 'bullet_list_open' || token.type === 'ordered_list_open') {
          if (depth === 0) {
            const classes = String(token.attrGet('class') ?? '').split(/\s+/)
            if (!classes.includes('docs-task-list')) token.attrJoin('class', 'docs-task-list')
            break
          }
          depth--
        } else if (token.type === 'list_item_open') {
          if (depth === 0) break
          depth--
        }
      }
    }
  }

  /**
   * 代码块正文 HTML：Shiki 双主题高亮（构建期）+ 对比度修正；未知语言或
   * 高亮失败回退纯文本。普通围栏与代码组面板共用本方法（增强完全一致）。
   */
  private renderCodeInner(lang: string, meta: string, code: string): string {
    const leadingDiff = lang === 'diff' || hasMetaToken(meta, 'diff')
    if (!this.knownLangs.has(lang)) {
      return `<pre class="docs-code-plain"><code>${escapeHtml(code)}</code></pre>`
    }
    try {
      const highlighted = this.highlighter.codeToHtml(code, {
        lang,
        themes: { light: 'github-light', dark: 'github-dark' },
        defaultColor: false,
        meta: { __raw: meta },
        transformers: leadingDiff ? [...FENCE_TRANSFORMERS, leadingDiffTransformer(code)] : FENCE_TRANSFORMERS,
      })
      // 对比度门禁：低对比度 token 色构建期加深 / 提亮（含暗色主题与底色余量）
      return fixDualThemeContrast(collapseLineBreaks(highlighted))
    } catch {
      return `<pre class="docs-code-plain"><code>${escapeHtml(code)}</code></pre>`
    }
  }

  /**
   * 代码围栏 → 容器（语言标签 + 复制按钮）+ Shiki 双主题静态 HTML。
   * meta / 注释标记提供行高亮、行聚焦、diff 标记、行号；未知语言回退纯文本。
   */
  private renderFence(token: { info: string; content: string }): string {
    const parts = token.info.trim().split(/\s+/)
    const langRaw = parts.shift()?.toLowerCase() ?? ''
    const meta = parts.join(' ')
    const lang = (LANG_ALIAS[langRaw] ?? langRaw) || 'text'
    const code = token.content.replace(/\n$/, '')
    const lineNumbers = hasMetaToken(meta, 'line-numbers')
    return renderCodeBlockContainer(lang, this.renderCodeInner(lang, meta, code), lineNumbers, this.strings)
  }

  /** 查询语言是否已加载：先做别名规范化（小写 + LANG_ALIAS 映射；空回落 'text'）再判断。 */
  hasLanguage(lang: string): boolean {
    const raw = lang.trim().toLowerCase()
    const normalized = (LANG_ALIAS[raw] ?? raw) || 'text'
    return this.knownLangs.has(normalized)
  }

  /**
   * 按需补载高亮语言（dev 内容热更新路径）：输入语言名做别名规范化去重后，
   * 只补「尚未加载且为 Shiki 内置语言表内」的语言；单个语法包加载失败仅跳过
   * 该语言（渲染回退纯文本），不影响其余候选。完成后把高亮器实际加载的全部
   * 语言名（含随语法自动带入的关联别名）同步进 knownLangs。返回本次新加载
   * 成功的语言 id——已加载语言重复调用返回 []（幂等，不重复加载）。
   */
  async ensureLanguagesLoaded(languages: readonly string[]): Promise<string[]> {
    const candidates = new Set<BundledLanguage>()
    for (const lang of languages) {
      const raw = lang.trim().toLowerCase()
      const normalized = (LANG_ALIAS[raw] ?? raw) || 'text'
      if (normalized === 'text' || this.knownLangs.has(normalized)) continue
      // in 检查已证明是内置语言表的键，断言仅为类型收窄
      if (normalized in bundledLanguages) candidates.add(normalized as BundledLanguage)
    }
    if (candidates.size === 0) return []
    const loadedBefore = new Set(this.highlighter.getLoadedLanguages())
    const added: string[] = []
    for (const lang of candidates) {
      try {
        await this.highlighter.loadLanguage(lang)
        // 未抛异常且补载前未加载 → 计入本次实际新补载的语言
        if (!loadedBefore.has(lang) && !added.includes(lang)) added.push(lang)
      } catch {
        // 单个语言语法包加载失败：跳过该语言（渲染回退纯文本），不阻塞其余候选
      }
    }
    // 同步高亮器实际语言表（含自动带入的关联别名，如 ruby → rb）
    for (const lang of this.highlighter.getLoadedLanguages()) {
      this.knownLangs.add(lang)
    }
    return added
  }

  /**
   * 渲染一个 markdown 页面（locale 决定描述回退与界面文案；locale.ui 覆写生效）。
   * `env` 为本次渲染独享的对象（框架按页创建并传入）：贯穿 markdown-it 全部
   * core rules（插件可在其中置标），渲染后仍由调用方持有，供 plugins[].pageHead
   * 按页收集 head；缺省自建空 env（历史调用方行为不变）。
   */
  render(source: string, route: string, locale?: ResolvedLocale, env: Record<string, unknown> = {}): RenderedPage {
    const { data, body } = parseFrontmatter(source)
    this.firstH1 = null
    this.codeGroupSeq = 0
    this.strings = locale
      ? effectiveUiStrings(locale)
      : uiStrings(this.siteConfig.lang ?? '')
    const { md, demos } = extractDemoBlocks(body)
    const html = this.md.render(md, env)
    const bodyHtml = restoreDemoBlocks(html, demos)
    const title = data.title ?? this.firstH1 ?? route
    const description = data.description ?? locale?.description ?? this.siteConfig.description ?? ''
    return {
      route,
      title,
      description,
      bodyHtml,
      headings: this.headings,
      // frontmatter 页级元信息原样传递（缺省字段省略，不给 layout 的 config 判断覆盖默认值）
      titleTemplate: data.titleTemplate,
      head: data.head,
      prev: data.prev,
      next: data.next,
      outline: data.outline,
      sidebarVisible: data.sidebar === false ? false : undefined,
      footerVisible: data.footer === false ? false : undefined,
      layout: data.layout,
      hero: data.hero,
      features: data.features,
    }
  }
}

/**
 * 渲染自定义 HTML 页面（content 目录下的 .html 文件）：
 * 可选 frontmatter（title/description），正文原样作为页面内容放进
 * `.docs-content`（不经过 markdown 解析，可写原生元素与 `<script>`）。
 * locale 决定描述回退（locale.description → 站点 description）。
 */
export function renderCustomHtmlPage(
  source: string,
  route: string,
  siteConfig: DocsConfig,
  locale?: ResolvedLocale,
): RenderedPage {
  const { data, body } = parseFrontmatter(source)
  const titleTag = body.match(/<title>([^<]*)<\/title>/i)?.[1]?.trim()
  return {
    route,
    title: data.title ?? titleTag ?? route,
    description: data.description ?? locale?.description ?? siteConfig.description ?? '',
    bodyHtml: body.trim(),
    headings: [],
    // .html 页与 .md 页同权支持 frontmatter 页级元信息字段
    titleTemplate: data.titleTemplate,
    head: data.head,
    prev: data.prev,
    next: data.next,
    outline: data.outline,
    sidebarVisible: data.sidebar === false ? false : undefined,
    footerVisible: data.footer === false ? false : undefined,
    layout: data.layout,
    hero: data.hero,
    features: data.features,
  }
}
