# oaspress

原生、框架无关的文档站框架。输入 markdown 与一份 `oaspress.config.ts`，
输出静态 HTML / CSS + 原生 Web Components（壳层由 [oas-ui](https://oas-ui.dev/) 组件构成），
**客户端零框架运行时**——页面里没有任何组件库以外的 JS 框架。

## M0 能力范围

- **CLI**：`oaspress dev | build | preview`（默认端口 4180 / 4181，`--config` / `--port` 可调）；
- **配置**：`title` / `description` / `lang` / `nav` / `sidebar`（侧栏分组、当前页高亮、
  上一页 / 下一页按 sidebar 顺序推导）/ `footer`（页脚文案与链接）/ `locales`（仅保留字段）；
- **markdown 管线**：标题自动加 id 锚点并收集 h2/h3 目录；段落 / 列表 / 表格 / 行内代码 /
  引用；`::: tip / info / success / warning / danger / details 标题` 容器（渲染为
  oas-alert / oas-collapsible）；代码围栏构建期 Shiki 高亮（浅色 / 暗色双主题静态 HTML，
  前端不加载 markdown-it / shiki）；
- **代码块增强**（构建期注入类名 / 结构，交互由站点客户端事件委托承担，SPA 换页后同样生效）：
  - 顶部条：语言标签 + 复制按钮（`navigator.clipboard`，成功 / 失败文案反馈）；
  - 行高亮：meta `{1,3-5}` 或行尾注释 `// [!code highlight]`（独立成行的注释标记作用于下一行）；
  - 行聚焦：meta `focus={2,4-5}` 或注释 `// [!code focus]`（非聚焦行降透明度）；
  - diff 标记：meta `diff`（行首 `+` / `-` 渲染增 / 删底色，内容原样保留）、
    meta `add={1,3}` / `remove={2}`，或注释 `// [!code ++]` / `// [!code --]`（标记被移除）；
  - 行号：meta `line-numbers`（CSS counter 实现，构建期零 JS）；
  - 语法可组合：`​```ts diff line-numbers {1,3}`；
- **导航辅助**：面包屑（`oas-breadcrumb`，由 sidebar / nav 推导「首页 / 分组 / 页面」，
  随 SPA 内容区换页更新）；页脚（`config.footer`，静态壳层）；回到顶部（`oas-back-top`）；
- **404 页**：build 产出 `dist/404.html`（同壳层）；preview 对未知页面路由返回
  404 状态并回退该页；dev 同样返回同构 404 页；
- **自定义页面**：content 目录下的 `.html` 文件直接作为页面——可选 frontmatter
  （title / description），正文原样放进 `.docs-content`（可写原生元素与 `<script>`，
  SPA 换页后脚本重新执行），与 markdown 页一视同仁：参与侧栏 active、上下页推导、
  面包屑与 SPA 路由（sidebar 按 link 配置）；
- **`<oaspress-demo>`**：示例容器。构建期把示例块源码捕获并注入 `data-source`（base64，
  不依赖运行时序列化），运行期提供标题栏 + 查看源码（`oas-code`，自带复制）；
- **壳层**：`oas-app-bar` 顶栏、`oas-sidebar` 侧栏、`oas-anchor` 页内目录、
  `oas-breadcrumb` 面包屑、`oas-back-top` 回到顶部、
  `oas-switch` 深色模式开关（`html.dark`，遵循 oas-ui 主题约定，localStorage 持久化）；
- **dev**：Vite dev server 中间件实时渲染 markdown 路由，md 变更整页刷新；
- **build / preview**：产出 `dist`（每页 `index.html` + 带 hash 的 `assets/`，
  基础 title / description SEO 标签），preview 用内置 Node 静态服务器。

## 快速开始

要求 Node >= 26、pnpm >= 12。

```bash
pnpm install
pnpm build      # 构建框架包 + 示例站（产出 docs/dist）
pnpm preview    # http://localhost:4181 预览构建产物
pnpm dev        # http://localhost:4180 开发模式（md 改动整页刷新）
pnpm typecheck
```

仓库结构：

```
packages/oaspress/   框架包（npm 包名 oaspress，bin: oaspress）
  src/cli.ts         CLI 入口（dev / build / preview）
  src/config.ts      加载 oaspress.config.ts（Node 原生 TypeScript）
  src/markdown.ts    markdown-it + 容器插件 + 标题锚点 + Shiki 构建期高亮
  src/toc.ts         标题 slug 与去重
  src/demo-source.ts 构建期 <oaspress-demo> 源码捕获
  src/layout.ts      HTML 模板（壳层组件 + JSON 属性传参）
  src/ssg.ts         扫描内容 → 渲染 → Vite 产出客户端资源 → 写 dist
  src/dev.ts         Vite dev server + markdown 路由中间件
  src/preview.ts     内置静态 preview 服务器
docs/                自托管示例站（消费者）：oaspress.config.ts + markdown + assets/client.ts
```

配置示例（`docs/oaspress.config.ts`）：

```ts
import type { DocsConfig } from 'oaspress'

export default {
  title: 'OASPress',
  description: '站点描述',
  nav: [{ text: '首页', link: '/' }],
  sidebar: [
    { text: '指南', items: [{ text: '介绍', link: '/' }] },
    { text: '示例', items: [{ text: '组件演示', link: '/components/demo' }] },
  ],
  footer: {
    text: '页脚文案',
    links: [{ text: '组件演示', link: '/components/demo' }],
  },
} satisfies DocsConfig
```

约定：`contentDir`（默认 `.`）下每个 `*.md` 是一个页面——`index.md` → `/`，
`components/demo.md` → `/components/demo`；每个 `*.html`（自定义页，跳过 `dist` /
`node_modules` 等目录）同理——`custom-page.html` → `/custom-page`，正文原样进入
`.docs-content`，可写原生元素与 `<script>`（SPA 换页后重新执行）；
`assets/client.ts` 是框架注入的客户端入口
（注册 oas-ui 组件、载入 `@oas-ui/theme` token 与站点样式、主题切换与侧栏导航行为）。
客户端入口必须用**子路径按需导入**（如 `import '@oas-ui/ui/basic/button'`），
禁止全量入口 `import '@oas-ui/ui'`——build 有门禁会拒绝构建。

## 代码块语法速查

写在围栏语言名后面（空格分隔），可组合：

| 语法 | 效果 |
| --- | --- |
| ```` ```ts {1,3-5} ```` | 行高亮（也可行尾 `// [!code highlight]`；独占一行时作用于下一行） |
| ```` ```ts focus={2,4-5} ```` | 行聚焦，非聚焦行降透明度（也可行尾 `// [!code focus]`） |
| ```` ```ts diff ```` | 行首 `+` / `-` 的行渲染增 / 删底色，内容原样保留 |
| ```` ```ts add={1,3} remove={2} ```` | 按行号标增 / 删（也可行尾 `// [!code ++]` / `// [!code --]`，标记被移除） |
| ```` ```ts line-numbers ```` | 显示行号（CSS counter，构建期零 JS） |

语言名也可以直接用 `diff`（Shiki diff 语法着色 + 增 / 删底色）。

## 非目标（M0 不做）

搜索、多语言路由、版本化、插件系统、MDX/组件式 markdown 扩展、sitemap / llms 等输出。
这些属于后续里程碑。

## 已知限制（当前实现）

- 容器不支持嵌套（`:::` 内再写 `:::`）；
- `<oaspress-demo>` 的开标签与闭标签需各独占一行（内容行不限；行内正文提及该标签不受影响）；
- dev 模式高亮语言在启动时收集，新增未用过的语言需重启 dev；
- 配置文件变更需重启 dev；`locales` / 多语言路由仅保留配置字段；
- 构建产物资源为页面相对路径，页面间路由为站点根绝对路径——通过 `oaspress preview`
  或任意静态服务器访问；`file://` 直接双击打开时静态 HTML 可见，但组件脚本与路由跳转
  需要一个 http 服务（浏览器对 file:// 下 module script 的 CORS 限制）；
- dev 模式首帧样式由 `/docs.css`（主题 token + 站点样式合成）承担，Vite 还会为 client.ts
  里的 CSS import 再注入一份 style，二者重复但无害。

## 许可

MIT。
