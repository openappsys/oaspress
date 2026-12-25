---
title: 快速开始
description: 安装 oaspress、准备壳层模板与依赖、写出第一份配置并启动 dev / build / preview
---

# 快速开始

oaspress 是一个原生、框架无关的文档站框架：你编写 Markdown（或原生 HTML 页面）和一份 `oaspress.config.ts`，构建期输出完整的静态 HTML、CSS 与少量原生模块脚本，壳层使用 oas-ui 的 Web Components，客户端不加载任何前端框架运行时，也不加载 Markdown 解析器或代码高亮器。

## 环境要求

- **Node.js `>= 26`**：配置文件 `oaspress.config.ts` 由 Node 原生 TypeScript 加载，不经过 tsc 预编译。
- **pnpm `>= 12`**（也可以用 npm 等包管理器，仓库示例统一使用 pnpm workspace）。

::: warning 配置文件只能写「可擦除」的 TypeScript 语法
Node 原生加载 TypeScript 时只做类型擦除。可以写类型标注、`import type { ... }` 和 `satisfies DocsConfig`，**不要**写 `enum`、`namespace`、构造器参数属性或依赖代码生成才存在的运行时语法。加载失败时 CLI 会给出明确原因。
:::

## 依赖与版本说明

| 包名 | 作用 | 版本要求与说明 |
| --- | --- | --- |
| `oaspress` | 框架本体（npm 包名；CLI 命令名仍为 `oaspress`） | 当前版本 `0.1.0`；导出 `DocsConfig` 等类型与编程接口 |
| `@oas-ui/ui` | 壳层与正文的 Web Components | 侧栏使用 `oas-sidenav`，需要包含该组件的版本（自 **`2.7.3`** 起提供正式版） |
| `@oas-ui/theme` | 设计 token 主题 CSS（含浅色 / 深色变量） | 与 `@oas-ui/ui` 同代版本（dev 下主题 CSS 与皮肤层从这里解析） |
| `@oas-ui/icons` | 内置图标注册表（侧栏图标、顶栏图标按钮） | 与 `@oas-ui/ui` 同代版本 |
| `@oas-ui/i18n` | 组件内置文案多语言切换（模板搜索脚本用到） | 使用模板 `assets/search.ts` 时需要（引用 `@oas-ui/i18n/registry`） |
| `typescript` | 类型检查（`tsc --noEmit`） | peer 声明 `>= 5.6`（可选但推荐安装） |


## 起步方式一：以仓库模板起步（当前推荐）

当前 `oaspress` 把壳层样式与客户端引导脚本作为模板文件放在内容目录的 `assets/` 下（npm 包负责构建、配置、CLI 与服务器引擎）。因此**复制模板的 `assets/` 起步是最快、最完整的方式**，不用手写壳层交互。

克隆仓库（或把仓库 `docs/` 目录作为你的站点目录复制走），目录结构如下：

```text
my-docs/
├── oaspress.config.ts      # 站点配置（default 导出 DocsConfig）
├── package.json            # 声明依赖与 dev / build / preview 脚本
├── tsconfig.json           # 对配置文件与 assets/*.ts 做类型检查
├── public/                 # 纯静态资源（favicon、og:image、CNAME 等，原样复制进产物）
│   ├── favicon.svg
│   └── og-image.png
├── index.md                # 首页（路由 /）
├── guide/                  # 指南页目录（guide/xxx.md → /guide/xxx）
├── components/
│   └── demo.md             # /components/demo
├── custom-page.html        # 自定义原生 HTML 页（路由 /custom-page）
├── en/                     # 非 root 语言目录（en/index.md → /en）
│   ├── index.md
│   └── guide/
└── assets/                 # 站点客户端入口与壳层样式（固定从 contentDir 解析）
    ├── client.ts           # 客户端入口（框架约定的固定路径 assets/client.ts）
    ├── site.css            # 壳层布局、排版、代码块与主题变量样式
    ├── router.ts           # SPA 路由、head/壳层同步与换页事件
    ├── search.ts           # 搜索弹层与 Pagefind 加载、i18n 文案同步
    ├── demo-element.ts     # 可选：<oaspress-demo> 示例块组件定义
    └── scripts/            # 可选：页面级模块脚本（被正文 script src 引用）
```

`package.json` 的最小脚本配置：

```json
{
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "oaspress dev",
    "build": "oaspress build",
    "preview": "oaspress preview",
    "typecheck": "tsc --noEmit"
  }
}
```

在本仓库内直接体验模板：

```bash
pnpm install
pnpm build      # 构建框架包 + 示例站，产物写入 docs/dist
pnpm dev        # http://localhost:4180 启动开发服务器
pnpm preview    # http://localhost:4181 预览构建产物
```

## 起步方式二：在已有项目中引入 npm 包

如果你的文档目录已经在另一个仓库里，可以安装框架包与 peer 依赖，再把壳层资产模板复制进内容目录：

```bash
# 安装构建引擎（devDependency）与 oas-ui 相关依赖
pnpm add -D oaspress typescript
pnpm add @oas-ui/ui @oas-ui/theme @oas-ui/icons @oas-ui/i18n
```

然后完成三步：

1. **准备内容目录（`contentDir`）**：在内容目录下放置 `index.md` 与你的指南目录。
2. **复制壳层资产到 `contentDir/assets/`**：从本仓库 `docs/assets/` 复制 `client.ts`、`router.ts`、`search.ts`、`site.css`（需要示例块时连同 `demo-element.ts` 一起复制）到内容目录的 `assets/` 下，并确保 `package.json` 能解析 `@oas-ui/theme`（dev 服务器会从内容目录的 `package.json` 位置解析主题 CSS）。
3. **写 `oaspress.config.ts` 并用 `--config` 指定位置**：若配置文件放在项目根目录而内容在 `docs/`，在配置里设 `contentDir: 'docs'`（`contentDir` 与 `outDir` 始终相对**配置文件所在目录**解析，不是相对当前 shell 目录）。

::: danger 别漏掉 `assets/client.ts` 与 `assets/site.css`
- 构建时框架固定读取 `<contentDir>/assets/client.ts` 作为 Vite 客户端打包入口；文件缺失会导致 Vite 构建失败或报「构建产物缺少客户端入口」。
- `assets/client.ts` 中必须保留按需导入 `@oas-ui/theme` 与 `./site.css` 以及壳层所需组件（模板里已写好）。正文里用到的 Markdown 容器（`oas-alert`、`oas-collapsible`）也依赖 `client.ts` 中的组件注册，删掉对应 import 后容器标签会退化为未升级的自定义元素。
- **当前版本边界**：`oaspress` 的 npm 包暂未内置 `site.css` / `client.ts` 等模板文件，`pnpm add` 后仍需从本仓库模板复制这些资产。后续内置模板或提供脚手架命令后会再简化这一步。
:::

### 按需注册正文组件

`assets/client.ts` 顶部用子路径导入需要的组件，保持客户端包精简：

```ts
import '@oas-ui/icons/register'        // 内置图标（侧栏 icon、顶栏图标）
import '@oas-ui/ui/feedback/alert'     // Markdown 容器 ::: tip / warning 等使用
import '@oas-ui/ui/data/collapsible'   // Markdown 容器 ::: details 使用
import '@oas-ui/ui/basic/button'       // 正文示例里的按钮
import '@oas-ui/ui/form/input'         // 你在正文里新用到的其他组件
import '@oas-ui/theme'                 // 主题 token
import './site.css'                    // 站点壳层与排版样式
```

::: tip 全量入口导入门禁
构建期会扫描 `assets/client.ts` 和所有页面级模块脚本，默认禁止直接 `import ... from '@oas-ui/ui'`（精确匹配全量入口字符串），命中即终止构建并提示改为子路径导入。只有明确需要整库注册的站点（如组件库自身的文档站）才在配置中设 `allowBarrelImport: true` 跳过门禁。
:::

## 最小配置文件

`oaspress.config.ts` 必须 `default` 导出包含 `sidebar` 数组的对象：

```ts
import type { DocsConfig } from 'oaspress'

export default {
  title: '我的文档',
  description: '使用 oaspress 构建的文档站',
  lang: 'zh-CN',
  siteUrl: 'https://oaspress.dev',
  nav: [
    { text: '首页', link: '/' },
    { text: '快速开始', link: '/guide/getting-started' },
  ],
  sidebar: [
    {
      text: '指南',
      items: [
        { text: '介绍', link: '/' },
        { text: '快速开始', link: '/guide/getting-started' },
      ],
    },
  ],
  footer: {
    text: 'Built with oaspress',
    links: [{ text: '快速开始', link: '/guide/getting-started' }],
  },
} satisfies DocsConfig
```

## CLI 参考

框架提供 `oaspress` 命令（在 `package.json` 中安装后会链接到 `node_modules/.bin/oaspress`）：

```bash
oaspress dev     [--config <path>] [--port <n>] [--host <addr>]
oaspress build   [--config <path>]
oaspress preview [--config <path>] [--port <n>] [--host <addr>]
```

| 参数 | 适用命令 | 默认值与行为 |
| --- | --- | --- |
| `--config <path>` | 全部三个命令 | 指定配置文件路径；缺省在当前工作目录查找 `oaspress.config.ts` |
| `--port <n>` | `dev` / `preview` | 监听端口，`1`–`65535` 整数，非法端口抛错；`dev` 默认 `4180`，`preview` 默认 `4181` |
| `--host <addr>` | `dev` / `preview` | 监听地址，默认 `'localhost'`（仅本机回环）；**裸 `--host`（后无值或下一个参数是另一个 `--选项`）等价 `--host 0.0.0.0`** |
| `--help` / `-h` | 全局 | 打印用法说明（在子命令位置以外作为首个参数传入） |

优先级：`--port` 与 `--host` CLI 参数优先于配置文件中的 `host`；`build` 不使用端口。`dev` 与 `preview` 都支持通过 `host` 配置或 `--host` 开放局域网访问——局域网其他设备打不开时，检查操作系统防火墙是否放行对应 TCP 端口入站（示例地址可写 `192.0.2.10` 这类文档保留地址进行配置演练）。

## 文件与路由映射

扫描内容目录时只收集 `.md` 和 `.html` 文件，并跳过 `node_modules`、`.git`、`dist` 与 `public` 目录。目录末尾的 `index` 段会归一掉：

| 内容目录中的文件 | 生成的路由 | 构建写入的 HTML |
| --- | --- | --- |
| `index.md` | `/` | `<outDir>/index.html` |
| `guide/getting-started.md` | `/guide/getting-started` | `<outDir>/guide/getting-started/index.html` |
| `guide/index.md` | `/guide` | `<outDir>/guide/index.html` |
| `custom-page.html` | `/custom-page` | `<outDir>/custom-page/index.html` |
| `en/index.md`（配置 `locales.en` 时） | `/en` | `<outDir>/en/index.html` |
| `en/guide/getting-started.md` | `/en/guide/getting-started` | `<outDir>/en/guide/getting-started/index.html` |

写入的侧边栏与导航链接使用上面「生成的路由」（如 `/guide/getting-started`，不带 `.md` 后缀）。非默认语言的路由由语言前缀段（如 `/en`）加上内部相对路由组成。

## 下一步

- 阅读 [配置参考](/guide/configuration)，了解全部 `DocsConfig` 字段、间距、骨架与多语言配置。
- 阅读 [页面编写](/guide/authoring)，查看 frontmatter、容器、代码块增强、组件示例与页面脚本写法。
- 阅读 [构建与部署](/guide/deployment)，了解产物清单、SEO 与静态托管配置。
- 打开 [组件演示](/components/demo)，查看高亮、容器与 oas-ui 组件的真实效果。
