/**
 * 聚合测试 runner 自测：失败套件不中断后续套件、汇总口径、--skip 过滤。
 * 全部用假命令（node -e）毫秒级完成，不触碰任何真实测试脚本。
 */

import { describe, expect, it } from 'vitest'
import { existsSync, mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { runSuites, filterSuites, parseArgs, SUITES } from '../run-test-suites.mjs'

/** 标记文件存在断言工具。 */
function flagPath(dir: string, name: string): string {
  return path.join(dir, name)
}

describe('runSuites 失败不中断', () => {
  it('第一个套件 exit 1 失败后，后续 exit 0 套件仍被执行（标记文件已写出）且总体 ok=false', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'oaspress-runner-'))
    try {
      const flag = flagPath(dir, 'after-fail.flag')
      const scriptAbs = path.join(dir, 'after-fail.mjs')
      writeFileSync(scriptAbs, `import { writeFileSync } from 'node:fs'\nwriteFileSync(${JSON.stringify(flag)}, 'done')\n`, 'utf8')
      const summary = await runSuites([
        { name: 'failing', command: [process.execPath, '-e', 'process.exit(1)'] },
        { name: 'after-fail', command: [process.execPath, scriptAbs] },
      ])
      expect(summary.ok).toBe(false)
      expect(summary.passed).toBe(1)
      expect(summary.failed).toBe(1)
      expect(summary.results[0]).toMatchObject({ name: 'failing', ok: false, status: 1 })
      expect(summary.results[1]).toMatchObject({ name: 'after-fail', ok: true, status: 0 })
      // 失败套件之后的套件确实被执行（标记文件存在）
      expect(readFileSync(flag, 'utf8')).toBe('done')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('抛错退出（未捕获异常非 0/1 码）同样记录后继续；全部通过时 ok=true', async () => {
    const summary = await runSuites([
      { name: 'throwing', command: [process.execPath, '-e', 'throw new Error("boom")'] },
      { name: 'ok-suite', command: [process.execPath, '-e', 'process.exit(0)'] },
    ])
    expect(summary.ok).toBe(false)
    expect(summary.results[0]!.ok).toBe(false)
    expect(typeof summary.results[0]!.status).toBe('number')
    expect(summary.results[1]).toMatchObject({ ok: true, status: 0 })
    expect(summary.total).toBe(2)
    const allPass = await runSuites([
      { name: 'a', command: [process.execPath, '-e', 'process.exit(0)'] },
      { name: 'b', command: [process.execPath, '-e', 'process.exit(0)'] },
    ])
    expect(allPass.ok).toBe(true)
    expect(allPass.failed).toBe(0)
    expect(allPass.seconds).toBeGreaterThanOrEqual(0)
  })

  it('超时套件按 timeout 归类且不中断后续（timeoutMs 注入小值）', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'oaspress-runner-'))
    try {
      const flag = flagPath(dir, 'after-timeout.flag')
      const scriptAbs = path.join(dir, 'after-timeout.mjs')
      writeFileSync(scriptAbs, `import { writeFileSync } from 'node:fs'\nwriteFileSync(${JSON.stringify(flag)}, 'done')\n`, 'utf8')
      const summary = await runSuites([
        { name: 'hang', command: [process.execPath, '-e', 'setInterval(() => {}, 1000)'], timeoutMs: 300 },
        { name: 'after', command: [process.execPath, scriptAbs] },
      ])
      expect(summary.ok).toBe(false)
      expect(summary.results[0]).toMatchObject({ name: 'hang', ok: false, status: 'timeout' })
      expect(summary.results[1]).toMatchObject({ ok: true })
      expect(readFileSync(flag, 'utf8')).toBe('done')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('file 形态套件内部拼 node 命令直跑脚本文件', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'oaspress-runner-'))
    try {
      const scriptAbs = path.join(dir, 'tiny.mjs')
      writeFileSync(scriptAbs, "console.log('tiny-ok')\n", 'utf8')
      const summary = await runSuites([{ name: 'tiny', file: scriptAbs }], { cwd: path.dirname(scriptAbs) })
      expect(summary.ok).toBe(true)
      expect(summary.results[0]).toMatchObject({ name: 'tiny', ok: true, status: 0 })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('filterSuites / parseArgs', () => {
  const suites = [
    { name: 'dev-hot', file: 'tests/dev-hot.test.mjs' },
    { name: 'nav-search', file: 'tests/nav-search.test.mjs' },
    { name: 'versions', file: 'tests/versions.test.mjs' },
  ]

  it('按 name 子串排除对应套件，其余保留顺序不变', () => {
    const filtered = filterSuites(suites, ['nav-search'])
    expect(filtered.map((suite) => suite.name)).toEqual(['dev-hot', 'versions'])
  })

  it('按 file 子串同样可排除；多个 --skip 子串并集生效', () => {
    expect(filterSuites(suites, ['nav-search.test.mjs']).map((suite) => suite.name)).toEqual(['dev-hot', 'versions'])
    expect(filterSuites(suites, ['dev-hot', 'versions']).map((suite) => suite.name)).toEqual(['nav-search'])
  })

  it('空 skip 列表返回全部；parseArgs 解析多次 --skip 与 --list', () => {
    expect(filterSuites(suites, [])).toHaveLength(3)
    const parsed = parseArgs(['--skip', 'a', '--skip', 'b', '--list'])
    expect(parsed.skips).toEqual(['a', 'b'])
    expect(parsed.listOnly).toBe(true)
    expect(() => parseArgs(['--skip'])).toThrowError(/--skip/)
    expect(() => parseArgs(['--bogus'])).toThrowError(/未知参数/)
  })

  it('正式 SUITES 清单：23 个套件、顺序固定、文件真实存在、无重名', () => {
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
    const expectedFiles = [
      'tests/dev-hot.test.mjs',
      'tests/dev-config-reload.test.mjs',
      'tests/host-binding.test.mjs',
      'tests/shell-layout.test.mjs',
      'tests/content-markdown.test.mjs',
      'tests/nav-search.test.mjs',
      'tests/misc-interactions.test.mjs',
      'tests/home-landing.test.mjs',
      'tests/image-preview.test.mjs',
      'tests/perf-budget.test.mjs',
      'tests/node-compat-smoke.test.mjs',
      'tests/pack-smoke.test.mjs',
      'tests/page-meta.test.mjs',
      'tests/dead-links.test.mjs',
      'tests/review-regression.test.mjs',
      'tests/markdown-features.test.mjs',
      'tests/i18n-locales.test.mjs',
      'tests/dev-lang-highlight.test.mjs',
      'tests/plugins-hooks.test.mjs',
      'tests/versions.test.mjs',
      'tests/base-path.test.mjs',
      'tests/demo-search.test.mjs',
      'tests/brand-logo.test.mjs',
    ]
    expect(SUITES).toHaveLength(23)
    expect(SUITES.map((suite) => suite.file)).toEqual(expectedFiles)
    expect(new Set(SUITES.map((suite) => suite.name)).size).toBe(SUITES.length)
    for (const suite of SUITES) {
      expect(existsSync(path.join(root, suite.file)), suite.file).toBe(true)
    }
    // 根 package.json：test 链挂 test:unit + test:e2e，test:e2e 指向聚合 runner
    const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')) as { scripts: Record<string, string> }
    expect(pkg.scripts.test).toContain('pnpm test:unit')
    expect(pkg.scripts.test).toContain('pnpm test:e2e')
    expect(pkg.scripts['test:e2e']).toBe('node tests/run-test-suites.mjs')
    expect(pkg.scripts['test:unit']).toBe('vitest run')
    // pack-smoke 单独放宽到 300000ms
    expect(SUITES.find((suite) => suite.name === 'pack-smoke')?.timeoutMs).toBe(300000)
  })
})
