---
title: '介绍'
description: oaspress —— 原生、框架无关的内容站框架（文档 / 博客 / API 参考）示例站
---

# 介绍

oaspress 是一个**原生、框架无关**的内容站框架，面向文档、博客与 API 参考类内容站：输入 markdown，输出静态 HTML + 原生
Web Components（壳层由 [oas-ui](https://oas-ui.dev/) 组件构成），客户端零框架运行时。
支持 `oaspress build` 全量静态产出与 `oaspress serve` 按需 SSR 双模部署；博客体系已内置（`blog` 配置），
OpenAPI 接口文档生成列入后续规划（见[非目标与路线图](/guide/roadmap)）。

## 特性

- **markdown 进、静态 HTML 出**：构建期完成全部渲染，前端不加载 markdown 解析器；
- **构建期代码高亮**：代码围栏由 Shiki 在构建时高亮为静态 HTML（浅色 / 暗色双主题），
  支持行高亮 / 行聚焦 / diff 标记 / 行号与复制按钮（语法见[页面编写](/guide/authoring)）；
- **标题锚点**：h2 / h3 自动加 id，悬停浮现锚点链接，点击直达本节；
- **内容容器**：`::: tip / warning / danger / details` 渲染为 oas-ui 提示与折叠组件；
- **壳层即组件**：顶栏、侧栏、页内目录、面包屑、主题三态（跟随系统 / 浅色 / 深色）、
  版本徽标、回到顶部全部是 oas-ui 自定义元素或主题 token 样式；
- **自定义页面**：content 目录里的 `.html` 文件直接作为页面，套同一壳层并参与路由与侧栏；
- **SEO 与发现性**：构建期补全 canonical / Open Graph（含 `og:image` 分享图）/ Twitter card /
  JSON-LD（WebPage + WebSite + BreadcrumbList 面包屑），产出 `sitemap.xml`、`robots.txt`
  与 `llms.txt` / `llms-full.txt` / 每页 markdown 镜像（见[配置参考](/guide/configuration)与[构建与部署](/guide/deployment)）。

::: tip 本地预览与多语言
- 本仓库本地预览：在仓库根目录运行 `pnpm dev`，浏览器打开 `http://localhost:4180`
  即可预览本站；改任何 `.md` 文件，当前页面会原地热更新（保留滚动位置，不整页刷新），
  dev 下站内搜索同样可用（索引在后台自动重建）。从零搭自己的站点见[快速开始](/guide/getting-started)。
- 多语言：`/` 为简体中文，`/en` 为英文，`/ar` 为阿拉伯语（RTL），
  顶栏语言切换器通过 SPA 路由在译文间跳转。
:::

::: details 它是怎么工作的
构建流程分三步：扫描内容目录的 markdown → markdown-it 渲染（标题锚点、容器、
构建期高亮）→ 套 layout 模板写出 `dist`。客户端资源由 Vite 打包，产物只有
静态 HTML / CSS / 少量原生 TS 模块。
:::

## 下一步

- [快速开始](/guide/getting-started)：安装依赖、准备模板资产、第一份配置与 CLI 用法。
- [配置参考](/guide/configuration)：`DocsConfig` 全部字段、骨架、间距、多语言与 SEO 选项。
- [页面编写](/guide/authoring)：frontmatter、内容容器、代码块语法与页面脚本。
- [构建与部署](/guide/deployment)：产物清单、SEO / llms 文件与 GitHub Pages / Nginx 部署。
- [自定义页面](/custom-page)：原生 HTML 页面与页面级模块脚本示例。
