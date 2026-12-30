# 安全策略

中文 | [English](#english)

## 支持版本

OASPress 处于 1.0 之前阶段。安全修复针对当前 `0.x` 线的最新发布版；更早的版本不再修补，且 `0.x` 线不承诺向后稳定（破坏性变更记录在 changelog）。

| 版本    | 支持情况 |
| ------- | -------- |
| 0.1.x   | 是       |
| < 0.1   | 否       |

## 报告漏洞

请**不要**通过公开的 GitHub issue、discussions 或 pull request 报告安全漏洞。

请使用以下任一私密渠道：

1. **邮件** [security@oaspress.dev](mailto:security@oaspress.dev)，请包含：

   - 受影响的版本（`oaspress --version`，或 `package.json` 中的版本号）；
   - 最小复现——隔离该问题的步骤或仓库链接；
   - 期望行为与实际行为；
   - 如有，你对影响面的评估。

2. **GitHub 私密漏洞上报**：[新建 advisory 报告](https://github.com/openappsys/oaspress/security/advisories/new)。

我们的目标是在 48 小时内确认新报告，并随分诊与修复进展持续同步。这是社区维护项目尽力而为的响应目标，不是有保障的服务等级——不承诺修复时间线。请只对你拥有或运营的站点与内容做测试，并在公开技术细节前留出合理的修复时间（我们乐于署名致谢，除非你希望匿名）。

## 范围

尤为关注：

- **生成站点的 XSS 面**——OASPress 在构建期把 markdown 渲染为静态 HTML。该管线任何一处的转义或净化弱点都可能变成每个生成页面的存储型 XSS，包括：markdown 内嵌 HTML、frontmatter 值进入模板与 `<head>` 标签、代码块与 demo 块渲染、页面脚本 `src` 重写、搜索结果关键词高亮、图片预览增强。
- **供应链**——CLI 与构建管线的依赖，以及发布的 npm 包自身（含任何 install scripts）。

不在范围内：本仓库未维护的第三方插件或主题中的漏洞，以及承载产出的静态托管环境中的问题。

## English

[中文](#安全策略) | English

## Supported versions

OASPress is pre-1.0. Security fixes target the latest release of the current `0.x` line; older releases are not patched, and the `0.x` line makes no backward-stability promises (breaking changes are documented in the changelog).

| Version | Supported |
| ------- | --------- |
| 0.1.x   | Yes       |
| < 0.1   | No        |

## Reporting a vulnerability

Please do **not** report security vulnerabilities through public GitHub issues, discussions, or pull requests.

Use one of these private channels:

1. **Email** [security@oaspress.dev](mailto:security@oaspress.dev). Please include:
   - the affected version (`oaspress --version`, or the version in your `package.json`);
   - a minimal reproduction — steps or a link to a repository isolating the issue;
   - expected vs. actual behavior;
   - your assessment of the impact, if you have one.
2. **GitHub private vulnerability reporting**: [report an advisory](https://github.com/openappsys/oaspress/security/advisories/new).

We aim to acknowledge new reports within 48 hours and to keep you informed as triage and fixes progress. This is a best-effort response target for a community-maintained project, not a guaranteed service level — no fix timelines are promised. Please test only against sites and content you own or operate, and allow a reasonable time for a fix before publishing technical details (we are happy to credit you, unless you prefer to stay anonymous).

## Scope

Of particular interest:

- **Generated-site XSS surface** — OASPress renders markdown into static HTML at build time. Escaping or sanitization weaknesses anywhere in that pipeline can become stored XSS in every generated page, including: embedded HTML in markdown, frontmatter values propagated into templates and `<head>` tags, code-block and demo-block rendering, the page-script `src` rewriting, search result keyword highlighting, and the image preview enhancement.
- **Supply chain** — dependencies of the CLI and build pipeline, and the published npm packages themselves (including any install scripts).

Not in scope: vulnerabilities in third-party plugins or themes not maintained in this repository, and issues in the static hosting environment serving the output.
