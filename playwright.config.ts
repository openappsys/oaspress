import { defineConfig } from '@playwright/test'

/**
 * e2e 标准 runner 配置（Playwright Test，主流 e2e 测试运行器）：
 * - webServer：自动「构建示例站 + 起 preview」并复用给全部基于产物的用例；
 *   dev-server / 临时站点类套件在各自用例内自起进程（端口随机、只杀自己）。
 * - fullyParallel + workers：套件级并行（每 spec 内仍按书写顺序执行）。
 * - retries（CI）+ HTML/list 报告：失败可重试、报告可归档。
 */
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
})
