/**
 * 测试聚合 runner：串行执行全部 e2e / 回归测试脚本，单个套件失败（退出码非 0 /
 * 超时 / 异常）不中断后续套件，全部跑完后打印统一汇总表并以退出码报告总体结果。
 *
 * - 套件清单 SUITES 是 `pnpm test:e2e`（也是 `pnpm test`）执行的全部 e2e / 回归
 *   子套件唯一清单（新增测试脚本时在 SUITES 补一行，如需单独快跑可另加 test:* 快捷脚本）；
 * - `--skip <子串>`（可多次）按 name 或 file 包含关系跳过套件；`--list` 仅打印清单；
 * - `runSuites(items, options)` 为可编程入口：items 每项支持 `command`（argv 数组）
 *   或 `file`（内部拼 node 命令），供假命令单测注入，验证失败不中断语义。
 */

import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

/** 默认单套件超时（毫秒）。 */
const DEFAULT_TIMEOUT_MS = 240000

/**
 * 套件清单（按原有顺序全量串行执行）：
 * pack-smoke-test（npm pack 全链路安装构建）最重，单独放宽到 300000ms。
 */
export const SUITES = [
  { name: 'dev-hot', file: 'tests/dev-hot.test.mjs' },
  { name: 'dev-config-reload', file: 'tests/dev-config-reload.test.mjs' },
  { name: 'host-binding', file: 'tests/host-binding.test.mjs' },
  { name: 'shell-layout', file: 'tests/shell-layout.test.mjs' },
  { name: 'content-markdown', file: 'tests/content-markdown.test.mjs' },
  { name: 'nav-search', file: 'tests/nav-search.test.mjs' },
  { name: 'misc-interactions', file: 'tests/misc-interactions.test.mjs' },
  { name: 'home-landing', file: 'tests/home-landing.test.mjs' },
  { name: 'image-preview', file: 'tests/image-preview.test.mjs' },
  { name: 'perf-budget', file: 'tests/perf-budget.test.mjs' },
  { name: 'node-compat', file: 'tests/node-compat-smoke.test.mjs' },
  { name: 'pack-smoke', file: 'tests/pack-smoke.test.mjs', timeoutMs: 300000 },
  { name: 'page-meta', file: 'tests/page-meta.test.mjs' },
  { name: 'dead-links', file: 'tests/dead-links.test.mjs' },
  { name: 'review-regression', file: 'tests/review-regression.test.mjs' },
  { name: 'markdown-features', file: 'tests/markdown-features.test.mjs' },
  { name: 'i18n-locales', file: 'tests/i18n-locales.test.mjs' },
  { name: 'dev-lang-highlight', file: 'tests/dev-lang-highlight.test.mjs' },
  { name: 'plugins-hooks', file: 'tests/plugins-hooks.test.mjs' },
  { name: 'versions', file: 'tests/versions.test.mjs' },
  { name: 'base-path', file: 'tests/base-path.test.mjs' },
  { name: 'demo-search', file: 'tests/demo-search.test.mjs' },
  { name: 'brand-logo', file: 'tests/brand-logo.test.mjs' },
]

/**
 * 解析命令行参数：`--skip <子串>` 可多次出现，`--list` 只打印清单。
 * 返回 `{ skips: string[], listOnly: boolean }`。
 */
export function parseArgs(argv) {
  const skips = []
  let listOnly = false
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--skip') {
      const value = argv[i + 1]
      if (value === undefined || value === '') {
        throw new Error('--skip 需要一个子串参数，例如：--skip pack')
      }
      skips.push(value)
      i++
    } else if (arg === '--list') {
      listOnly = true
    } else {
      throw new Error(`未知参数：${arg}（支持 --skip <子串> 与 --list）`)
    }
  }
  return { skips, listOnly }
}

/** 过滤套件：name 或 file 包含任一 skip 子串即排除。 */
export function filterSuites(suites, skips) {
  if (!skips || skips.length === 0) return [...suites]
  return suites.filter((suite) => !skips.some((skip) => suite.name.includes(skip) || suite.file.includes(skip)))
}

/** 单套件结果。 */
// { name, status: number | 'timeout' | 'error', ok, seconds }

/**
 * 串行执行套件数组（任一套件失败 / 超时 / 异常均记录后继续下一个）：
 * - items 每项 `{ name, command?: string[], file?: string, timeoutMs? }`，
 *   command 优先（argv 数组，首元素为可执行文件），file 内部拼 node 直跑命令；
 * - 返回 `{ ok, total, passed, failed, seconds, results }`。
 */
export async function runSuites(items, options = {}) {
  const cwd = options.cwd ?? ROOT
  const results = []
  const startedAt = Date.now()
  for (const item of items) {
    const timeoutMs = item.timeoutMs ?? DEFAULT_TIMEOUT_MS
    const command =
      item.command ??
      (item.file ? [process.execPath, path.resolve(cwd, item.file)] : undefined)
    if (!command) {
      throw new Error(`套件 ${item.name} 缺少 command 或 file`)
    }
    const suiteStartedAt = Date.now()
    let status
    try {
      const spawned = spawnSync(command[0], command.slice(1), {
        cwd,
        stdio: 'inherit',
        timeout: timeoutMs,
        env: process.env,
      })
      if (spawned.error && spawned.error.code === 'ETIMEDOUT') {
        status = 'timeout'
      } else if (spawned.error) {
        console.error(`[runner] 套件 ${item.name} 启动失败：${spawned.error.message}`)
        status = 'error'
      } else if (spawned.status === null) {
        // 被信号终止（含超时 kill）：按超时归类
        status = spawned.signal === 'SIGTERM' ? 'timeout' : 'error'
      } else {
        status = spawned.status
      }
    } catch (error) {
      console.error(`[runner] 套件 ${item.name} 执行异常：${error instanceof Error ? error.message : String(error)}`)
      status = 'error'
    }
    const seconds = Math.round(((Date.now() - suiteStartedAt) / 1000) * 10) / 10
    results.push({ name: item.name, status, ok: status === 0, seconds })
  }
  const passed = results.filter((result) => result.ok).length
  return {
    ok: passed === results.length,
    total: results.length,
    passed,
    failed: results.length - passed,
    seconds: Math.round(((Date.now() - startedAt) / 1000) * 10) / 10,
    results,
  }
}

/** 打印汇总表。 */
function printSummary(summary) {
  console.log('\n========== 测试套件汇总 ==========')
  for (const result of summary.results) {
    const mark = result.ok ? '✓ PASS' : '✗ FAIL'
    const statusText = result.status === 'timeout' ? '超时' : result.status === 'error' ? '异常' : `退出码 ${result.status}`
    console.log(`${mark}  ${result.name}（${result.seconds}s，${statusText}）`)
  }
  console.log(`汇总：${summary.passed}/${summary.total} 通过，耗时 ${summary.seconds}s`)
}

/** CLI 主入口。 */
async function main() {
  let parsed
  try {
    parsed = parseArgs(process.argv.slice(2))
  } catch (error) {
    console.error(`[runner] ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 1
    return
  }
  if (parsed.listOnly) {
    console.log(`共 ${SUITES.length} 个套件：`)
    for (const suite of SUITES) {
      console.log(`  ${suite.name} → ${suite.file}（超时 ${suite.timeoutMs ?? DEFAULT_TIMEOUT_MS}ms）`)
    }
    return
  }
  const suites = filterSuites(SUITES, parsed.skips)
  if (parsed.skips.length > 0) {
    console.log(`已按 --skip 排除 ${SUITES.length - suites.length} 个套件：${parsed.skips.join('、')}`)
  }
  const summary = await runSuites(suites)
  printSummary(summary)
  if (!summary.ok) {
    process.exitCode = 1
  }
}

// 仅直接执行时跑 CLI（被 vitest / 其他模块 import 时不执行）
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  await main()
}
