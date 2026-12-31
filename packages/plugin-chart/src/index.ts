/**
 * oaspress 官方数据图表插件：`chart()` 工厂返回 `OaspressPlugin` 契约
 * 对象，站点 `oaspress.config.ts` 一行接入：`plugins: [chart()]`。
 *
 * 本包是**纯语法适配层**：` ```chart ` 围栏方言（`{ "type"?, "data",
 * "options"?, ...自由键 }`，见 shared.ts）在构建期映射为 `<oas-chart>`
 * 元素——图表由站点接入的 @oas-ui/ui（>=2.7.3）的自研 SVG 图表组件渲染
 * （本包零客户端代码、零第三方引擎依赖）：组件注册由站点 oas-ui 体系承担
 * （SPA 插入即自动升级，无需 clientScripts 与 navigate 处理），主题色全部
 * 走组件内建 token（亮暗热跟随），`options.label: true` 一键开启常驻数据
 * 标签，data 非法时组件内建空态承接。
 *
 * - `markdownIt`：覆写 fence 渲染器——` ```chart ` 围栏输出 `<oas-chart
 *   type data options aria-label>`（data / options 为 JSON.stringify 后经
 *   escapeHtml 全属性转义内联，构建期只转义不解析语义，防属性逃逸注入）；
 *   围栏信息行 `alt="替代文本"` → `aria-label`（同 mermaid 正则口径；未写
 *   alt 不输出 aria-label 属性——组件按图型走 i18n 内建可及名兜底）；坏
 *   JSON / 非对象 JSON 降级输出错误块（`pre.oaspress-chart-error`，d2 插件
 *   同款口径），不抛错、不中断构建；其余围栏回落框架内置渲染器（Shiki 高亮）。
 * - `pageHead`：页面含 chart 错误块时注入错误块样式（正常图页面零额外字节；
 *   样式边框走 currentColor，天然适配亮暗主题）。
 *
 * 接入教程见 https://oaspress.dev/guide/diagrams-math
 */

import type { OaspressPlugin } from 'oaspress'
import { toChartElement } from './shared.js'

/** 围栏信息行 alt 约定解析（与 mermaid 插件同一字面正则）。 */
const ALT_RE = /(?:^|\s)alt="([^"]*)"/

/**
 * 错误块页级内联样式（pageHead 仅在页面含 chart 错误块时注入；与 d2 插件
 * 错误块同款观感，不用硬编码色值——边框走 currentColor）。
 */
const HEAD_CSS =
  '.oaspress-chart-error{margin:1.25rem 0;padding:.75rem 1rem;border:1px dashed currentColor;' +
  'border-radius:.375rem;white-space:pre-wrap;word-break:break-word;font-size:.85em;overflow-x:auto}'

export function chart(): OaspressPlugin {
  return {
    name: 'chart',
    markdownIt(md) {
      // 保存框架内置 fence 渲染器（Shiki 高亮），非 chart 围栏原样回落。
      // 用标准 renderer rule 签名逐参转发（markdown-it 15 的 env 参数类型带索引签名
      // 约束，从 md 实例现场拼参数会 typecheck 失败）
      const defaultFence = md.renderer.rules.fence
      md.renderer.rules.fence = (tokens, idx, options, env, self) => {
        const token = tokens[idx]!
        const lang = token.info.trim().split(/\s+/)[0] ?? ''
        if (lang !== 'chart' || !defaultFence) {
          return defaultFence
            ? defaultFence(tokens, idx, options, env, self)
            : self.renderToken(tokens, idx, options)
        }
        // 围栏行 alt="替代文本"（如 ```chart alt="季度营收"）→ aria-label 可及名
        //（同 mermaid 口径）；未写 alt 不输出 aria-label 属性——oas-chart 组件
        // 按图型走 i18n 内建可及名兜底，比固定缺省字符串更准
        const altMatch = ALT_RE.exec(token.info)
        const alt = altMatch ? md.utils.escapeHtml(altMatch[1]!) : null
        // 方言映射（纯函数，坏 JSON 返回错误标记不抛）
        const result = toChartElement(token.content)
        if (!result.ok) {
          // 错误块降级（d2 插件同款口径）：不抛错、不中断构建、不产出半残元素；
          // 置标 env 让 pageHead 对该页注入错误块样式
          const pageEnv = (env ?? {}) as Record<string, unknown>
          pageEnv.oaspressChartError = true
          return (
            '<pre class="oaspress-chart-error" data-oaspress-chart-error="chart">' +
            `${md.utils.escapeHtml(result.error)}</pre>\n`
          )
        }
        const { spec } = result
        // 属性全转义（escapeHtml 转 & < > "，防属性逃逸注入）；null 属性不输出，
        // 由组件缺省值 / 内建空态承接
        let open = '<oas-chart'
        if (spec.type !== null) open += ` type="${md.utils.escapeHtml(spec.type)}"`
        if (spec.dataAttr !== null) open += ` data="${md.utils.escapeHtml(spec.dataAttr)}"`
        if (spec.optionsAttr !== null) open += ` options="${md.utils.escapeHtml(spec.optionsAttr)}"`
        if (alt !== null) open += ` aria-label="${alt}"`
        return `${open}></oas-chart>\n`
      }
    },
    pageHead(env) {
      return (env as Record<string, unknown>).oaspressChartError === true
        ? [['style', {}, HEAD_CSS]]
        : null
    },
  }
}

export default chart
