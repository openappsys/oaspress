#!/usr/bin/env node
/**
 * Playwright webServer 单进程入口（tests/playwright.config.ts 引用）：
 * 先构建示例站（失败即以非零码退出，runner 视为启动失败），再于本进程内以
 * 子进程方式拉起 preview。runner 终止本脚本时连同子进程整树回收，避免
 * shell 链（pnpm && cd && node）被 kill 后孙进程残留占端口。
 */
import { spawn, spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const isWin = process.platform === 'win32'

const build = spawnSync(isWin ? 'pnpm.cmd' : 'pnpm', ['--filter', 'oaspress-example', 'build'], {
  cwd: ROOT,
  stdio: 'inherit',
  shell: isWin,
  env: { ...process.env, FORCE_COLOR: '0' },
})
if ((build.status ?? 1) !== 0) process.exit(build.status ?? 1)

const preview = spawn(process.execPath, [path.join(ROOT, 'packages/oaspress/dist/cli.js'), 'preview', '--port', '4199'], {
  cwd: path.join(ROOT, 'docs'),
  stdio: 'inherit',
})
preview.on('exit', (code) => process.exit(code ?? 0))
for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, () => {
    preview.kill(sig)
  })
}
