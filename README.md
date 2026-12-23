# oaspress

原生、框架无关的文档站框架。输入 markdown 与一份 `oaspress.config.ts`，
输出静态 HTML / CSS + 原生 Web Components（壳层由 [oas-ui](https://oas-ui.dev/) 组件构成），
**客户端零框架运行时**——页面里没有任何组件库以外的 JS 框架。

## M0 能力范围

- **CLI**：`oaspress dev | build | preview`（默认端口 4180 / 4181，`--config` / `--port` 可调）；
- **配置**：`title` / `description` / `lang` / `nav` / `sidebar`（侧栏分组、当前页高亮、
  上一页 / 下一页按 sidebar 顺序推导）/ `locales`（仅保留字段，路由未实现）；
- **markdown 管线**：标题自动加 id 锚点并收集 h2/h3 目录；段落 / 列表 / 表格 / 行内代码 /
  引用；`::: tip / info / success / warning / danger / details 标题` 容器（渲染为
  oas-alert / oas-collapsible）；代码围栏构建期 Shiki 高亮（浅色 / 暗色双主题静态 HTML，
  前端不加载 markdown-it / shiki）；
- **`<oaspress-demo>`**：示例容器。构建期把示例块源码捕获并注入 `data-source`（base64，
  不依赖运行时序列化），运行期提供标题栏 + 查看源码（`oas-code`，自带复制）；
- **壳层**：`oas-app-bar` 顶栏、`oas-sidebar` 侧栏、`oas-anchor` 页内目录、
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
  sidebar: [
    { text: '指南', items: [{ text: '介绍', link: '/' }] },
    { text: '示例', items: [{ text: '组件演示', link: '/components/demo' }] },
  ],
} satisfies DocsConfig
```

约定：`contentDir`（默认 `.`）下每个 `*.md` 是一个页面——`index.md` → `/`，
`components/demo.md` → `/components/demo`；`assets/client.ts` 是框架注入的客户端入口
（注册 oas-ui 组件、载入 `@oas-ui/theme` token 与站点样式、主题切换与侧栏导航行为）。
客户端入口必须用**子路径按需导入**（如 `import '@oas-ui/ui/basic/button'`），
禁止全量入口 `import '@oas-ui/ui'`——build 有门禁会拒绝构建。

## 非目标（M0 不做）

搜索、多语言路由、版本化、插件系统、MDX/组件式 markdown 扩展、sitemap / llms 等输出、
代码块行级高亮指令。这些属于后续里程碑。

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
