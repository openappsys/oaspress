/**
 * 断言计数与汇总（tests/ 下各 e2e 套件共享同一 check 语义与输出格式）：
 * - `check(name, ok, detail)`：记录并即时打印 `  PASS/FAIL  名称 — 详情`；
 * - `finishSummary(label, shotsDir)`：打印 `[label] 结果：通过数/总数 通过`，
 *   有失败时置非零退出码（聚合 runner 据此判定套件成败）。
 * 每个套件是独立进程，模块级 `results` 互不串扰。
 */

/** 本套件断言结果集合（{ name, ok, detail } 数组）。 */
export const results = []

/** 记录一条断言并即时打印（输出格式与原 preview-interaction 单体逐字符一致）。 */
export function check(name, ok, detail = '') {
  results.push({ name, ok, detail })
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}${detail !== '' ? ` — ${detail}` : ''}`)
}

/** 打印套件结果汇总行并按失败情况设置进程退出码。 */
export function finishSummary(label, shotsDir) {
  const failed = results.filter((entry) => !entry.ok)
  console.log(`\n[${label}] 结果：${results.length - failed.length}/${results.length} 通过（截图：${shotsDir}）`)
  if (failed.length > 0) process.exitCode = 1
}
