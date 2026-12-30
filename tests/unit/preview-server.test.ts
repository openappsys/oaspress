/**
 * preview server 行为单测（真实 socket，不进浏览器）：
 * - D-H1：未配置 host 默认绑 127.0.0.1（仅本机回环，不再绑 0.0.0.0）；
 * - D-H2：端口占用（EADDRINUSE）拒绝启动并抛「端口 X 已被占用」中文错误；
 * - D-H2：非法 host（ENOTFOUND）抛「监听地址无效」中文错误；
 * - 显式 host 127.0.0.1 照常可绑可访问。
 *
 * 端口策略：port 0 由系统分配（不落保留排除区间）。「需要 preview 真正绑定」的
 * 用例用「试绑拿号 → 立刻释放 → 立刻启动，EADDRINUSE 换新端口重试」——Windows
 * 上刚释放的端口偶发短暂不可复绑；「端口占用」用例保持占位句柄不释放，零竞态。
 */

import { afterAll, describe, expect, it } from 'vitest'
import { createServer } from 'node:http'
import type { AddressInfo, Server } from 'node:net'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { startPreviewServer, normalizeLoopbackBind } from '../../packages/oaspress/src/preview.js'

const opened: Server[] = []

afterAll(async () => {
  for (const server of opened.splice(0)) {
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
  rmSync(SITE, { recursive: true, force: true })
})

/** 极小静态站点（index.html 存在即可启动）。 */
const SITE = mkdtempSync(path.join(tmpdir(), 'oaspress-preview-unit-'))
mkdirSync(path.join(SITE, 'guide'), { recursive: true })
writeFileSync(path.join(SITE, 'index.html'), '<html><body>preview unit site</body></html>', 'utf8')

/** 试绑 port 0 拿一个空闲端口号并立刻释放（Windows 上偶发短暂复绑失败由调用方重试兜底）。 */
async function freePort(): Promise<number> {
  const server = createServer()
  const port = await new Promise<number>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port))
  })
  await new Promise<void>((resolve) => server.close(() => resolve()))
  return port
}

/** 持久占位监听（不释放，供「端口被占用」用例）。 */
function holdPort(): Promise<{ port: number; server: Server }> {
  return new Promise((resolve, reject) => {
    const server = createServer()
    opened.push(server)
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve({ port: (server.address() as AddressInfo).port, server }))
  })
}

/** 起一次 preview；端口被占用（Windows 短暂复绑失败）换新端口重试，至多 5 次。 */
async function startWithRetry(options: Omit<Parameters<typeof startPreviewServer>[0], 'port'>): Promise<{ port: number; server: Server }> {
  let lastError: unknown
  for (let attempt = 0; attempt < 5; attempt++) {
    const port = await freePort()
    try {
      const server = await startPreviewServer({ ...options, port })
      return { port, server }
    } catch (error) {
      lastError = error
      // startPreviewServer 已把 EADDRINUSE 翻译成中文（无 code），按两种形态识别
      const text = error instanceof Error ? error.message : String(error)
      if (!text.includes('EADDRINUSE') && !text.includes('已被占用')) throw error
      await new Promise((resolve) => setTimeout(resolve, 120))
    }
  }
  throw lastError
}

describe('preview server 默认绑定与监听错误', () => {
  it('未配置 host：绑定 127.0.0.1（仅本机回环，不再绑 0.0.0.0）且页面可访问', async () => {
    const { port, server } = await startWithRetry({ distDir: SITE })
    opened.push(server)
    const address = server.address() as AddressInfo
    expect(address.address).toBe('127.0.0.1')
    expect(address.port).toBe(port)
    const response = await fetch(`http://127.0.0.1:${port}/`)
    expect(response.status).toBe(200)
    expect(await response.text()).toContain('preview unit site')
  })

  it('显式 host 127.0.0.1：按指定地址绑定', async () => {
    const { server } = await startWithRetry({ distDir: SITE, host: '127.0.0.1' })
    opened.push(server)
    expect((server.address() as AddressInfo).address).toBe('127.0.0.1')
  })

  it("显式 host 'localhost'：归一为字面量 127.0.0.1 绑定（不依赖系统 localhost 解析）", async () => {
    const { server } = await startWithRetry({ distDir: SITE, host: 'localhost' })
    opened.push(server)
    expect((server.address() as AddressInfo).address).toBe('127.0.0.1')
  })

  it('normalizeLoopbackBind：undefined / 空串 / localhost 归一 127.0.0.1，其他值原样透传', () => {
    expect(normalizeLoopbackBind(undefined)).toBe('127.0.0.1')
    expect(normalizeLoopbackBind('')).toBe('127.0.0.1')
    expect(normalizeLoopbackBind('localhost')).toBe('127.0.0.1')
    expect(normalizeLoopbackBind('0.0.0.0')).toBe('0.0.0.0')
    expect(normalizeLoopbackBind('::1')).toBe('::1')
    expect(normalizeLoopbackBind('192.0.2.10')).toBe('192.0.2.10')
  })

  it('端口被占用：拒绝启动并抛「端口 X 已被占用」中文错误（不裸崩）', async () => {
    const { port } = await holdPort()
    await expect(startPreviewServer({ distDir: SITE, port })).rejects.toThrow(/端口 \d+ 已被占用/)
  })

  it('非法 host：拒绝启动并抛「监听地址无效」中文错误', async () => {
    const port = await freePort()
    await expect(
      startPreviewServer({ distDir: SITE, port, host: 'definitely-not-a-real-host.invalid' }),
    ).rejects.toThrow(/监听地址无效/)
  })
})
