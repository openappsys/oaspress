/**
 * oaspress 官方 D2 插件：`d2()` 工厂返回 `OaspressPlugin` 契约对象，
 * 站点 `oaspress.config.ts` 一行接入：`plugins: [d2()]`。
 *
 * 与 mermaid 插件的本质差异：**构建期 SSR，零客户端 JavaScript**——` ```d2 `
 * 围栏在构建期经 @d2lang/d2（d2 官方 WASM 构建，MPL-2.0，见包内 NOTICE）渲染为
 * 内联 SVG，产物页面没有任何图表运行时；mermaid 是客户端按需渲染。
 *
 * - `markdownIt`：覆写 fence 渲染器——d2 围栏立刻发起异步渲染（worker 串行队列）
 *   并输出空占位 div；其余围栏回落框架内置渲染器（代码高亮）。围栏信息行可写
 *   `alt="替代文本"`（如 ```d2 alt="登录判断流程图"），作为 SVG 无障碍
 *   `<title>`（缺省「图（d2）」；d2 对 `<` `&` 等自动转义）。
 * - `transformHtml`（可 async）：收集本页占位、await 全部渲染、逐个替换——
 *   markdown-it 渲染器规则是同步的，异步 SVG 只能在整页 HTML 组装后回填。
 *   渲染失败（语法错误等）输出 `<pre class="oaspress-d2-error">` 错误块 +
 *   data 属性标记，不抛错、不中断整站构建。
 * - `pageHead`：env 置标为真才注入内联样式（仅含图页面零额外请求）；样式按
 *   站点 `html.dark` class 切换亮/暗 SVG 的显隐——与站点主题开关（mermaid
 *   同款机制）完全同步，`prefers-color-scheme` 之外的站点手动切换也不脱节。
 *
 * 暗色方案：每张图渲染两份（亮色 themeID + 暗色 darkThemeID，各自独立 salt，
 * id 互不冲突），CSS 控制显隐，同一时刻恰有一份进入无障碍树。
 *
 * 接入教程见 https://oaspress.dev/guide/diagrams-math
 */

import { createHash } from 'node:crypto'
import { D2, type CompileOptions } from '@d2lang/d2'
import type { OaspressPlugin } from 'oaspress'

/** `d2()` 工厂选项；全部可缺省。 */
export interface D2PluginOptions {
  /** 亮色主题 ID（d2 主题表；缺省 0 = Neutral Default）。 */
  themeID?: number
  /** 暗色主题 ID（缺省 200 = Dark Mauve，d2 playground 同款暗色）。 */
  darkThemeID?: number
  /** 布局引擎（缺省 dagre；elk 可选。TALA 为商业引擎，WASM 构建不含）。 */
  layout?: 'dagre' | 'elk'
  /** 手绘 sketch 风格（缺省 false）。 */
  sketch?: boolean
}

/** 围栏信息行 alt 约定解析（与 mermaid 插件同一字面正则）。 */
const ALT_RE = /(?:^|\s)alt="([^"]*)"/

/** 占位 div ↔ 替换定位（逐字节一致，正则与字符串模板同源）。 */
const PLACEHOLDER_RE = /<div class="oaspress-d2" data-oaspress-d2="(\d+)"><\/div>/g

/** pending 软上限：超过后按插入序清理一半（dev 长跑下从未被消费的占位保险）。 */
const PENDING_CAP = 500

/**
 * 页级内联样式（pageHead 仅在页面含 d2 图时注入；跟随站点 html.dark class，
 * 不使用硬编码色值——边框走 currentColor，天然适配亮/暗主题）。
 */
const HEAD_CSS = [
  '.oaspress-d2{margin:1.25rem 0;text-align:center}',
  '.oaspress-d2 svg{max-width:100%;height:auto}',
  '.oaspress-d2 .oaspress-d2-dark{display:none}',
  'html.dark .oaspress-d2 .oaspress-d2-light{display:none}',
  'html.dark .oaspress-d2 .oaspress-d2-dark{display:inline}',
  '.oaspress-d2-error{margin:1.25rem 0;padding:.75rem 1rem;border:1px dashed currentColor;' +
    'border-radius:.375rem;white-space:pre-wrap;word-break:break-word;font-size:.85em;overflow-x:auto}',
].join('\n')

/** 最小 HTML 转义（错误块文本用；d2 渲染产物自带完整转义，不经过此函数）。 */
function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

/**
 * 归一化渲染错误为可读多行文本：d2 语法错误抛 Error 且 message 为 JSON 诊断
 * 数组（`[{range, errmsg}]`），逐条剥掉虚拟文件名前缀后拼接；其余原样取 message。
 */
function formatError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error)
  try {
    const parsed: unknown = JSON.parse(raw)
    if (Array.isArray(parsed)) {
      const lines = parsed
        .map((item) => (typeof item === 'object' && item !== null && 'errmsg' in item
          ? String((item as { errmsg: unknown }).errmsg).replace(/^index:/, '')
          : String(item)))
      return [`D2 渲染失败（不影响页面其余内容）：`, ...lines].join('\n')
    }
  } catch {
    // 非 JSON 诊断，走通用消息
  }
  return `D2 渲染失败（不影响页面其余内容）：\n${raw}`
}

/**
 * d2 输出的外层 svg 只有 viewBox（无 width/height）——浏览器按缺省 300×150
 * 排版会 letterbox 压小图：从 viewBox 回填自然尺寸，配合 CSS
 * `max-width:100%;height:auto` 实现响应式。附带置标亮/暗份 class。
 */
function withNaturalSize(svg: string, className: string): string {
  const match = /^<svg\b[^>]*?\bviewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg)
  let out = svg
  if (match !== null) {
    out = out.replace(/^<svg\b/, () => `<svg width="${match[1]}" height="${match[2]}"`)
  }
  return out.replace(/^<svg /, () => `<svg class="${className}" `)
}

export function d2(options: D2PluginOptions = {}): OaspressPlugin {
  const themeID = options.themeID ?? 0
  const darkThemeID = options.darkThemeID ?? 200
  const layout = options.layout ?? 'dagre'
  const sketch = options.sketch ?? false

  /** d2 worker 惰性单例：首个 d2 围栏才拉起（首渲染约 +150ms，后续 ~5ms/图）。 */
  let client: D2 | null = null
  /** 占位自增序号（实例内唯一）。 */
  let seq = 0
  /** 占位 id → 渲染 Promise；transformHtml 消费后即删。 */
  const pending = new Map<number, Promise<string>>()
  /** 源内容 hash → 已出现次数：salt 确定性（同构建产物一致）且页内唯一。 */
  const saltCounts = new Map<string, number>()

  const renderBlock = async (source: string, alt: string | null): Promise<string> => {
    try {
      if (client === null) client = new D2()
      const hash = createHash('sha256').update(source).digest('hex').slice(0, 12)
      const occurrence = saltCounts.get(hash) ?? 0
      saltCounts.set(hash, occurrence + 1)
      // 亮/暗两份各自 salt：d2 以 salt 混入内容 hash 生成内部 id，同源同 salt 会
      // 产生重复 id（aria-labelledby 悬空 + axe duplicate-id），必须隔离
      const base: CompileOptions = { layout, sketch, noXMLTag: true, title: alt ?? '图（d2）' }
      const [light, dark] = await Promise.all([
        client.renderSVG(source, { ...base, themeID, salt: `${hash}-${occurrence}-l` }),
        client.renderSVG(source, { ...base, themeID: darkThemeID, salt: `${hash}-${occurrence}-d` }),
      ])
      return (
        `<div class="oaspress-d2">` +
        withNaturalSize(light, 'oaspress-d2-light') +
        withNaturalSize(dark, 'oaspress-d2-dark') +
        `</div>`
      )
    } catch (error) {
      // 失败模式（含语法错误）：错误块 + data 属性标记，不抛错、不中断整站构建
      return (
        `<pre class="oaspress-d2-error" data-oaspress-d2-error="d2">` +
        `${escapeHtml(formatError(error))}</pre>`
      )
    }
  }

  return {
    name: 'd2',
    markdownIt(md) {
      // 保存框架内置 fence 渲染器（Shiki 高亮），非 d2 围栏原样回落（与 mermaid
      // 插件同构；标准 renderer rule 签名逐参转发）。
      const defaultFence = md.renderer.rules.fence
      md.renderer.rules.fence = (tokens, idx, options, env, self) => {
        const token = tokens[idx]!
        const lang = token.info.trim().split(/\s+/)[0] ?? ''
        if (lang !== 'd2') {
          return defaultFence
            ? defaultFence(tokens, idx, options, env, self)
            : self.renderToken(tokens, idx, options)
        }
        const altMatch = ALT_RE.exec(token.info)
        const alt = altMatch !== null ? altMatch[1]! : null
        const id = ++seq
        // env 类型在 markdown-it 签名里标记可选（框架管线恒传页级对象、贯穿
        // 到渲染后）：置标 pageHead 注入样式的依据
        const pageEnv = env ?? {}
        pageEnv.oaspressD2 = true
        pending.set(id, renderBlock(token.content, alt))
        // dev 长跑保险：从未被消费的占位（异常中断的渲染路径）超限即清理一半，
        // 被清理的占位留在页面上为不可见空 div，优雅降级
        if (pending.size > PENDING_CAP) {
          let drop = Math.floor(PENDING_CAP / 2)
          for (const key of pending.keys()) {
            if (drop-- <= 0) break
            pending.delete(key)
          }
        }
        return `<div class="oaspress-d2" data-oaspress-d2="${id}"></div>\n`
      }
    },
    pageHead(env) {
      return env.oaspressD2 === true ? [['style', {}, HEAD_CSS]] : null
    },
    async transformHtml(html) {
      if (pending.size === 0) return undefined
      // 只消费本页 HTML 里出现且归属本实例的占位（多插件实例互不越界）
      const found: Array<[number, string]> = []
      for (const match of html.matchAll(PLACEHOLDER_RE)) {
        const id = Number(match[1]!)
        const task = pending.get(id)
        if (task !== undefined) found.push([id, await task])
      }
      if (found.length === 0) return undefined
      let out = html
      for (const [id, block] of found) {
        // 函数形式替换：块内容含 `$` 字符（如成本标签）时不被解读为捕获组引用
        out = out.replace(
          `<div class="oaspress-d2" data-oaspress-d2="${id}"></div>`,
          () => block,
        )
        pending.delete(id)
      }
      return out
    },
    async buildEnd() {
      // 仅 oaspress build 触发：收尾释放 worker；dev 不触发（单 worker 常驻无害）。
      // 重置全部实例态，支持同进程多次构建（程序化 API / 测试）。
      if (client !== null) {
        const closing = client
        client = null
        await closing.dispose().catch(() => {})
      }
      pending.clear()
      saltCounts.clear()
    },
  }
}

export default d2
