/**
 * e2e 套件共享件（Playwright Test 版）：
 * - check()：原独立脚本的断言原语，语义平移到 expect（调用点参数不变；
 *   失败信息 = 名称 + 详情截断，Playwright 报告直接可读）。
 * - AXE_TAGS：全仓统一的无障碍标签集（与旧门禁口径一致）。
 */
import { expect } from '@playwright/test'

export const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

/** 截断过长详情，防报告膨胀。 */
const clip = (detail: string): string => (detail.length > 600 ? detail.slice(0, 600) + '…' : detail)

/**
 * 断言原语（对应旧 scripts 时代的 check(name, cond, detail)）：
 * 条件为真即通过；为假则以 `名称 — 详情` 作为 expect 的失败消息。
 */
export function check(name: string, cond: unknown, detail?: string): void {
  const message = detail !== undefined && detail !== '' ? `${name} — ${clip(detail)}` : name
  expect(Boolean(cond), message).toBe(true)
}
