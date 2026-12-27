# tests/ — 测试资产与约定

本目录汇集全部测试资产；工程自动化工具（OG 图生成等）在仓库根 `scripts/`。

## 结构

```
tests/
├── unit/                    # vitest 单元测试（框架纯函数；vitest.config.mts 仅收集此处）
├── e2e/*.spec.ts            # Playwright Test e2e 套件（标准 runner：并行 / 重试 / 报告 / webServer 托管 preview）
├── e2e/helpers.ts           # check() 断言原语 + AXE_TAGS（语义与旧独立脚本时代一致）
├── helpers/                 # 进程级共享件（spawn-docs 服务起停清理 / browser 启动与剪贴板 context）
└── tmp-preview-shots/       # 截图 / playwright-report / test-results 产物（已 gitignore，自写自清）
```

## 约定

- **runner**：e2e 统一走 Playwright Test（根 `playwright.config.ts`：webServer 自动「构建示例站 + preview」
  于 127.0.0.1:4199、workers 并行、CI 重试 1 次 + forbidOnly、list + HTML 报告）。
- **运行**：`pnpm test:e2e`（全量）；`pnpm test:e2e -- tests/e2e/<name>` 或 `npx playwright test tests/e2e/<name>.spec.ts` 单跑；
  `pnpm test` = build + typecheck + unit + e2e 全链。
- **新增套件**：在 `tests/e2e/` 加 `*.spec.ts`（`test.describe/test` + `import { check } from './helpers'`；
  preview 用 `page` fixture + 相对 goto；dev server / 临时站点在 test 内自起进程、finally 自清）。
- **断言纪律**：`check(名称, 条件, 详情)` 一处断言一个可见行为；禁删改放宽既有断言；截图统一
  落 `tmp-preview-shots/<套件>/`。
- **ROOT 基准**：`tests/e2e/` 与 `tests/helpers/` 内 `ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')`
  指向仓库根（迁移目录时勿改深度）。
- **进程纪律**：Windows 进程树强杀调用必须带 `win32` 平台守卫（`cross-platform-hygiene` 单测
  扫描 scripts/ 与 tests/ 下全部 mjs 强制校验）。
- **门禁**：`pnpm test`（build + typecheck + unit + 全量 e2e）；`pnpm test:a11y` 单独跑无障碍全站扫描。

## 技术债

- 评估引入 Playwright projects / Vitest workspace 做更细的多浏览器矩阵（当前 firefox 覆盖由
  firefox-smoke 套件自起 firefox 浏览器承担）。
