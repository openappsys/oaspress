/**
 * oaspress 官方 KaTeX 插件：`katex(options?)` 工厂返回 `OaspressPlugin` 契约对象，
 * 站点 `oaspress.config.ts` 一行接入：`plugins: [katex()]`。
 *
 * - `markdownIt`：注册 @vscode/markdown-it-katex——`$...$` 行内 / `$$...$$` 块级
 *   在构建期渲染为静态 HTML（katex.renderToString，含 MathML 无障碍双输出），
 *   页面零公式 JavaScript；`macros` / `strict` / `trust` 经插件选项直通 katex
 *   渲染选项（该插件把整个 options 对象展开进 katex.renderToString 调用）；
 *   另注册置标 core rule：页面 token 树含公式 token 时给 `state.env.oasKatexMath`
 *   置 true；
 * - `pageHead`：env 置标为真才返回 KaTeX 样式 link——只有公式页注入 CSS，
 *   无公式页面零 KaTeX 请求（等价于旧手工配方的页级 frontmatter head，改为自动判定）；
 * - `publicAssets`：包内构建时由 scripts/copy-assets.mjs 从 katex 发行目录挑拣的
 *   katex.min.css + fonts/（组装到 dist/assets/katex/），dev 由框架中间件按 `/katex/`
 *   直接服务、build 整目录拷到产物根 `/katex/`。
 *
 * 选项在工厂调用期做运行时校验（类型不符 / 未知键抛错），配置错误在构建启动时
 * 即定位，不拖到首个公式渲染。接入教程见 https://oaspress.dev/guide/diagrams-math
 */

import { fileURLToPath } from 'node:url'
import katexPluginImport from '@vscode/markdown-it-katex'
import type { Token } from 'markdown-it'
import type { OaspressPlugin } from 'oaspress'

/** katex() 工厂选项：三者直通 katex 渲染选项（语义与默认值以 katex 文档为准）。 */
export interface KatexOptions {
  /**
   * katex 宏定义（katex `macros` 选项），如 `{ '\\RR': '\\mathbb{R}' }`——
   * 之后公式里可直接写 `\RR`。值为字符串（katex 也支持函数宏，本包选项面不开放）。
   */
  macros?: Record<string, string>
  /**
   * katex 严格模式（katex `strict` 选项）：`boolean` 或
   * `'warn'`（katex 缺省）| `'error'` | `'ignore'` | `'since'`。
   */
  strict?: boolean | string
  /**
   * 是否信任输入（katex `trust` 选项）：`true` 放开 `\href` / `\includegraphics`
   * 等指令，仅对可信内容开启；缺省 `false`。
   */
  trust?: boolean
}

/** strict 的合法字符串取值（对照 katex Settings 类型逐一核实）。 */
const STRICT_VALUES: ReadonlySet<string> = new Set(['warn', 'error', 'ignore', 'since'])

/** 校验辅助：值的人类可读描述（报错信息用）。 */
function describeValue(value: unknown): string {
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'array'
  return typeof value
}

/**
 * katex() 工厂选项运行时校验：非法输入直接抛 TypeError（含工厂名与字段定位），
 * 返回原对象。JS 站点配置绕过 TS 类型，构建启动时拦一道。
 */
function assertKatexOptions(options: KatexOptions): KatexOptions {
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    throw new TypeError(`katex() 的 options 必须是对象，收到 ${describeValue(options)}`)
  }
  for (const key of Object.keys(options)) {
    if (key !== 'macros' && key !== 'strict' && key !== 'trust') {
      throw new TypeError(`katex() 的 options 含未知键 "${key}"（合法键：macros / strict / trust）`)
    }
  }
  const { macros, strict, trust } = options
  if (macros !== undefined) {
    if (macros === null || typeof macros !== 'object' || Array.isArray(macros)) {
      throw new TypeError(`katex() 的 options.macros 必须是字符串映射对象，收到 ${describeValue(macros)}`)
    }
    for (const [name, body] of Object.entries(macros)) {
      if (typeof body !== 'string') {
        throw new TypeError(
          `katex() 的 options.macros["${name}"] 必须是字符串，收到 ${describeValue(body)}`,
        )
      }
    }
  }
  if (strict !== undefined) {
    const strictOk =
      typeof strict === 'boolean' || (typeof strict === 'string' && STRICT_VALUES.has(strict))
    if (!strictOk) {
      throw new TypeError(
        `katex() 的 options.strict 只接受 boolean 或 'warn' | 'error' | 'ignore' | 'since'，收到 ${
          typeof strict === 'string' ? `"${strict}"` : describeValue(strict)
        }`,
      )
    }
  }
  if (trust !== undefined && typeof trust !== 'boolean') {
    throw new TypeError(`katex() 的 options.trust 必须是 boolean，收到 ${describeValue(trust)}`)
  }
  return options
}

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

export function katex(options: KatexOptions = {}): OaspressPlugin {
  const { macros, strict, trust } = assertKatexOptions(options)
  return {
    name: 'katex',
    markdownIt(md) {
      // 未配置不设键：选项对象只携带用户显式给出的键，其余走 katex 缺省
      //（该插件把整个对象展开进 katex.renderToString，多余键即覆盖语义）
      const katexOptions: Record<string, unknown> = {}
      if (macros !== undefined) katexOptions.macros = macros
      if (strict !== undefined) katexOptions.strict = strict
      if (trust !== undefined) katexOptions.trust = trust
      md.use(katexPlugin, katexOptions)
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
