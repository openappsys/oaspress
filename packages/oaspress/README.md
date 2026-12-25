# oaspress

原生、框架无关的文档站框架：输入 Markdown 与一份 `oaspress.config.ts`，构建期输出静态 HTML / CSS 与原生 Web Components（壳层由 `@oas-ui/ui` 组件构成），**客户端零前端框架运行时**。

## 安装

```bash
pnpm add -D oaspress
```

环境要求：Node `>=26`、pnpm `>=12`。

Peer 依赖（宿主需自行安装）：

- `@oas-ui/ui`（侧栏 SSR 渲染依赖 `oas-sidenav`，需使用包含该组件的正式版本，如 `>=2.7.3`）
- `@oas-ui/theme`、`@oas-ui/icons`（`>=2.7.0`）
- `typescript`（可选，`>=5.6`）

> 版本说明：`@oas-ui/ui` peer 下界在 `oas-ui@2.7.3` 发布时同步收紧至 `>=2.7.3`；若使用当前仓库本地未发布构建，请确保已先构建 `@oas-ui/ui` 的 `dist`。

## CLI

```bash
oaspress dev     [--config <path>] [--port <n>] [--host <addr>]   # 开发服务器（默认端口 4180）
oaspress build   [--config <path>]                                # 构建静态站点到输出目录
oaspress preview [--config <path>] [--port <n>] [--host <addr>]   # 预览构建产物（默认端口 4181）
```

- `--host <addr>`：监听地址，默认 `'localhost'`（仅本机回环）；`--host 0.0.0.0` 或裸 `--host` 开放局域网访问，`--host` 优先于配置的 `host`。
- 在 `package.json` scripts 里配置好后直接用 `pnpm dev` / `pnpm build` / `pnpm preview` 调用即可。

## 配置示例

`oaspress.config.ts`（经 Vite `loadConfigFromFile` 打包加载，支持标准 TypeScript 与本地相对模块 import；dev 下改配置或其本地依赖文件自动重建 server 并刷新页面，配置写坏时保留当前服务仅告警）：

```ts
import type { DocsConfig } from 'oaspress'

export default {
  title: '我的文档站',
  description: '框架无关的文档站',
  siteUrl: 'https://oaspress.dev',
  lang: 'zh-CN',
  sidebar: [
    { text: '指南', items: [{ text: '介绍', link: '/' }] },
  ],
} satisfies DocsConfig
```

完整配置字段、页面骨架（`shellLayout`）、边距间距（`spacing`）、侧栏连接线（`sidebarTreeLines`）、顶栏切换外观（`langSwitch` / `themeSwitch` / `switchTrigger`）与多语言说明见仓库根 [README](https://github.com/openappsys/oaspress#readme)。

## 编程接口

包根导出 `DocsConfig` 等类型以及 `loadConfig`、`buildSite`、`startDevServer`、`startPreviewServer` 等接口（详见 `dist/types/index.d.ts`）。

## 许可

MIT 或 Apache-2.0（任选其一），见 `LICENSE-MIT` 与 `LICENSE-APACHE`。
