/**
 * Playwright chromium 公共件（tests/ 下各 e2e 套件共享）：
 * - `launchBrowser()`：统一浏览器启动入口；
 * - `AXE_TAGS`：axe 扫描统一 WCAG 标签集（与无障碍门禁口径一致）；
 * - `newClipboardContext()`：带剪贴板读写权限的 context（复制按钮等剪贴板交互用）。
 */
import { chromium } from '@playwright/test'

/** axe 扫描统一标签集。 */
export const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

/** 启动 chromium 浏览器实例（关闭由各套件 finally 自理）。 */
export async function launchBrowser() {
  return chromium.launch()
}

/** 创建带剪贴板读写权限的 context（其余选项透传 browser.newContext）。 */
export async function newClipboardContext(browser, options = {}) {
  return browser.newContext({ ...options, permissions: ['clipboard-read', 'clipboard-write'] })
}
