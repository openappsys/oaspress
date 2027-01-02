---
title: 博客
description: posts 目录约定的博客体系——文章 frontmatter、列表分页、标签归档、RSS 2.0 feed、草稿语义与多语言正交
---

# 博客

`oaspress` 内置博客体系（v0.1.3）：在内容目录约定一个文章目录，即得到文章页、按日期倒序的列表分页、标签归档和 RSS 2.0 feed——构建期静态产出，零客户端运行时增量。dev / serve / build 三态同一渲染核，行为一致。

## 开启

```ts
export default {
  // ...
  blog: {}, // 即开启；未配置 = 关闭（posts/ 目录按普通页面路由，行为不变）
}
```

| 字段 | 缺省 | 说明 |
| --- | --- | --- |
| `dir` | `'posts'` | 文章目录名（相对 contentDir；多语言站点每语言独立 `<locale>/<dir>/`） |
| `postsPerPage` | `10` | 列表页每页文章数 |
| `rss` | `true` | 产出 RSS 2.0 feed（`siteUrl` 未配置时自动跳过并告警） |
| `rssLimit` | `20` | feed 收录最新 N 篇 |

## 写文章

在 `posts/` 目录放 markdown 文件（每篇一篇）：

```markdown
---
title: 发布 v0.1.3
date: 2027-01-15
tags: [发布, 运维]
description: 可选摘要；缺省自动取正文首段纯文本
slug: 可选路由覆写   # 缺省取文件名
---

正文（首个 `#` 前的段落会被当作摘要候选，建议直接用 frontmatter title 作为文章标题——
文章页自动渲染标题 h1，正文无需重复书写）。
```

- **`date` 必填**：缺失或非法时构建启动期报错并指出文件路径；接受 ISO 日期字符串与 YAML date。
- **`draft: true`**：草稿。`build` / `serve`（生产语义）整条排除——页面、列表、feed、sitemap、llms 均不产出；`dev` 照常渲染并带「草稿」徽标与 `noindex`，便于本地预览。
- **`tags`**：标签数组，构建期去重保序。

## 路由形态

| 页面 | 路由 |
| --- | --- |
| 文章 | `/posts/<slug>`、多语言 `/<locale>/posts/<slug>` |
| 列表 | `/posts`（第 1 页）、`/posts/page/2` … |
| 标签 | `/posts/tags/<tag>`（中文等 Unicode 标签自动百分号编码） |
| feed | `/rss.xml`、多语言 `/<locale>/rss.xml` |

文章页带标题 h1、日期与标签 meta 块、按日期排序的上一篇 / 下一篇。列表页与标签页不进 llms 收录；列表分页页（`/page/n`）不进 sitemap（canonical 语义集中第 1 页）。配置 siteUrl 时，站点全部页面的 head 自动注入对应语言的 feed autodiscovery 链接（siteUrl 未配置则跳过 feed 产出并告警，head 不注入）。

## 多语言

`<locale>/<dir>/` 下的文章归属对应语言：每语言有独立的列表页、标签页与 feed，互不串内容；某语言没有文章则不产出空壳路由。文章不进侧栏——博客与文档导航分离，文章页之间以日期序上下页串联。

## 已知口径

- 有 date 即发布：未来日期文章不做隐藏门控（需要定时发布语义时用 `draft` 手动控制）。
- **草稿也需要 `date`**：`draft: true` 的文章缺 date 同样构建报错（校验对全量文章一视同仁）。
- **日期呈现按 UTC 日历日**：`date: 2027-01-15` 这类纯日期串精确原样；带时间的 datetime（如 `2027-01-15 00:30`）按 UTC 折算日历日，跨时区可能显示差一天——建议日期一律用纯日期串。
- 列表页模板暂不可自定义（路线图候选）；Atom / JSON Feed 未内置（RSS 2.0 为通行标准，架构留位）。
