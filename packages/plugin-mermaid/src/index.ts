/**
 * oaspress 官方 Mermaid 插件：`mermaid()` 工厂返回 `OaspressPlugin` 契约对象，
 * 站点 `oaspress.config.ts` 一行接入：`plugins: [mermaid()]`。
 *
 * - `markdownIt`：覆写 fence 渲染器——mermaid 围栏渲染为占位 div（源码 HTML 转义
 *   内联，无 JS 环境显示可读源码文本），其余围栏回落框架内置渲染器（代码高亮）；
 *   围栏信息行可写 `alt="替代文本"`（如 ```mermaid alt="登录判断流程图"），经
 *   `data-alt` 传给客户端渲染脚本注入 svg `<title>`。
 * - `clientScripts`：包内客户端脚本（`dist/client.js` 构建产物绝对路径）——按需
 *   渲染占位、暗色主题跟随重渲染、svg 无障碍 `<title>` 注入；mermaid 引擎经动态
 *   `import()` 拆 chunk，首次渲染时才请求，无 mermaid 图的页面零请求。
 *
 * 接入教程见 https://oaspress.dev/guide/diagrams-math
 */

import { fileURLToPath } from 'node:url'
import type { OaspressPlugin } from 'oaspress'

export function mermaid(): OaspressPlugin {
  return {
    name: 'mermaid',
    markdownIt(md) {
      // 保存框架内置 fence 渲染器（Shiki 高亮），非 mermaid 围栏原样回落。
      // 用标准 renderer rule 签名逐参转发（markdown-it 15 的 env 参数类型带索引签名
      // 约束，从 md 实例现场拼参数会 typecheck 失败）
      const defaultFence = md.renderer.rules.fence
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
        return `<div class="mermaid"${altAttr}>${source}</div>\n`
      }
    },
    clientScripts: [fileURLToPath(new URL('./client.js', import.meta.url))],
  }
}

export default mermaid
