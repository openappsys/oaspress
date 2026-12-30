import { defineConfig, type Project } from '@playwright/test'

/**
 * e2e 标准 runner 配置（Playwright Test，主流 e2e 测试运行器）：
 * - webServer：自动「构建示例站 + 起 preview」并复用给全部基于产物的用例；
 *   dev-server / 临时站点类套件在各自用例内自起进程（端口随机、只杀自己）。
 * - fullyParallel + workers：套件级并行（每 spec 内仍按书写顺序执行）。
 * - retries（CI）+ HTML/list 报告：失败可重试、报告可归档。
 * - projects：默认 chromium project 跑全量（排除 firefox-smoke）；firefox-smoke
 *   归入独立 firefox project，仅 `--project=firefox` 显式选择时装配（见下）。
 */

/**
 * 是否显式选择了 firefox project：裸 `playwright test` 会执行全部 projects，
 * 而 verify CI 容器只装 chromium——不设这道闸，firefox-smoke（自起 firefox 引擎）
 * 会混进默认全量并秒败。按 CLI 参数探测（`--project=firefox` 及 `--project firefox`
 * 两种写法），无需额外环境变量，跨平台直接可用。
 */
const args = process.argv.slice(2)
const firefoxProjectRequested = args.some(
  (arg, i) => arg === '--project=firefox' || (arg === '--project' && args[i + 1] === 'firefox'),
)

export default defineConfig({
  testDir: './tests/e2e',
  testMatch: '**/*.spec.ts',
  timeout: 300_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  workers: 2,
  retries: 1,
  forbidOnly: !!process.env.CI,
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: 'tests/tmp-preview-shots/playwright-report' }],
  ],
  outputDir: 'tests/tmp-preview-shots/test-results',
  use: {
    baseURL: process.env.OASPRESS_E2E_BASE_URL ?? 'http://127.0.0.1:4199',
    viewport: { width: 1440, height: 960 },
    actionTimeout: 15_000,
    navigationTimeout: 25_000,
  },
  webServer: {
    command: 'node tests/e2e-webserver.mjs',
    cwd: '.',
    url: 'http://127.0.0.1:4199/',
    reuseExistingServer: false,
    timeout: 180_000,
    stdout: 'pipe',
  },
  projects: [
    {
      // 默认 project：全量套件（firefox-smoke 除外——它自起 firefox 引擎，仅
      // 装了 firefox 的环境才能跑，见 firefox project）
      name: 'chromium',
      testIgnore: /firefox-smoke\.spec\.ts/,
    },
    {
      // firefox 冒烟 project：testMatch 仅 firefox-smoke（spec 内部用
      // @playwright/test 导出的 firefox.launch() 自起引擎，须先 playwright
      // install firefox）。未显式 --project=firefox 时 testIgnore 置「匹配一切」
      // 使其不装配任何文件——裸跑默认全量因此不会拉起 firefox。
      name: 'firefox',
      testMatch: /firefox-smoke\.spec\.ts/,
      testIgnore: firefoxProjectRequested ? [] : /./,
    },
  ] satisfies Project[],
})
