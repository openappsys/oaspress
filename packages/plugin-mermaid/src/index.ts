/**
 * oaspress 官方 Mermaid 插件：`mermaid(options?)` 工厂返回 `OaspressPlugin` 契约
 * 对象，站点 `oaspress.config.ts` 一行接入：`plugins: [mermaid()]`。
 *
 * - `markdownIt`：覆写 fence 渲染器——mermaid 围栏渲染为占位 div（源码 HTML 转义
 *   内联，无 JS 环境显示可读源码文本），其余围栏回落框架内置渲染器（代码高亮）；
 *   围栏信息行可写 `alt="替代文本"`（如 ```mermaid alt="登录判断流程图"），经
 *   `data-alt` 传给客户端渲染脚本注入 svg `<title>`。选项（theme / autoDark /
 *   className）同样在占位 div 上落 data 属性 / class——框架 `clientScripts` 契约
 *   是无参副作用 import，SSR HTML 即客户端取参通道（见 README「选项」节）；
 * - `clientScripts`：包内客户端脚本（`dist/client.js` 构建产物绝对路径）——按需
 *   渲染占位、暗色主题跟随重渲染、svg 无障碍 `<title>` 注入；mermaid 引擎经动态
 *   `import()` 拆 chunk，首次渲染时才请求，无 mermaid 图的页面零请求。
 *
 * 选项在工厂调用期做运行时校验（类型不符 / 未知键抛错），配置错误在构建启动时
 * 即定位。接入教程见 https://oaspress.dev/guide/diagrams-math
 */

import { fileURLToPath } from 'node:url'
import type { OaspressPlugin } from 'oaspress'

/** mermaid() 工厂选项。 */
export interface MermaidOptions {
  /**
   * mermaid 主题名，透传 `mermaid.initialize`（内置主题：`default` / `neutral` /
   * `dark` / `forest` / `base`），缺省 `'default'`。
   */
  theme?: string
  /**
   * 暗色跟随：`true`（缺省）时站点切换暗色（`html.dark`）后以 `dark` 主题
   * 重渲染全部图表；`false` 固定使用 `theme`，不监听主题切换、不重渲染。
   */
  autoDark?: boolean
  /**
   * 追加到 SSR 占位 div class 的附加类名（空格分隔多个，便于站点 CSS 定制
   * 图表样式）；只允许字母 / 数字 / 连字符 / 下划线 / 空白。
   */
  className?: string
}

/** className 的合法形态：空格分隔的类名 token（字母 / 数字 / 连字符 / 下划线）。 */
const CLASS_NAME_RE = /^[\w-]+(?:\s+[\w-]+)*$/

/** 校验辅助：值的人类可读描述（报错信息用）。 */
function describeValue(value: unknown): string {
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'array'
  return typeof value
}

/** 解析后的选项（缺省值已补齐）。 */
interface ResolvedMermaidOptions {
  theme: string
  autoDark: boolean
  className: string
}

/**
 * mermaid() 工厂选项运行时校验与缺省补齐：非法输入直接抛 TypeError（含工厂名
 * 与字段定位）。JS 站点配置绕过 TS 类型，构建启动时拦一道。
 */
function resolveMermaidOptions(options: MermaidOptions): ResolvedMermaidOptions {
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    throw new TypeError(`mermaid() 的 options 必须是对象，收到 ${describeValue(options)}`)
  }
  for (const key of Object.keys(options)) {
    if (key !== 'theme' && key !== 'autoDark' && key !== 'className') {
      throw new TypeError(`mermaid() 的 options 含未知键 "${key}"（合法键：theme / autoDark / className）`)
    }
  }
  const { theme, autoDark, className } = options
  if (theme !== undefined && (typeof theme !== 'string' || theme.trim() === '')) {
    throw new TypeError(
      `mermaid() 的 options.theme 必须是非空字符串，收到 ${typeof theme === 'string' ? '空字符串' : describeValue(theme)}`,
    )
  }
  if (autoDark !== undefined && typeof autoDark !== 'boolean') {
    throw new TypeError(`mermaid() 的 options.autoDark 必须是 boolean，收到 ${describeValue(autoDark)}`)
  }
  if (className !== undefined && (typeof className !== 'string' || !CLASS_NAME_RE.test(className))) {
    throw new TypeError(
      `mermaid() 的 options.className 只允许字母、数字、连字符、下划线与空白（空格分隔多个类名），收到 ${
        typeof className === 'string' ? `"${className}"` : describeValue(className)
      }`,
    )
  }
  return {
    theme: theme ?? 'default',
    autoDark: autoDark ?? true,
    className: className ?? '',
  }
}

export function mermaid(options: MermaidOptions = {}): OaspressPlugin {
  const { theme, autoDark, className } = resolveMermaidOptions(options)
  return {
    name: 'mermaid',
    markdownIt(md) {
      // 保存框架内置 fence 渲染器（Shiki 高亮），非 mermaid 围栏原样回落。
      // 用标准 renderer rule 签名逐参转发（markdown-it 15 的 env 参数类型带索引签名
      // 约束，从 md 实例现场拼参数会 typecheck 失败）
      const defaultFence = md.renderer.rules.fence
      // 选项在构建期写进占位 div（每页每 div 相同，循环外算好）：
      // theme / autoDark 是客户端脚本的取参通道（data 属性），className 并入 class
      const placeholderClass = className === '' ? 'mermaid' : `mermaid ${className}`
      const placeholderAttrs =
        ` data-mermaid-theme="${md.utils.escapeHtml(theme)}"` +
        ` data-mermaid-auto-dark="${autoDark ? 'true' : 'false'}"`
      md.renderer.rules.fence = (tokens, idx, options, env, self) => {
        const token = tokens[idx]!
        const lang = token.info.trim().split(/\s+/)[0] ?? ''
        if (lang !== 'mermaid' || !defaultFence) {
          return defaultFence
            ? defaultFence(tokens, idx, options, env, self)
            : self.renderToken(tokens, idx, options)
        }
        // 源码转义后内联进占位 div：无 JS 时显示可读源码文本，客户端渲染后替换为 <svg>。
        // 围栏行可写 alt="替代文本"（如 ```mermaid alt="登录判断流程图"），经 data-alt 传给
        // 渲染脚本注入 svg <title>（axe svg-img-alt 要求 role="img" 有替代文本）
        const source = md.utils.escapeHtml(token.content)
        const altMatch = /(?:^|\s)alt="([^"]*)"/.exec(token.info)
        const altAttr = altMatch ? ` data-alt="${md.utils.escapeHtml(altMatch[1]!)}"` : ''
        return `<div class="${placeholderClass}"${placeholderAttrs}${altAttr}>${source}</div>\n`
      }
    },
    clientScripts: [fileURLToPath(new URL('./client.js', import.meta.url))],
  }
}

export default mermaid
