/**
 * markdown 管线：markdown-it + 自写容器插件 + 标题锚点 + Shiki 构建期高亮。
 *
 * 高亮器在管线创建时一次性预加载（扫描全部内容源后建实例），
 * 渲染是同步的；前端不加载 markdown-it / shiki。
 */

import MarkdownIt from 'markdown-it'
import type { MarkdownIt as MarkdownItInstance, StateCore, Token } from 'markdown-it'
import { bundledLanguages, createHighlighter } from 'shiki'
import type { ShikiTransformer } from 'shiki'
import {
  transformerMetaDiff,
  transformerMetaFocus,
  transformerMetaHighlight,
  transformerNotationDiff,
  transformerNotationFocus,
  transformerNotationHighlight,
} from '@shikijs/transformers'
import { extractDemoBlocks, restoreDemoBlocks } from './demo-source.js'
import { SlugAllocator } from './toc.js'
import { uiStrings, effectiveUiStrings, type ResolvedLocale, type UiStrings } from './i18n.js'
import type { DocsConfig, Heading, RenderedPage } from './types.js'

/** createHighlighter 的返回实例类型（不直引内部命名，随版本演进稳定）。 */
export type ShikiHighlighter = Awaited<ReturnType<typeof createHighlighter>>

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

function alertOpen(type: string, title: string): string {
  return ` type="${type}"${title ? ` title="${escapeHtml(title)}"` : ''}`
}

/**
 * 容器预处理：`::: tip 标题`（或更多冒号 `::::`）→ 对应自定义元素开标签，
 * 行首 `:::`（无名称）关闭最内层容器——按栈配对，支持嵌套；容器内 markdown
 * （列表 / 代码块 / 其他容器）正常解析。未闭合容器在文末优雅补闭合；
 * 未知名容器 / 无容器时的孤立 `:::` 按普通文本原样保留。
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

  constructor(
    private readonly highlighter: ShikiHighlighter,
    private readonly siteConfig: DocsConfig,
  ) {
    this.knownLangs = new Set(['text'])
    for (const lang of highlighter.getLoadedLanguages()) {
      this.knownLangs.add(lang)
    }
    this.md = new MarkdownIt({ html: true, linkify: true })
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
    this.md.core.ruler.push('oaspress_heading_anchor', (state: StateCore) => {
      this.collectHeadings(state)
    })
    this.md.renderer.rules.fence = (tokens: Token[], idx: number) => this.renderFence(tokens[idx])
  }

  /** 标题加 id 锚点、h2/h3 追加可点击锚点链接并收集目录。 */
  private collectHeadings(state: StateCore): void {
    const allocator = new SlugAllocator()
    const headings: Heading[] = []
    for (let i = 0; i < state.tokens.length; i++) {
      const token = state.tokens[i]
      if (token.type !== 'heading_open' || !token.tag) continue
      const level = Number(token.tag.slice(1))
      const inline = state.tokens[i + 1]
      const text = inlinePlainText(inline?.children)
      if (!text) continue
      if (level === 1 && this.firstH1 === null) this.firstH1 = text
      const slug = allocator.allocate(text)
      token.attrSet('id', slug)
      if (level === 2 || level === 3) {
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
    const leadingDiff = lang === 'diff' || hasMetaToken(meta, 'diff')
    if (!this.knownLangs.has(lang)) {
      return renderCodeBlockContainer(
        lang,
        `<pre class="docs-code-plain"><code>${escapeHtml(code)}</code></pre>`,
        lineNumbers,
        this.strings,
      )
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
      return renderCodeBlockContainer(lang, fixDualThemeContrast(collapseLineBreaks(highlighted)), lineNumbers, this.strings)
    } catch {
      return renderCodeBlockContainer(
        lang,
        `<pre class="docs-code-plain"><code>${escapeHtml(code)}</code></pre>`,
        lineNumbers,
        this.strings,
      )
    }
  }

  /** 渲染一个 markdown 页面（locale 决定描述回退与界面文案；locale.ui 覆写生效）。 */
  render(source: string, route: string, locale?: ResolvedLocale): RenderedPage {
    const { data, body } = parseFrontmatter(source)
    this.firstH1 = null
    this.strings = locale
      ? effectiveUiStrings(locale)
      : uiStrings(this.siteConfig.lang ?? '')
    const { md, demos } = extractDemoBlocks(body)
    const html = this.md.render(transformContainers(md))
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
