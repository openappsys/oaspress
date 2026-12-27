# tests/ — 测试资产与约定

本目录汇集全部测试资产；工程自动化工具（OG 图生成等）在仓库根 `scripts/`。

## 结构

```
tests/
├── unit/                    # vitest 单元测试（框架纯函数，vitest.config.mts 仅收集此处）
├── *.test.mjs               # 独立可跑的 e2e / 构建校验套件（Node 直跑，无测试 runner 依赖）
├── run-test-suites.mjs      # e2e 聚合器（pnpm test:e2e / pnpm test 的入口，SUITES 为唯一清单）
├── helpers/                 #（预留）共享件抽取位：批次 2 拆 preview-interaction 单体时落地
└── tmp-preview-shots/       # 截图产物目录（已 gitignore，套件运行时自写）
```

## 约定

- **命名**：e2e / 校验套件统一 `*.test.mjs`；单套件可 `node tests/<name>.test.mjs` 单独快跑。
- **新增 e2e 套件**：在 `tests/` 放 `*.test.mjs` 文件 + 于 `run-test-suites.mjs` 的 `SUITES` 补一行
  （如需单独入口再在根 `package.json` 加 `test:*` 脚本）；截图统一落 `tmp-preview-shots/<suite>/`。
- **ROOT 基准**：套件内 `ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')`
  指向仓库根（tests/ 是根下第一层，迁移目录时勿改深度）。
- **进程纪律**：Windows 进程树强杀调用必须带 `win32` 平台守卫（`cross-platform-hygiene` 单测
  会扫描 scripts/ 与 tests/ 下全部 mjs 强制校验）；后台进程用 `finally` 自清。
- **门禁**：`pnpm test`（build + typecheck + unit + 全量 e2e）；`pnpm test:a11y` 单独跑无障碍全站扫描。

## 已记录的技术债（后续工程卫生批次）

1. `preview-interaction.test.mjs`（4000+ 行 / 多主题）按被测域拆分为多个套件，并把各套件重复的
   spawn / waitFor / check / axe 常量等公共逻辑抽入 `tests/helpers/`。
2. 评估引入标准 runner 的 projects/workspace 配置以替代手写聚合器（保持 runner-agnostic
   的目录约定不变）。
