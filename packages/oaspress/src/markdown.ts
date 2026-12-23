/**
 * markdown 管线：markdown-it + 自写容器插件 + 标题锚点 + Shiki 构建期高亮。
 *
 * 高亮器在管线创建时一次性预加载（扫描全部内容源后建实例），
 * 渲染是同步的；前端不加载 markdown-it / shiki。
 */

import MarkdownIt from 'markdown-it'
import type { MarkdownIt as MarkdownItInstance, StateCore, Token } from 'markdown-it'
import { bundledLanguages, createHighlighter } from 'shiki'
import { extractDemoBlocks, restoreDemoBlocks } from './demo-source.js'
import { SlugAllocator } from './toc.js'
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

/** frontmatter（仅 title/description 两个键的极简解析）。 */
export interface Frontmatter {
  title?: string
  description?: string
}

/** 解析并剥离文件头部的 frontmatter。 */
export function parseFrontmatter(source: string): { data: Frontmatter; body: string } {
  const match = source.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)
  if (!match) return { data: {}, body: source }
  const data: Frontmatter = {}
  for (const line of match[1].split(/\r?\n/)) {
    const kv = line.match(/^([A-Za-z][\w-]*)\s*:\s*(.*)$/)
    if (kv) {
      const key = kv[1] as keyof Frontmatter
      if (key === 'title' || key === 'description') {
        data[key] = kv[2].trim().replace(/^["']|["']$/g, '')
      }
    }
  }
  return { data, body: source.slice(match[0].length) }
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
 * 容器预处理：`::: tip 标题` → 对应自定义元素开标签，`:::` → 闭标签。
 * 前后补空行，让容器内 markdown 正常解析（M0 不支持容器嵌套）。
 */
export function transformContainers(md: string): string {
  const lines = md.split(/\r?\n/)
  const out: string[] = []
  let openTag: string | null = null
  let closeTag: string | null = null
  for (const line of lines) {
    const open: RegExpMatchArray | null =
      openTag === null ? line.match(/^:::\s*([A-Za-z]+)(?:[ \t]+(.+?))?\s*$/) : null
    const isClose = openTag !== null && /^:::\s*$/.test(line)
    if (open) {
      const container: { tag: string; open: (title: string) => string } | undefined =
        CONTAINERS[open[1].toLowerCase()]
      if (container) {
        openTag = container.tag
        closeTag = container.tag
        out.push('', `<${container.tag}${container.open((open[2] ?? '').trim())}>`, '')
        continue
      }
    }
    if (isClose && closeTag) {
      out.push('', `</${closeTag}>`, '')
      openTag = null
      closeTag = null
      continue
    }
    out.push(line)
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

  constructor(
    private readonly highlighter: ShikiHighlighter,
    private readonly siteConfig: DocsConfig,
  ) {
    this.knownLangs = new Set(['text'])
    for (const lang of highlighter.getLoadedLanguages()) {
      this.knownLangs.add(lang)
    }
    this.md = new MarkdownIt({ html: true, linkify: true })
    this.md.core.ruler.push('oaspress_heading_anchor', (state: StateCore) => {
      this.collectHeadings(state)
    })
    this.md.renderer.rules.fence = (tokens: Token[], idx: number) => this.renderFence(tokens[idx])
  }

  /** 标题加 id 锚点并收集 h2/h3 目录。 */
  private collectHeadings(state: StateCore): void {
    const allocator = new SlugAllocator()
    const headings: Heading[] = []
    for (let i = 0; i < state.tokens.length; i++) {
      const token = state.tokens[i]
      if (token.type !== 'heading_open' || !token.tag) continue
      const level = Number(token.tag.slice(1))
      const text = inlinePlainText(state.tokens[i + 1]?.children)
      if (!text) continue
      if (level === 1 && this.firstH1 === null) this.firstH1 = text
      const slug = allocator.allocate(text)
      token.attrSet('id', slug)
      if (level === 2 || level === 3) headings.push({ level, text, slug })
    }
    this.headings = headings
  }

  /** 代码围栏 → Shiki 双主题静态 HTML；未知语言回退纯文本。 */
  private renderFence(token: { info: string; content: string }): string {
    const info = token.info.trim().split(/\s+/)[0] ?? ''
    const lang = (LANG_ALIAS[info.toLowerCase()] ?? info.toLowerCase()) || 'text'
    const code = token.content.replace(/\n$/, '')
    if (!this.knownLangs.has(lang)) {
      return `<div class="docs-code"><pre class="docs-code-plain"><code>${escapeHtml(code)}</code></pre></div>`
    }
    try {
      const html = this.highlighter.codeToHtml(code, {
        lang,
        themes: { light: 'github-light', dark: 'github-dark' },
        defaultColor: false,
      })
      return `<div class="docs-code">${html}</div>`
    } catch {
      return `<div class="docs-code"><pre class="docs-code-plain"><code>${escapeHtml(code)}</code></pre></div>`
    }
  }

  /** 渲染一个 markdown 页面。 */
  render(source: string, route: string): RenderedPage {
    const { data, body } = parseFrontmatter(source)
    this.firstH1 = null
    const { md, demos } = extractDemoBlocks(body)
    const html = this.md.render(transformContainers(md))
    const bodyHtml = restoreDemoBlocks(html, demos)
    const title = data.title ?? this.firstH1 ?? route
    const description = data.description ?? this.siteConfig.description ?? ''
    return { route, title, description, bodyHtml, headings: this.headings }
  }
}
