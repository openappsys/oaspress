/**
 * serve 可观测性 e2e（CLI 子进程 + 真实 socket）：
 * - /healthz 200 JSON 关键字段；
 * - --log-format json：stdout 单行 JSON 含请求访问日志；
 * - build 产物 500.html（站点 500.md 渲染结果）。
 */

import { test, expect } from '@playwright/test'
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'

const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../packages/oaspress/dist/cli.js')
const TMP = mkdtempSync(path.join(tmpdir(), 'oaspress-serve-obs-e2e-'))

let child: ChildProcess | null = null

test.afterAll(async () => {
  if (child) {
    try {
      spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', shell: false })
    } catch {
      /* Windows 强杀失败则交给进程自然退出 */
    }
    // 等进程真正退出再清理目录（Windows 文件锁；taskkill 是异步信号）
    await Promise.race([
      new Promise((resolve) => child!.once('exit', resolve)),
      new Promise((resolve) => setTimeout(resolve, 5_000)),
    ])
  }
  // 目录删除带重试（残留句柄释放有毫秒级延迟）
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      rmSync(TMP, { recursive: true, force: true })
      break
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 500))
    }
  }
})

async function freePort(): Promise<number> {
  const server = createServer()
  const port = await new Promise<number>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port))
  })
  await new Promise<void>((resolve) => server.close(() => resolve()))
  return port
}

test('serve 可观测性：/healthz + JSON 访问日志 + 500.html 产物', async ({ request }) => {
  test.setTimeout(90_000)
  writeFileSync(
    path.join(TMP, 'oaspress.config.ts'),
    [
      'export default {',
      "  title: 'serve-obs-e2e',",
      "  lang: 'zh-CN',",
      '  search: false,',
      "  sidebar: [{ text: 'Guide', items: [{ text: '首页', link: '/' }] }],",
      '}',
    ].join('\n'),
    'utf8',
  )
  writeFileSync(path.join(TMP, 'index.md'), '---\ntitle: 首页\n---\n\nSERVE_OBS_INDEX\n', 'utf8')
  writeFileSync(
    path.join(TMP, '500.md'),
    '---\ntitle: 自定义 500\n---\n\nSERVE_OBS_500_MARKER\n',
    'utf8',
  )

  const port = await freePort()
  const base = `http://127.0.0.1:${port}`
  const stdoutLines: string[] = []
  child = spawn(
    process.execPath,
    [CLI, 'serve', '--port', String(port), '--host', '127.0.0.1', '--log-format', 'json'],
    { cwd: TMP, stdio: ['ignore', 'pipe', 'pipe'] },
  )
  child.stdout!.on('data', (chunk: Buffer) => {
    for (const line of chunk.toString('utf8').split('\n')) {
      if (line.trim() !== '') stdoutLines.push(line.trim())
    }
  })

  await expect
    .poll(
      async () => {
        try {
          return (await request.get(`${base}/`)).status()
        } catch {
          return 0
        }
      },
      { intervals: [300, 600], timeout: 30_000 },
    )
    .toBe(200)

  // /healthz：200 JSON 关键字段
  const health = await request.get(`${base}/healthz`)
  expect(health.status()).toBe(200)
  const healthBody = (await health.json()) as Record<string, unknown>
  expect(healthBody.ok).toBe(true)
  expect(healthBody.name).toBe('oaspress-serve')
  expect(typeof healthBody.generation).toBe('number')
  expect((healthBody.lastRefresh as { ok: boolean }).ok).toBe(true)

  // 触发一次普通请求 → stdout 出现单行 JSON 访问日志
  await request.get(`${base}/`)
  const requestLine = stdoutLines
    .map((line) => {
      try {
        return JSON.parse(line) as Record<string, unknown>
      } catch {
        return null
      }
    })
    .find((entry) => entry?.msg === 'request' && entry.path === '/')
  expect(requestLine).toMatchObject({ level: 'info', method: 'GET', status: 200 })
  expect(typeof requestLine?.durationMs).toBe('number')

  // 构建产物 500.html：站点 500.md 渲染结果（build 子命令另跑，复用同一脚手架）
  const build = spawnSync(process.execPath, [CLI, 'build'], { cwd: TMP, encoding: 'utf8' })
  expect(build.status).toBe(0)
  const html500 = readFileSync(path.join(TMP, 'dist', '500.html'), 'utf8')
  expect(html500).toContain('SERVE_OBS_500_MARKER')
})
