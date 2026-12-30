/**
 * oaspress 官方 KaTeX 插件：`katex()` 工厂返回 `OaspressPlugin` 契约对象，
 * 站点 `oaspress.config.ts` 一行接入：`plugins: [katex()]`。
 *
 * - `markdownIt`：注册 @vscode/markdown-it-katex——`$...$` 行内 / `$$...$$` 块级
 *   在构建期渲染为静态 HTML（katex.renderToString，含 MathML 无障碍双输出），
 *   页面零公式 JavaScript；语法错误默认 throwOnError，构建期即拦截。另注册置标
 *   core rule：页面 token 树含公式 token 时给 `state.env.oasKatexMath` 置 true；
 * - `pageHead`：env 置标为真才返回 KaTeX 样式 link——只有公式页注入 CSS，
 *   无公式页面零 KaTeX 请求（等价于旧手工配方的页级 frontmatter head，改为自动判定）；
 * - `publicAssets`：包内构建时由 scripts/copy-assets.mjs 从 katex 发行目录挑拣的
 *   katex.min.css + fonts/（组装到 dist/assets/katex/），dev 由框架中间件按 `/katex/`
 *   直接服务、build 整目录拷到产物根 `/katex/`。
 *
 * 接入教程见 https://oaspress.dev/guide/diagrams-math
 */

import { fileURLToPath } from 'node:url'
import katexPluginImport from '@vscode/markdown-it-katex'
import type { Token } from 'markdown-it'
import type { OaspressPlugin } from 'oaspress'

/**
 * @vscode/markdown-it-katex 是 TS 编译的 CJS（`exports.default = fn` + `__esModule`）：
 * Node ESM import 拿到的是整个 exports 对象，真函数在其 `.default` 上——不解包会报
 * `plugin.apply is not a function`。防御式解包（导入值本身就是函数时直用）兼宿主
 * interop 差异；写法与迁移前站点配方逐行等价（见 docs 站历史配置）。
 */
const katexPlugin =
  typeof katexPluginImport === 'function'
    ? katexPluginImport
    : ((katexPluginImport as unknown as { default?: typeof katexPluginImport }).default ??
      katexPluginImport)

/**
 * katex 插件产出的公式 token 类型全集（对照 @vscode/markdown-it-katex 1.1.2 源码
 * 逐一验证后写死）：
 * - `math_inline`：inline ruler 的 `$...$`（inlineMath push）；
 * - `math_block`：block ruler 的 `$$` 块（blockMath）、bare `\begin` 块
 *   （blockBareMath）与 inline ruler 的 `$$...$$` 单式（inlineMathBlock）——三处
 *   push 同名 token；
 * - `math_inline_bare_block`：仅 `enableBareBlocks` 时 inline ruler 的 bare 块；
 * - `math_inline_block`：插件只注册了渲染规则、1.1.2 无生产者（版本遗留），
 *   防御性收录。
 * inline 阶段产出的公式 token 挂在块级 token 的 children 里，置标扫描须递归 children。
 */
const MATH_TOKEN_TYPES: ReadonlySet<string> = new Set([
  'math_inline',
  'math_block',
  'math_inline_block',
  'math_inline_bare_block',
])

export function katex(): OaspressPlugin {
  return {
    name: 'katex',
    markdownIt(md) {
      md.use(katexPlugin)
      // 置标 core rule（注册在插件之后、core 链尾执行）：整棵 token 树扫到任一公式
      // token 即置标。env 由框架按页创建、贯穿本次渲染并存活到渲染之后，供 pageHead
      // 决定是否注入 KaTeX 样式（见 OaspressPlugin.pageHead 契约）
      md.core.ruler.push('oaspress-katex-presence', (state) => {
        const containsMath = (tokens: readonly Token[]): boolean => {
          for (const token of tokens) {
            if (MATH_TOKEN_TYPES.has(token.type)) return true
            if (token.children !== null && containsMath(token.children)) return true
          }
          return false
        }
        if (containsMath(state.tokens)) state.env.oasKatexMath = true
      })
    },
    pageHead(env) {
      // 本页含公式才注入：站内绝对路径，子路径部署的 base 前缀由框架统一补齐
      return env.oasKatexMath === true
        ? [['link', { rel: 'stylesheet', href: '/katex/katex.min.css' }]]
        : null
    },
    publicAssets: [
      {
        // 构建期由 scripts/copy-assets.mjs 从 katex 发行目录挑拣组装（只含
        // katex.min.css 与 fonts/）；以本文件（dist/index.js）为基准解析绝对路径，
        // 与包安装位置无关
        from: fileURLToPath(new URL('./assets/katex', import.meta.url)),
        to: 'katex',
      },
    ],
  }
}

export default katex
