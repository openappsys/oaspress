/**
 * serve 生产级实时部署 e2e（CLI 子命令 + 真实构建管线 + 真实 socket）：
 * - 初始上线：首页 200 含内容 marker、HTML Cache-Control no-cache；
 * - /assets/* 带 hash 产物：200 + immutable 长缓存；
 * - 内容热更新：改 index.md → 轮询窗口内新内容自动上线（watcher + staging 原子切换）；
 * - 未知路由 → 404；llms.txt 随 serve 产出可访问。
 *
 * 站点为临时脚手架（search:false 关 Pagefind，聚焦渲染与分发链路）；
 * 进程清理 taskkill 强杀（Windows 不强杀会挂住子进程）。
 */

import { test, expect } from '@playwright/test'
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'

const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../packages/oaspress/dist/cli.js')
const TMP = mkdtempSync(path.join(tmpdir(), 'oaspress-serve-e2e-'))

let child: ChildProcess | null = null

test.afterAll(async () => {
  if (child) {
    try {
      spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', shell: false })
    } catch {
      /* Windows 强杀失败则交给进程自然退出 */
    }
    // 等进程真正退出再清理目录（Windows 文件锁；taskkill 是异步信号）——M8 同款加固
    await Promise.race([
      new Promise((resolve) => child!.once('exit', resolve)),
      new Promise((resolve) => setTimeout(resolve, 5_000)),
    ])
  }
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      rmSync(TMP, { recursive: true, force: true })
      break
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 500))
    }
  }
})

/** 试绑 port 0 拿空闲端口。 */
async function freePort(): Promise<number> {
  const server = createServer()
  const port = await new Promise<number>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port))
  })
  await new Promise<void>((resolve) => server.close(() => resolve()))
  return port
}

test('serve：初始上线 / no-cache / assets immutable / 内容热更新 / 404 / llms', async ({ request }) => {
  test.setTimeout(60_000)
  // 脚手架临时站点
  mkdirSync(path.join(TMP, 'guide'), { recursive: true })
  writeFileSync(
    path.join(TMP, 'oaspress.config.ts'),
    [
      'export default {',
      "  title: 'serve-e2e',",
      "  lang: 'zh-CN',",
      '  search: false,',
      '  sidebar: [{ text: "Guide", items: [{ text: "首页", link: "/" }] }],',
      '}',
    ].join('\n'),
    'utf8',
  )
  const writeIndex = (marker: string): void => {
    writeFileSync(path.join(TMP, 'index.md'), `---\ntitle: 首页\n---\n\n${marker}\n`, 'utf8')
  }
  writeIndex('SERVE_E2E_A')

  const port = await freePort()
  const base = `http://127.0.0.1:${port}`
  child = spawn(process.execPath, [CLI, 'serve', '--port', String(port), '--host', '127.0.0.1'], {
    cwd: TMP,
    stdio: ['ignore', 'pipe', 'pipe'],
  })

  // 初始上线（构建 + 监听就绪，轮询窗口覆盖全站构建秒级耗时）
  await expect
    .poll(
      async () => {
        try {
          const res = await request.get(`${base}/`)
          return res.status() === 200 && (await res.text()).includes('SERVE_E2E_A') ? 'ready' : 'warming'
        } catch {
          return 'warming'
        }
      },
      { intervals: [300, 600], timeout: 30_000 },
    )
    .toBe('ready')

  const home = await request.get(`${base}/`)
  expect(home.status()).toBe(200)
  const homeText = await home.text()
  expect(homeText).toContain('SERVE_E2E_A')
  // 实时形态：HTML 一律 no-cache（代理/浏览器不得藏新内容）
  expect(home.headers()['cache-control']).toBe('no-cache')
  // ETag/304：If-None-Match 命中 → 304 空体（省重复传输）
  const homeEtag = home.headers()['etag']
  expect(homeEtag, 'HTML 应带 ETag').toBeTruthy()
  const notModified = await request.get(`${base}/`, { headers: { 'if-none-match': homeEtag! } })
  expect(notModified.status()).toBe(304)

  // /assets/*：带 hash 不可变产物长缓存（产物 URL 页面相对形态，根页即 /assets/*）
  const assetHref = homeText.match(/src="([^"]*assets\/[^"]+\.js)"/)?.[1]
  expect(assetHref, '首页应引用 /assets/* 客户端产物').toBeTruthy()
  const asset = await request.get(new URL(assetHref!, `${base}/`).toString())
  expect(asset.status()).toBe(200)
  expect(asset.headers()['cache-control']).toContain('immutable')
  // Range：静态产物单区间 206（媒体拖动 / 断点续传）
  const partial = await request.get(new URL(assetHref!, `${base}/`).toString(), {
    headers: { range: 'bytes=0-9' },
  })
  expect(partial.status()).toBe(206)
  expect(partial.headers()['content-range']).toContain('bytes 0-9/')
  expect((await partial.body()).length).toBe(10)

  // 内容热更新：改 index.md → watcher + staging 原子切换 → 新内容上线
  writeIndex('SERVE_E2E_B')
  await expect
    .poll(
      async () => (await (await request.get(`${base}/`)).text()).includes('SERVE_E2E_B'),
      { intervals: [500], timeout: 20_000 },
    )
    .toBe(true)

  // 未知路由 → 404 页
  const notFound = await request.get(`${base}/no-such-page`)
  expect(notFound.status()).toBe(404)
  expect(await notFound.text()).toContain('404')

  // llms.txt 随 serve 产出可访问
  const llms = await request.get(`${base}/llms.txt`)
  expect(llms.status()).toBe(200)
})
