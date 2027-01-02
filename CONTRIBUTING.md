# 贡献指南

中文 | [English](#english)

感谢你有兴趣改进 OASPress——一个原生、框架无关的内容站框架（面向文档、博客与 API 参考）：输入 markdown 与一份 `oaspress.config.ts`，构建期输出静态 HTML / CSS，页面壳层由原生 Web Components 构成，客户端零前端框架运行时。

各种规模的贡献都欢迎：一行文档修正、一次认真报告的 Bug、一个论据充分的功能想法、一个新插件，同样珍贵。

## 贡献方式

### 报告 Bug

打开一个 [Bug 报告](https://github.com/openappsys/oaspress/issues/new?template=bug_report.yml)，并附上：

- 你的 OASPress、Node.js 与 pnpm 版本；
- 最小复现步骤；
- 期望行为与实际行为；
- 如可能，附一个最小复现仓库链接。

请先搜索已有 issue；安全漏洞不要走公开 issue 报告（见 [SECURITY.md](SECURITY.md)）。

### 提议功能

打开一个[功能建议](https://github.com/openappsys/oaspress/issues/new?template=feature_request.yml)。先描述问题或用例——最清晰的请求讲的是你想构建什么，而不只是你想要的 API。欢迎附配置草图，但非必需。

### 改进文档

文档站发布在 [oaspress.dev](https://oaspress.dev)，源码就在本仓库（`docs/` 即示例站，兼作文档）。文档以三种语言维护——中文（默认）、英文、阿拉伯文——影响用户可见行为的变更请三语同步更新。

### 贡献插件

官方插件位于 `packages/`（`oaspress-plugin-mermaid`、`oaspress-plugin-katex`、`oaspress-plugin-d2`、`oaspress-plugin-chart`），是共享框架版本线的 workspace 包。插件实现唯一的 `OaspressPlugin` 契约，挂到 `oaspress.config.ts` 的 `plugins` 数组——同一契约覆盖内容钩子（`markdownIt`、`clientScripts`、`head`、`pageHead`、`publicAssets`）与生命周期钩子（`transformHead`、`transformHtml`、`buildEnd`）。插件指南见文档站。若考虑较大的扩展，请先开功能建议，保持契约一致。

## 开发环境

要求：Node.js `^22.18.0 || ^24.0.0 || >=26.0.0` 与 pnpm >= 12（仓库锁定 `packageManager`）。

```bash
pnpm install

# 构建框架包（CLI 产物在 packages/oaspress/dist/cli.js）
pnpm --filter oaspress build

# 单元测试（tests/unit/ 下的纯函数测试）
pnpm vitest run

# 全 workspace 类型检查
pnpm typecheck

# 用刚构建的 CLI 构建示例文档站
cd docs && node ../packages/oaspress/dist/cli.js build && cd ..

# 端到端测试（Playwright；配置会自动构建并预览示例站）
npx playwright test
```

单元测试在 `tests/unit/`，无需构建产物。端到端测试在 `tests/e2e/`，可按文件过滤，如 `npx playwright test tests/e2e/a11y-check`。迭代示例站时，`pnpm dev` 会构建框架并在 4180 端口启动 dev server。

## 提交与 Pull Request 约定

提交信息沿用仓库历史的 conventional commit 前缀：`feat`、`fix`、`docs`、`test`、`ci`、`chore`，通常带 scope，如 `feat(oaspress): ...`。一个 Pull Request 只做一个逻辑变更，描述里讲清变更对用户意味着什么，而不是怎么实现的。

提交前自查 diff：

- 任何地方（提交信息、代码注释、文档）不点名其他软件项目或产品——功能一律按其行为做中性描述；
- 所有贡献的代码、文本与素材均为原创。

对用户可见的变更，在 `CHANGELOG.md` 的 `## [未发布]` 段补记一条。[Pull request 模板](.github/PULL_REQUEST_TEMPLATE.md)提供完整清单。

## 许可

OASPress 在 MIT 许可证与 Apache 许可证 2.0 下双许可，任选其一——见 [`LICENSE`](LICENSE)、[`LICENSE-MIT`](LICENSE-MIT) 与 [`LICENSE-APACHE`](LICENSE-APACHE)（SPDX: `MIT OR Apache-2.0`）。贡献即表示你的贡献以同一双许可提供。

**版权**：本项目实行[版权转让协议](CLA.md)——每位贡献者在首次提交时勾选 PR 模板中的同意复选框即完成签署（勾选 + GitHub 账号 + 提交记录构成可归因的书面同意），将其全部贡献的版权转让给 zandy（znadyo@gmail.com），转让后贡献仍以 MIT OR Apache-2.0 双许可留在项目内（你本人使用自己的贡献不受限）。这使项目版权始终归一人所有、可自由处置（改许可、商用、再授权），代价是外部贡献者需多一次勾选；本项目接受这个代价。若你的雇主对贡献主张权利，请在开 Pull Request 前确认你已获授权贡献。

参与本项目即表示你同意遵守[行为准则](CODE_OF_CONDUCT.md)。

## English

[中文](#贡献指南) | English

Thank you for your interest in improving OASPress — a framework-agnostic content site framework for documentation, blogs, and API references that turns markdown and a single `oaspress.config.ts` into static HTML / CSS with a native Web Components shell and a zero-framework client runtime.

Contributions of every size are welcome: a one-line docs fix, a carefully reported bug, a well-argued feature idea, or a new plugin are all equally valuable.

## Ways to contribute

### Report a bug

Open a [bug report](https://github.com/openappsys/oaspress/issues/new?template=bug_report.yml) with:

- your OASPress, Node.js, and pnpm versions;
- minimal reproduction steps;
- expected vs. actual behavior;
- a link to a minimal reproduction repository, if possible.

Please search existing issues first and avoid reporting security vulnerabilities through public issues (see [SECURITY.md](SECURITY.md)).

### Suggest a feature

Open a [feature request](https://github.com/openappsys/oaspress/issues/new?template=feature_request.yml). Describe the problem or use case first — the clearest requests explain what you are trying to build, not only the API you would like. Config sketches are welcome but optional.

### Improve documentation

The documentation site is served at [oaspress.dev](https://oaspress.dev) and its source lives in this repository (`docs/` is the example site that doubles as the docs). Docs are maintained in three languages — Chinese (default), English, and Arabic — so please update all three when a change affects user-visible behavior.

### Contribute plugins

Official plugins live under `packages/` (`oaspress-plugin-mermaid`, `oaspress-plugin-katex`, `oaspress-plugin-d2`, `oaspress-plugin-chart`) as workspace packages sharing the framework's version line. Plugins implement the single `OaspressPlugin` contract and plug into the `plugins` array in `oaspress.config.ts` — the same contract covers content hooks (`markdownIt`, `clientScripts`, `head`, `pageHead`, `publicAssets`) and lifecycle hooks (`transformHead`, `transformHtml`, `buildEnd`). See the docs site for the plugin guide. If you are considering a larger extension, open a feature request first so the contract stays coherent.

## Development setup

Requirements: Node.js `^22.18.0 || ^24.0.0 || >=26.0.0` and pnpm >= 12 (the repository pins `packageManager`).

```bash
pnpm install

# Build the framework package (the CLI entry ends up at packages/oaspress/dist/cli.js)
pnpm --filter oaspress build

# Unit tests (pure-function tests under tests/unit/)
pnpm vitest run

# Type checking across all workspace packages
pnpm typecheck

# Build the example documentation site through the freshly built CLI
cd docs && node ../packages/oaspress/dist/cli.js build && cd ..

# End-to-end tests (Playwright; the config builds and previews the example site automatically)
npx playwright test
```

Unit tests live in `tests/unit/` and need no build artifacts. End-to-end tests live in `tests/e2e/` and can be filtered, e.g. `npx playwright test tests/e2e/a11y-check`. For iterating on the example site, `pnpm dev` builds the framework and starts the dev server on port 4180.

## Commit and pull request conventions

Commit messages follow the conventional-commit prefixes used throughout the repository history: `feat`, `fix`, `docs`, `test`, `ci`, `chore`, usually with a scope, e.g. `feat(oaspress): ...`. Keep one logical change per pull request, and describe what the change does for users rather than how it was built.

Before submitting, self-check your diff:

- no references to other software projects or products by name anywhere — commit messages, code comments, and docs describe features neutrally by what they do;
- all contributed code, text, and assets are original work.

For user-visible changes, add an entry under the `## [未发布]` (unreleased) section of `CHANGELOG.md`. The [pull request template](.github/PULL_REQUEST_TEMPLATE.md) walks through the full checklist.

## License

OASPress is dual-licensed under the MIT License and the Apache License 2.0, at your option — see [`LICENSE`](LICENSE), [`LICENSE-MIT`](LICENSE-MIT), and [`LICENSE-APACHE`](LICENSE-APACHE) (SPDX: `MIT OR Apache-2.0`). By contributing, you agree that your contributions are made available under the same dual license.

**Copyright**: this project adopts a [Copyright Assignment Agreement](CLA.md) — every contributor signs by checking the agreement box in the pull request template (the check + your GitHub account + the submission record together form an attributable written assent), assigning the copyright of all their contributions to zandy (znadyo@gmail.com). Assigned contributions remain in the project under the MIT OR Apache-2.0 dual license, and you yourself may keep using your own contributions without restriction. This keeps the project's copyright with a single holder who may dispose of it freely (relicense, commercialize, sublicense), at the cost of one extra checkbox for external contributors — a trade-off this project accepts. If your employer claims rights to your contributions, make sure you are authorized to contribute before opening a pull request.

By participating, you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md).
