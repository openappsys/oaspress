/**
 * CLI/DX 抛光单测：--version 解析、未知命令/选项快速报错（不静默忽略）、
 * init 参数解析、枚举字段白名单告警回退、loadConfig 错误 cause 链保留。
 */

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  parseInitArgs,
  parseOptions,
  resolvePackageVersion,
} from '../../packages/oaspress/src/cli.js'
import { loadConfig, normalizeUserConfig } from '../../packages/oaspress/src/config.js'

/** 合法最小配置（sidebar 必填）。 */
function baseConfig(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    sidebar: [{ text: '指南', items: [{ text: '介绍', link: '/' }] }],
    ...extra,
  }
}

/** 捕获 console.warn 的辅助：返回收集到的告警文本数组（测试结束后自行恢复）。 */
function captureWarn(): { lines: string[]; restore: () => void } {
  const lines: string[] = []
  const original = console.warn
  console.warn = (message: unknown): void => {
    lines.push(String(message))
  }
  return { lines, restore: (): void => { console.warn = original } }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('resolvePackageVersion（--version 输出源）', () => {
  it('读到的版本号是 semver 形态（来自 packages/oaspress/package.json）', () => {
    expect(resolvePackageVersion()).toMatch(/^\d+\.\d+\.\d+/)
  })
})

describe('parseOptions（dev / build / preview 共用）', () => {
  it('合法选项正常解析：--config / --port / --host 与裸 --host', () => {
    expect(parseOptions(['--config', 'a.ts', '--port', '5000', '--host', '0.0.0.0'], 'dev')).toEqual({
      config: 'a.ts',
      port: 5000,
      host: '0.0.0.0',
    })
    expect(parseOptions(['--host'], 'preview')).toEqual({ host: '0.0.0.0' })
    expect(parseOptions([], 'build')).toEqual({})
  })

  it('未知选项直接报错（不静默忽略）：报错含字段名、可用选项与 --help 指引', () => {
    for (const [args, command] of [
      [['--nope'], 'dev'],
      [['--config', 'a.ts', '--hostt', '0.0.0.0'], 'preview'],
      [['-x'], 'build'],
    ] as Array<[string[], string]>) {
      let message = ''
      try {
        parseOptions(args, command)
      } catch (error) {
        message = error instanceof Error ? error.message : String(error)
      }
      expect(message, `args=${JSON.stringify(args)}`).toMatch(/未知选项/)
      expect(message).toMatch(/--help/)
    }
  })

  it('build 不接受 --port / --host（白名单按命令收窄），报错列出该命令可用选项', () => {
    let message = ''
    try {
      parseOptions(['--port', '80'], 'build')
    } catch (error) {
      message = error instanceof Error ? error.message : String(error)
    }
    expect(message).toMatch(/不支持选项：--port/)
    expect(message).toMatch(/--config/)
    expect(message).not.toMatch(/--host/)
    expect(() => parseOptions(['--host', '0.0.0.0'], 'build')).toThrowError(/不支持选项：--host/)
  })

  it('带值选项缺值报错：--config / --port 不再吞掉缺值静默走默认', () => {
    expect(() => parseOptions(['--config'], 'dev')).toThrowError(/--config 需要一个值/)
    expect(() => parseOptions(['--port'], 'dev')).toThrowError(/--port 需要一个值/)
  })

  it('非法端口仍报错：非整数 / 越界 / 负数', () => {
    expect(() => parseOptions(['--port', 'abc'], 'dev')).toThrowError(/无效端口/)
    expect(() => parseOptions(['--port', '70000'], 'dev')).toThrowError(/无效端口/)
    expect(() => parseOptions(['--port', '-1'], 'dev')).toThrowError(/无效端口/)
  })

  it('dev / build / preview 不接受位置参数（防止 `oaspress build dist` 之类误用静默跑偏）', () => {
    expect(() => parseOptions(['extra'], 'build')).toThrowError(/不接受位置参数/)
    expect(() => parseOptions(['--config', 'a.ts', 'stray'], 'dev')).toThrowError(/不接受位置参数/)
  })
})

describe('parseInitArgs（init 子命令既有口径固化）', () => {
  it('合法形态解析：位置参数目录 + --title + --force', () => {
    expect(parseInitArgs(['docs', '--title', '站点', '--force'])).toEqual({
      dir: 'docs',
      title: '站点',
      force: true,
    })
    expect(parseInitArgs([])).toEqual({ dir: '.', force: false })
  })

  it('未知选项 / 多个目录 / --title 缺值直接报错', () => {
    expect(() => parseInitArgs(['--nope'])).toThrowError(/init 不支持选项：--nope/)
    expect(() => parseInitArgs(['a', 'b'])).toThrowError(/只接受一个目录参数/)
    expect(() => parseInitArgs(['--title'])).toThrowError(/--title 需要跟/)
  })
})

describe('枚举字段白名单告警（normalizeUserConfig）', () => {
  it('shellLayout 非法值：回退 topbar + 告警一次（含字段、收到值、合法值清单）', () => {
    const { lines, restore } = captureWarn()
    try {
      const config = normalizeUserConfig(baseConfig({ shellLayout: 'banana' }))
      expect(config.shellLayout).toBe('topbar')
      expect(lines).toHaveLength(1)
      expect(lines[0]).toContain('shellLayout')
      expect(lines[0]).toContain("'banana'")
      expect(lines[0]).toContain('topbar / sidebar-first')
    } finally {
      restore()
    }
  })

  it('switchTrigger / langSwitch / themeSwitch 非法值：各自回退缺省 + 告警', () => {
    const { lines, restore } = captureWarn()
    try {
      const config = normalizeUserConfig(baseConfig({ switchTrigger: 'xxx', langSwitch: 'y' }))
      expect(config.switchTrigger).toBe('click')
      expect(config.langSwitch).toBe('dropdown')
      expect(lines).toHaveLength(1)
      expect(lines[0]).toContain('switchTrigger')
      expect(lines[0]).toContain("'xxx'")
      expect(lines[0]).toContain('click / hover')
      expect(lines[0]).toContain('langSwitch')
      expect(lines[0]).toContain("'y'")
      expect(lines[0]).toContain('dropdown / icon')

      const config2 = normalizeUserConfig(baseConfig({ themeSwitch: 'pills' }))
      expect(config2.themeSwitch).toBe('dropdown')
    } finally {
      restore()
    }
  })

  it('dir 非法值：回退未配置（undefined，按 lang 推导）+ 告警', () => {
    const { lines, restore } = captureWarn()
    try {
      const config = normalizeUserConfig(baseConfig({ dir: 'auto' }))
      expect(config.dir).toBeUndefined()
      expect(lines).toHaveLength(1)
      expect(lines[0]).toContain('dir')
      expect(lines[0]).toContain("'auto'")
      expect(lines[0]).toContain('ltr / rtl')
    } finally {
      restore()
    }
  })

  it('多个枚举字段同时非法：聚合为一条告警（不刷屏）', () => {
    const { lines, restore } = captureWarn()
    try {
      normalizeUserConfig(
        baseConfig({ shellLayout: 'banana', switchTrigger: 'xxx', langSwitch: 'y', dir: 'auto' }),
      )
      expect(lines).toHaveLength(1)
      expect(lines[0]).toContain('shellLayout')
      expect(lines[0]).toContain('switchTrigger')
      expect(lines[0]).toContain('langSwitch')
      expect(lines[0]).toContain('dir')
    } finally {
      restore()
    }
  })

  it('合法值与未配置（undefined / null）不告警，行为不变', () => {
    const { lines, restore } = captureWarn()
    try {
      const config = normalizeUserConfig(
        baseConfig({
          shellLayout: 'sidebar-first',
          switchTrigger: 'hover',
          langSwitch: 'icon',
          themeSwitch: 'icon',
          dir: 'rtl',
        }),
      )
      expect(config.shellLayout).toBe('sidebar-first')
      expect(config.switchTrigger).toBe('hover')
      expect(config.langSwitch).toBe('icon')
      expect(config.themeSwitch).toBe('icon')
      expect(config.dir).toBe('rtl')

      const config2 = normalizeUserConfig(baseConfig({ dir: undefined, langSwitch: null as unknown as string }))
      expect(config2.dir).toBeUndefined()
      expect(config2.langSwitch).toBe('dropdown')
      expect(lines).toHaveLength(0)
    } finally {
      restore()
    }
  })
})

describe('loadConfig 错误 cause 链（保留原始栈）', () => {
  const tempDirs: string[] = []
  function makeTempConfig(content: string): string {
    const dir = mkdtempSync(path.join(tmpdir(), 'oaspress-cli-ux-'))
    tempDirs.push(dir)
    const file = path.join(dir, 'oaspress.config.ts')
    writeFileSync(file, content, 'utf8')
    return file
  }

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('配置文件语法错误：外层错误带 cause 指向原始解析错误', async () => {
    const file = makeTempConfig('export default { sidebar: [ },,,,')
    const error = await loadConfig(file).then(
      () => null,
      (e: unknown) => e,
    )
    expect(error).toBeInstanceOf(Error)
    const err = error as Error & { cause?: unknown }
    expect(err.message).toMatch(/加载配置失败/)
    expect(err.cause).toBeInstanceOf(Error)
  })

  it('配置校验失败（缺 sidebar）：外层错误带 cause 指向归一化错误', async () => {
    const file = makeTempConfig('export default { title: "no-sidebar" }')
    const error = await loadConfig(file).then(
      () => null,
      (e: unknown) => e,
    )
    expect(error).toBeInstanceOf(Error)
    const err = error as Error & { cause?: unknown }
    expect(err.message).toMatch(/配置校验失败/)
    expect(err.cause).toBeInstanceOf(Error)
    expect((err.cause as Error).message).toMatch(/sidebar/)
  })
})
