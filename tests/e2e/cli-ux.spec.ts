import { execFile } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from '@playwright/test'
import { promisify } from 'node:util'

/**
 * CLI 用户口径固化回归（不起服务器、不碰端口，直接 spawn bin）：
 *  1. `--version` / `-v` 输出 semver 版本号且退出码 0；
 *  2. 未知命令（`oaspress foobar`）非零退出码 + 未知命令提示 + --help 指引，
 *     且不先报「找不到配置文件」（命令错误优先于配置加载）；
 *  3. 未知选项（`dev --nope`）非零退出码 + 未知选项提示（不静默忽略、不启动服务器）。
 */

const execFileAsync = promisify(execFile)
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const CLI = path.join(ROOT, 'packages', 'oaspress', 'dist', 'cli.js')

/** spawn 并捕获非零退出：execFile 对非零码 reject，取 code / stderr / stdout。 */
async function runCli(args: string[]): Promise<{ code: number | undefined; stdout: string; stderr: string }> {
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, [CLI, ...args], {
      cwd: ROOT,
      timeout: 60_000,
    })
    return { code: 0, stdout, stderr }
  } catch (error) {
    const e = error as { code?: number | string; stdout?: string; stderr?: string }
    return { code: typeof e.code === 'number' ? e.code : 1, stdout: e.stdout ?? '', stderr: e.stderr ?? '' }
  }
}

test.describe('CLI 用户口径', () => {
  test('--version / -v 输出 semver 且退出码 0', async () => {
    for (const flag of ['--version', '-v']) {
      const { code, stdout } = await runCli([flag])
      expect(code, flag).toBe(0)
      expect(stdout.trim(), flag).toMatch(/^\d+\.\d+\.\d+/)
    }
  })

  test('未知命令：非零退出码 + 未知命令提示 + --help 指引（优先于配置加载报错）', async () => {
    const { code, stderr } = await runCli(['foobar'])
    expect(code).not.toBe(0)
    expect(stderr).toContain('未知命令：foobar')
    expect(stderr).toContain('--help')
    // 命令错误先于配置加载：仓库根没有 oaspress.config.ts，改前这里会先报「找不到配置文件」
    expect(stderr).not.toContain('找不到配置文件')
  })

  test('未知选项：dev --nope 非零退出码 + 可用选项清单（不静默忽略、不启动服务器）', async () => {
    const { code, stderr } = await runCli(['dev', '--nope'])
    expect(code).not.toBe(0)
    expect(stderr).toContain('未知选项：--nope')
    expect(stderr).toContain('--help')
    expect(stderr).toContain('--config')
  })

  test('build 不接受的选项：--port 报不支持并列出该命令可用选项', async () => {
    const { code, stderr } = await runCli(['build', '--port', '80'])
    expect(code).not.toBe(0)
    expect(stderr).toContain('不支持选项：--port')
    expect(stderr).toContain('--config')
  })
})
