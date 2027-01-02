---
title: 编写你的第一个插件
description: OaspressPlugin 契约全览：五个内容钩子与三个生命周期钩子、五分钟站点内联插件、打包成 npm 包、四个进阶模式与作者须知
---

# 编写你的第一个插件

插件是 oaspress 的唯一扩展契约：一个普通对象，装着可选的 `name` 与若干可选钩子函数，挂进站点配置的 `plugins` 数组即生效。官方的图表、公式与数据图表能力（[图表与数学公式](/guide/diagrams-math)）本身就是四个插件包。本页带你从零写一个自己的插件：先在站点里跑通，再打包发布，最后过一遍四个进阶钩子模式与作者须知。

若还在犹豫「该用 `markdown.config` 还是 `plugins`」，先读[配置参考](/guide/configuration)的「扩展机制怎么选」：只动 markdown 渲染的轻场景用 `markdown.config`（配置内钩子，站点自管）；要跨钩子组合能力（内容 + 客户端脚本 + head + 资产）或想发布成 npm 包复用，就走 `plugins`。

## 什么是插件

`OaspressPlugin` 是 TypeScript 接口（`import type { OaspressPlugin } from 'oaspress'`），全部成员可选——插件就是一个带可选 `name` 与钩子函数的普通对象。八个钩子分两组：

**内容能力钩子（五个）：**

| 钩子 | 签名 | 干什么 |
| --- | --- | --- |
| `markdownIt` | `(md: MarkdownIt) => void` | 扩展 markdown 渲染：注册 markdown-it 插件、覆写渲染规则、给 `state.env` 置标。在站点 `markdown.config` 之后执行 |
| `clientScripts` | `string[]` | 客户端脚本并入站点 client bundle（保序去重），排在站点入口之前加载 |
| `head` | `HeadTag[]` | 全站静态 head 标签，每页注入 |
| `pageHead` | `(env) => HeadTag[] \| null` | 按需 head：以该页 env 调用，返回 `null` / `undefined` / 非数组则本页不注入 |
| `publicAssets` | `{ from, to }[]` | 静态资产目录：build 时整目录拷到产物根 `to`，dev 由中间件按同一路径服务 |

**生命周期钩子（三个）：**

| 钩子 | 签名 | 干什么 |
| --- | --- | --- |
| `transformHead` | `(ctx) => HeadTag[] \| void`（可 async） | 每页 head 的最终调整机会，位于 `pageHead` 之后、页级 frontmatter `head` 之前 |
| `transformHtml` | `(html, ctx) => string \| void`（可 async） | 每页完整 HTML 改写；build 下发生在写文件与死链检查之前 |
| `buildEnd` | `(ctx) => void \| Promise<void>` | 仅 `oaspress build` 收尾执行一次（产物落盘且死链检查通过后），适合产出 RSS 等附加静态文件 |

契约对象的最小形态只需要一个名字——这个空插件可贴进 `plugins` 数组直接跑（全部成员可选的直接证明）：

```ts
import type { OaspressPlugin } from 'oaspress'

const noop: OaspressPlugin = { name: 'noop' }
```

三点执行语义贯穿所有钩子：

- **按数组序串行**：`plugins: [a, b]` 中 a 先于 b；
- **抛错即构建失败**：错误信息带插件 `name` 与原始原因（`name` 缺省用 `plugin-<序号>` 占位）；
- **dev 热重载**：修改插件函数体保存自动生效（`buildEnd` 仅 build 触发）。

## 五分钟最小插件：站点内联对象

插件不必是 npm 包——先在 `oaspress.config.ts` 里写一个内联对象跑通。下面给 markdown 加一个行内高亮标记：`==文字==` 渲染为 `<mark>文字</mark>`，完整代码直接可贴：

```ts
// oaspress.config.ts
import type { DocsConfig, OaspressPlugin } from 'oaspress'

// 行内高亮标记：==文字== → <mark>文字</mark>
const highlight: OaspressPlugin = {
  name: 'highlight', // 报错定位用
  markdownIt(md) {
    // 注册在 emphasis 之前：== 先于 * / _ 等强调标记参与行内解析
    md.inline.ruler.before('emphasis', 'oas_highlight', (state, silent) => {
      const start = state.pos
      const src = state.src
      if (src.charCodeAt(start) !== 0x3d || src.charCodeAt(start + 1) !== 0x3d) return false
      const end = src.indexOf('==', start + 2)
      if (end === -1 || end === start + 2) return false
      if (!silent) {
        const token = state.push('oas_highlight', '', 0)
        token.content = src.slice(start + 2, end)
      }
      state.pos = end + 2
      return true
    })
    // 渲染规则：内容经 escapeHtml 转义后再包 <mark>，杜绝注入
    md.renderer.rules.oas_highlight = (tokens, idx) =>
      `<mark>${md.utils.escapeHtml(tokens[idx]!.content)}</mark>`
  },
}

export default {
  // ...其余站点配置
  plugins: [highlight],
} satisfies DocsConfig
```

保存后跑 `pnpm dev`，页面里写 `==重点==` 即见 `<mark>` 高亮。行为要点（均实测验证）：

- 不成对的 `==`（如 `奇数 ==不成对`）原样保留为普通文本——优雅降级，不吞内容；
- `====`（空内容）不当作标记；
- 标记内容整体透传，不解析内部其他行内语法（`==A *B* C==` 里 `*B*` 保持字面）——本示例刻意保持最小；需要标记内部嵌套解析时，改用 markdown-it 的 delimiters 机制实现；
- 内容经 `escapeHtml` 转义后才写进 HTML，`==<script>…</script>==` 渲染为纯文本不会被执行；
- dev 下修改这段函数体保存即热重载。

## 打包成 npm 包

站点内联版跑通后，把它发布成包让其他站点一行接入。目录结构照官方插件包的模式：

```text
oaspress-plugin-highlight/
├── src/
│   ├── index.ts        # 入口：工厂函数返回 OaspressPlugin
│   └── client.ts       # 可选：客户端脚本（tsc 编译进 dist/client.js）
├── tsconfig.json
├── package.json
└── README.md
```

### package.json 要点

```json
{
  "name": "oaspress-plugin-highlight",
  "version": "0.1.0",
  "type": "module",
  "main": "./dist/index.js",
  "types": "./dist/types/index.d.ts",
  "exports": {
    ".": {
      "types": "./dist/types/index.d.ts",
      "default": "./dist/index.js"
    }
  },
  "files": ["dist", "README.md"],
  "scripts": {
    "build": "tsc",
    "typecheck": "tsc --noEmit"
  },
  "peerDependencies": {
    "oaspress": ">=0.1.0"
  },
  "devDependencies": {
    "@types/node": "^26.0.0",
    "markdown-it": "^15.0.0",
    "oaspress": "^0.1.0",
    "typescript": "~7.1.2"
  },
  "engines": { "node": "^22.18.0 || ^24.0.0 || >=26.0.0" },
  "license": "MIT",
  "keywords": ["oaspress", "oaspress-plugin", "highlight"]
}
```

- **`name` 前缀惯例 `oaspress-plugin-*`**：与 `keywords` 里的 `oaspress-plugin` 一道，npm 检索 `oaspress-plugin` 即可列出生态插件；
- **`oaspress` 进 `peerDependencies`**：插件运行在站点安装的 oaspress 里，声明兼容区间即可；同时放一份 `devDependencies`（开发期要拿 `OaspressPlugin` 等类型）；
- **`exports` / `main` / `types` 三键齐全**：站点侧 `import { highlight } from 'oaspress-plugin-highlight'` 走 `exports` 解析；
- **`files` 只发布 `dist` 与 README**：`dist/types` 是 tsc `declarationDir` 的产物，随 `dist` 一起发布。

### 工厂函数模式

入口导出**工厂函数**（返回契约对象），而不是直接导出对象——官方插件 `mermaid()` / `katex()` 同款形态：

```ts
// src/index.ts
import type { OaspressPlugin } from 'oaspress'

export interface HighlightOptions {
  /** 渲染标签，缺省 mark */
  tag?: string
}

export function highlight(options: HighlightOptions = {}): OaspressPlugin {
  const tag = options.tag ?? 'mark'
  return {
    name: 'highlight',
    markdownIt(md) {
      // 行内规则与渲染规则同上一节，包装标签换成变量 tag
    },
  }
}

export default highlight
```

返回对象而非直接导出对象的好处：① 可带选项，同一插件可按不同配置多次接入；② 返回值标注 `OaspressPlugin`，钩子签名在编译期受契约校验；③ 与官方插件接入体验一致——站点侧都是 `plugins: [myPlugin()]`。

## 四个进阶模式

### clientScripts：客户端按需渲染

构建期 SSR 输出占位、客户端按需渲染的完整模式（官方 mermaid 插件的实现思路），四步：

1. `markdownIt` 覆写渲染器，把目标内容渲染成**占位元素**（源码 HTML 转义内联——无 JS 环境显示可读文本，是渐进增强不是空白）；
2. `clientScripts` 并入一个**探测型脚本**：启动时找占位，没找到就零副作用退出；
3. 重依赖经动态 `import()` 拆 chunk，首次渲染时才请求；
4. 监听 `<html>` 的 `dark` class 变化，暗色切换后重渲染。

```ts
// src/client.ts —— tsc 编译进 dist/client.js
const nodes = Array.from(document.querySelectorAll<HTMLElement>('div.heavy'))
if (nodes.length > 0) {
  // 重依赖动态 import：拆成独立 chunk，首次执行到这里才请求；
  // heavy-engine 换成你的渲染依赖
  const engine = await import('heavy-engine')

  const renderAll = async (): Promise<void> => {
    for (const node of nodes) {
      const source = node.textContent ?? ''
      const { svg } = await engine.render(source)
      node.innerHTML = svg
      node.dataset.rendered = 'true'
    }
  }
  await renderAll()

  // 暗色跟随：oaspress 主题态由 html.dark class 承载
  const isDark = (): boolean => document.documentElement.classList.contains('dark')
  let lastDark = isDark()
  new MutationObserver(() => {
    const dark = isDark()
    if (dark !== lastDark) {
      lastDark = dark
      void renderAll()
    }
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
}

// 空导出把本文件标成 ES 模块：顶层 await 需要（tsc）；对打包无影响
export {}
```

入口里注册（编译产物为基准的绝对路径，与包安装位置无关）：

```ts
import { fileURLToPath } from 'node:url'
import type { OaspressPlugin } from 'oaspress'

const plugin: OaspressPlugin = {
  name: 'heavy',
  clientScripts: [fileURLToPath(new URL('./client.js', import.meta.url))],
}
```

要点：

- 无占位的页面：脚本空转退出，零 DOM / 网络副作用——「无图页面零请求」就是这么来的；
- 渲染失败降级为保留占位源码文本 + `console.warn`，不炸页面；
- client bundle 中插件脚本排在站点入口之前——插件能力先于站点启动就位；
- **SPA 换页**：站内导航只替换内容区、不重启客户端脚本——框架在每次内容替换完成后派发 `oaspress:navigate` 事件（`detail.route` 为新页 pathname；dev 内容热更新同样派发，SSR 首载不派发）。客户端脚本应监听它重扫新占位并初始化（幂等跳过已初始化的占位），官方 mermaid / chart 插件即此做法，照抄即可覆盖 SPA 场景。

### pageHead(env)：按需 head 注入

「只有用到该能力的页面才注入对应样式 / 脚本」的模式：`markdownIt` 里 core rule 给 `state.env` 置标，`pageHead` 按标记决定注不注入。下面示例：页面含 `heavy` 围栏才注入样式：

```ts
import type { OaspressPlugin } from 'oaspress'

const heavy: OaspressPlugin = {
  name: 'heavy',
  markdownIt(md) {
    // core rule 在链尾执行：扫描顶层 token 树，命中即给 env 置标
    md.core.ruler.push('oas-heavy-presence', (state) => {
      const hasHeavy = state.tokens.some(
        (t) => t.type === 'fence' && t.info.trim() === 'heavy',
      )
      if (hasHeavy) state.env.oasHeavy = true
    })
  },
  pageHead(env) {
    // 只有置标页返回标签，其余页返回 null → 零注入
    return env.oasHeavy === true
      ? [['link', { rel: 'stylesheet', href: '/heavy/style.css' }]]
      : null
  },
  publicAssets: [{ from: './assets/heavy', to: 'heavy' }],
}
```

要点：

- `env` 由框架按页创建、贯穿本次渲染并存活到渲染之后——`markdownIt` 与 `pageHead` 之间靠它传递「本页有没有目标内容」；
- 行内阶段产出的 token 挂在块级 token 的 `children` 里：探测行内内容（如公式）时须递归 `children`（官方 katex 插件的真实做法）；
- 返回值经 head 白名单清洗；`null` / `undefined` / 非数组一律视为本页不注入。

### publicAssets：静态资产供给

`{ from, to }` 声明一个静态资产目录：

- **build**：把 `from` 目录整目录拷到产物根的 `to` 子路径（在 `public/` 拷贝之后）；
- **dev**：由中间件按同一 `to` 路径直接服务 `from` 目录，无需拷贝；
- **冲突即报错**：目标文件已存在（与 `public/` 产物或其他插件冲突）直接构建失败，不静默覆盖；
- **`from` 写法**：站点内联对象写相对 `oaspress.config.ts` 的路径（如 `./assets/heavy`）；npm 包以编译产物为基准——`fileURLToPath(new URL('./assets/heavy', import.meta.url))`，与安装位置无关。

npm 包的资产从哪来？依赖的发行目录里往往带着样式 / 字体 / wasm 等资产，tsc 只编译 TS 不拷资产——用构建脚本挑拣进自己的 `dist`（官方 katex 插件即此模式：构建脚本从 katex 发行目录挑拣 `katex.min.css` + `fonts/` 组装进 `dist/assets/katex/`）：

```js
// scripts/copy-assets.mjs —— package.json 的 "build": "tsc && node scripts/copy-assets.mjs"
import { copyFileSync, mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(import.meta.url)
// 条件解析到依赖发行入口，其所在目录即发行目录
const engineDist = path.dirname(require.resolve('heavy-engine'))

const target = path.join(packageRoot, 'dist', 'assets', 'heavy')
mkdirSync(target, { recursive: true })
copyFileSync(path.join(engineDist, 'heavy.css'), path.join(target, 'heavy.css'))
```

### markdownIt：选项透传

工厂函数的选项经 `md.use(插件, ...参数)` 透传给底层 markdown-it 插件——这是挂 markdown-it 生态现成插件的标准姿势：

```ts
import type { OaspressPlugin } from 'oaspress'
import someMdPlugin from 'some-md-plugin'

export interface MyPluginOptions {
  /** 透传给底层 markdown-it 插件的选项 */
  throwOnError?: boolean
}

export function myPlugin(options: MyPluginOptions = {}): OaspressPlugin {
  return {
    name: 'my-plugin',
    markdownIt(md) {
      // md.use 的第二个参数起原样传给 markdown-it 插件工厂
      md.use(someMdPlugin, options)
    },
  }
}
```

**CJS 依赖的解包注意**：部分 npm 包是 TS 编译的 CJS（`exports.default = fn` 形态）——Node ESM `import` 拿到的是整个 exports 对象，真函数在 `.default` 上，直接 `md.use(x)` 会报 `x.apply is not a function`。防御式解包（导入值本身就是函数时直用）：

```ts
const plugin =
  typeof imported === 'function'
    ? imported
    : ((imported as { default?: typeof imported }).default ?? imported)
```

官方 katex 插件里就有这段真实代码（解包 `@vscode/markdown-it-katex`）。把 `moduleResolution` 配成 `bundler`（见下节）能显著减少这类坑。

## 作者须知

### TypeScript：`moduleResolution` 建议 `bundler`

插件包的 `tsconfig.json` 建议：

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "strict": true,
    "skipLibCheck": true,
    "declaration": true,
    "declarationDir": "dist/types",
    "outDir": "dist",
    "rootDir": "src"
  },
  "include": ["src"]
}
```

- 插件产物最终经 oaspress 的 Vite 构建进入站点，`bundler` 的解析语义与打包器一致，最贴切；
- `moduleResolution: 'NodeNext'` 按 Node 运行时语义解析：遇到「TS 编译的 CJS 依赖」（`exports.default = fn` 形态）时，命名导入在运行时退化到 `default` 上、需手工解包（上一节 katex 的真实坑）；`bundler` 的互操作规则与打包器实际行为一致，这类坑显著减少；
- `module: 'ESNext'` 是 `bundler` 的配套要求（bundler 分辨策略只与 `ESNext` / `Preserve` 兼容）。

### 暗色跟随约定

- oaspress 的主题态由 `<html>` 上的 `dark` class 承载：`document.documentElement.classList.contains('dark')`；
- 凡「渲染结果依赖主题」的内容（图表配色、公式颜色等），把主题判断放在客户端脚本里：`MutationObserver` 监听 `<html>` 的 `class` 属性，暗色切换后重渲染（官方 mermaid 插件的做法）；
- 构建期产出的静态 HTML 无法感知主题——别在 SSR 阶段把主题相关的颜色写死。

### svg 无障碍 alt 约定

- 渲染产出的 svg 若带 `role="img"`，必须提供可及名：`<title>` 子元素或 `aria-label` 属性；
- 本生态约定：源内容行声明 `alt="替代文本"` → 构建期写进占位元素 `data-alt` → 客户端渲染完成后取 `data-alt` 注入 svg `<title>`；缺省回退「图表 + 内容类型」兜底文本；
- 官方 mermaid 插件完整走了这条链（围栏行 `alt="登录判断流程图"` → `data-alt` → svg `<title>`），照抄即可。

### 许可：依赖协议与 NOTICE

发布 npm 包前核对依赖的许可证：

- **MIT / Apache-2.0**：宽松协议，可直接依赖；分发物里保留版权与许可声明即可（`files` 里带上 LICENSE 文件）；
- **MPL-2.0**：文件级 copyleft——只有修改其源文件才需要公开该文件的修改版；只依赖、不改动其源码，你自己的代码不受传染；
- **带 NOTICE 文件的依赖**（Apache-2.0 项目常见）：分发物里保留 NOTICE 内容一并传递；
- 官方插件包 `license` 字段用 `MIT OR Apache-2.0` 双协议（SPDX 表达式写法），可参照；闭源分发或商用前按你的实际场景自行确认合规方式。

## 官方插件源码指路

四个官方插件包就是契约用法的完整参照（monorepo 内 `packages/` 目录，见 [GitHub 仓库](https://github.com/openappsys/oaspress)）：

- **`packages/plugin-mermaid`**：`clientScripts` + `markdownIt` 覆写 fence 渲染器 + `client.ts`（按需渲染、暗色跟随、svg `<title>` 注入、失败降级）——客户端渲染模式的全链路实现；
- **`packages/plugin-katex`**：`markdownIt` 注册第三方 markdown-it 插件 + env 置标 core rule + `pageHead` 按需注入 + `publicAssets` 供给资产 + `copy-assets` 构建脚本——构建期 SSR 模式的全链路实现；
- **`packages/plugin-d2`**：`markdownIt` fence + 构建期调用 d2 引擎渲染 SVG（亮暗双份）+ MPL-2.0 NOTICE 随包分发——构建期 SSR 集成外部引擎的形态；
- **`packages/plugin-chart`**：`markdownIt` 覆写 fence 渲染器直出 `<oas-chart>` 自定义元素——零客户端代码的纯语法适配形态（渲染由 oas-ui 组件承担）。

接入效果见[图表与数学公式](/guide/diagrams-math)（页面本身就是这四个插件的活示例）；契约语义的权威定义见[配置参考](/guide/configuration)的「插件与生命周期钩子」。
