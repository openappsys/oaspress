---
title: 快速开始
description: 安装 oaspress、准备壳层模板与依赖、写出第一份配置并启动 dev / build / preview
---

# 快速开始

oaspress 是一个原生、框架无关的文档站框架：你编写 Markdown（或原生 HTML 页面）和一份 `oaspress.config.ts`，构建期输出完整的静态 HTML、CSS 与少量原生模块脚本，壳层使用 oas-ui 的 Web Components，客户端不加载任何前端框架运行时，也不加载 Markdown 解析器或代码高亮器。

## 环境要求

- **Node.js `^22.18.0 || ^24.0.0 || >=26.0.0`**（支持 22 / 24 LTS 线与 26+；配置文件经 Vite `loadConfigFromFile` 打包执行，无需手动预编译）。
- **pnpm `>= 12`**（也可以用 npm 等包管理器，仓库示例统一使用 pnpm workspace）。

::: tip 配置文件支持标准 TypeScript 与本地模块拆分
`oaspress.config.ts` 经 Vite 官方配置加载器打包后执行，可正常使用类型标注、`import type`、`satisfies DocsConfig`，也可以 `import` 本地辅助配置文件拆分大型配置。dev 下修改配置文件或其 import 的本地依赖文件会自动重载并刷新页面。
:::

## 依赖与版本说明

| 包名 | 作用 | 版本要求与说明 |
| --- | --- | --- |
| `oaspress` | 框架本体（npm 包名；CLI 命令名仍为 `oaspress`） | 当前版本 `0.1.0`；导出 `DocsConfig` 等类型与编程接口 |
| `@oas-ui/ui` | 壳层与正文的 Web Components | 侧栏使用 `oas-sidenav`，需要包含该组件的版本（自 **`2.7.3`** 起提供正式版） |
| `@oas-ui/theme` | 设计 token 主题 CSS（含浅色 / 深色变量） | 与 `@oas-ui/ui` 同代版本（dev 下主题 CSS 与皮肤层从这里解析） |
| `@oas-ui/icons` | 内置图标注册表（侧栏图标、顶栏图标按钮） | 与 `@oas-ui/ui` 同代版本 |
| `@oas-ui/i18n` | 组件内置文案多语言切换（客户端运行时用到） | 框架客户端运行时的搜索弹层与组件内置文案语言同步 |
| `typescript` | 类型检查（`tsc --noEmit`） | peer 声明 `>= 5.6`（可选但推荐安装） |


## 起步方式一：脚手架 init（推荐）

框架 CLI 内置非交互脚手架，直接生成一个零客户端文件的完整站点骨架
（客户端运行时与基线样式由 `oaspress` 包内置；生成的站点不含任何
`assets/client.ts` / `assets/site.css`）：

```bash
oaspress init my-docs --title 我的文档站
cd my-docs
pnpm install
pnpm dev        # http://localhost:4180
```

- `dir` 缺省为当前目录；`--title` 缺省取目标目录名；
- `--force` 才允许覆盖已存在的同名目标文件（不带 `--force` 时先整批检查，
  发现冲突直接报错退出、零落盘）；
- 生成的 `package.json` 依赖版本从框架包自身 version 与 `peerDependencies` 派生；
- 需要自定义外观时新建 `assets/site.css` 纯 CSS 覆写即可（见包级 README）。

## 起步方式二：以仓库模板起步

自建站也可以复制本仓库 `docs/` 目录作为站点目录（构建、配置、CLI 与服务器
引擎由 npm 包负责；壳层客户端运行时与基线样式已内置在包内，站点侧无需复制
任何客户端文件）。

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
└── assets/                 # 可选：站点级客户端文件（固定从 contentDir 解析）
    ├── site.css            # 可选：站点样式覆写（排在包内基线样式之后加载）
    ├── client.ts           # 可选：高级自定义客户端入口（缺省用包内运行时）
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

## 起步方式三：在已有项目中引入 npm 包

如果你的文档目录已经在另一个仓库里，只需安装框架包与 peer 依赖——客户端运行时
与基线样式已内置在 `oaspress` 包内，`contentDir` 下写 `.md` / `.html` 即可：

```bash
# 安装构建引擎（devDependency）与 oas-ui 相关依赖
pnpm add -D oaspress typescript
pnpm add @oas-ui/ui @oas-ui/theme @oas-ui/icons @oas-ui/i18n
```

然后完成两步：

1. **准备内容目录（`contentDir`）**：在内容目录下放置 `index.md` 与你的指南目录。框架自动加载包内客户端运行时（组件按需注册、SPA 路由、搜索、主题切换）与基线样式，并确保 `package.json` 能解析 `@oas-ui/theme`（dev 服务器会从内容目录的 `package.json` 位置解析主题 CSS）。
2. **写 `oaspress.config.ts` 并用 `--config` 指定位置**：若配置文件放在项目根目录而内容在 `docs/`，在配置里设 `contentDir: 'docs'`（`contentDir` 与 `outDir` 始终相对**配置文件所在目录**解析，不是相对当前 shell 目录）。

::: tip 可选的覆写与自定义出口
- **样式覆写**：放 `assets/site.css`（可选）——排在包内基线样式之后加载，纯 CSS
  覆写（改 CSS 变量 / 覆盖选择器），无需复制框架文件。
- **高级自定义客户端入口**：放 `assets/client.ts`（可选）——接管客户端 JS 启动逻辑，
  可与包内启动函数组合，并追加站点自有扩展（基线样式与 `assets/site.css` 仍自动加载）：

  ```ts
  import { bootDocsClient } from 'oaspress/client'

  await bootDocsClient()
  // 此处注册站点自有扩展（自定义元素、事件监听等）
  ```

  存在该文件时框架不再隐式调用 `bootDocsClient()`，只接管 JS 启动编排（基线样式仍由
  `/docs.css` 与构建样式表自动提供，`site.css` 照常覆写，不会裸奔）。
:::

### 正文组件的按需加载

框架客户端运行时对正文里出现的组件**按 DOM 实际出现情况按需加载升级**
（`oas-alert` / `oas-collapsible` / `oas-tabs` / `oas-code` / `oas-button` /
`oas-dropdown` / `oas-select` 等），SPA 换页到新页面时同样自动加载——正文里直接
写 `<oas-*>` 标签即可，无需手工维护组件注册清单。壳层首屏必需件（`oas-app-bar` /
`oas-sidenav` / `oas-anchor` / `oas-breadcrumb`）随包内运行时静态加载，首帧无抖动。

::: tip 全量入口导入门禁
构建期会扫描站点自定义 `assets/client.ts`（若提供）和所有页面级模块脚本，默认禁止直接 `import ... from '@oas-ui/ui'`（精确匹配全量入口字符串），命中即终止构建并提示改为子路径导入。只有明确需要整库注册的站点（如组件库自身的文档站）才在配置中设 `allowBarrelImport: true` 跳过门禁。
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
