/**
 * serve server 行为单测（真实构建管线 + 真实 socket）：
 * - 启动即全量构建并服务首页（内容 marker 断言）；
 * - 内容变更 → 递归监听防抖重建 → 新内容自动上线（轮询窗口 12s，Windows /
 *   Linux / macOS 的 fs.watch recursive 在 Node 22+ 均可用）；
 * - 编程式 rebuild() 补跑一次全量重建（监听之外的场景）；
 * - 未知路由 → 404 页；
 * - close() → 服务器关闭（后续请求连接拒绝；closeIdleConnections 先掐 keep-alive）。
 */

import { afterAll, describe, expect, it } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createServer } from 'node:http'
import type { AddressInfo, Server } from 'node:net'
import { startServeServer, type ServeServerHandle } from '../../packages/oaspress/src/serve.js'

const ROOT = mkdtempSync(path.join(tmpdir(), 'oaspress-serve-unit-'))
const SRC = path.join(ROOT, 'src')
const OUT = path.join(ROOT, 'out')
mkdirSync(SRC, { recursive: true })

writeFileSync(path.join(SRC, 'index.md'), '---\ntitle: 首页\n---\n\nSERVE_MARKER_A\n', 'utf8')

/** 最小配置经 normalizeUserConfig 归一（与 loadConfig 同口径，buildSite 入口要求归一态）。 */
import { normalizeUserConfig } from '../../packages/oaspress/src/config.js'

const config = normalizeUserConfig({
  title: 'serve-unit',
  lang: 'zh-CN',
  contentDir: SRC,
  outDir: OUT,
  search: false,
  sidebar: [{ text: 'Guide', items: [{ text: '首页', link: '/' }] }],
})

const handles: ServeServerHandle[] = []
afterAll(async () => {
  for (const handle of handles.splice(0)) await handle.close().catch(() => {})
  rmSync(ROOT, { recursive: true, force: true })
})

/** 试绑 port 0 拿空闲端口（Windows 偶发复绑失败由调用方重试兜底）。 */
async function freePort(): Promise<number> {
  const server = createServer()
  const port = await new Promise<number>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port))
  })
  await new Promise<void>((resolve) => server.close(() => resolve()))
  return port
}

let handle: ServeServerHandle
let port: number

describe('oaspress serve（生产级实时部署服务器）', () => {
  it('启动即全量构建并服务首页（初始内容上线）', async () => {
    port = await freePort()
    handle = await startServeServer({ config, configDir: SRC, port })
    handles.push(handle)
    const res = await fetch(`http://127.0.0.1:${port}/`)
    expect(res.status).toBe(200)
    expect(await res.text()).toContain('SERVE_MARKER_A')
  })

  it('内容变更 → 递归监听防抖重建 → 新内容自动上线（无需手动重启）', { timeout: 20_000 }, async () => {
    writeFileSync(path.join(SRC, 'index.md'), '---\ntitle: 首页\n---\n\nSERVE_MARKER_B\n', 'utf8')
    let text = ''
    const deadline = Date.now() + 12_000
    while (Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 300))
      // eslint-disable-next-line no-await-in-loop
      text = await (await fetch(`http://127.0.0.1:${port}/`)).text()
      if (text.includes('SERVE_MARKER_B')) break
    }
    expect(text).toContain('SERVE_MARKER_B')
  })

  it('编程式 rebuild() 补跑一次全量重建', { timeout: 20_000 }, async () => {
    writeFileSync(path.join(SRC, 'index.md'), '---\ntitle: 首页\n---\n\nSERVE_MARKER_C\n', 'utf8')
    await handle.rebuild()
    const text = await (await fetch(`http://127.0.0.1:${port}/`)).text()
    expect(text).toContain('SERVE_MARKER_C')
  })

  it('未知路由 → 404 页', async () => {
    const res = await fetch(`http://127.0.0.1:${port}/no-such-page`)
    expect(res.status).toBe(404)
    expect(await res.text()).toContain('404')
  })

  it('close() 后服务器关闭（后续请求连接拒绝）', async () => {
    await handle.close()
    let rejected = false
    try {
      await fetch(`http://127.0.0.1:${port}/`)
    } catch {
      rejected = true
    }
    expect(rejected).toBe(true)
  })
})
