/**
 * serve server 行为单测（真实构建管线 + 真实 socket）：
 * - 启动即全量构建并服务首页（内容 marker 断言）；
 * - 内容变更 → 递归监听防抖重建 → 新内容自动上线（轮询窗口 12s，Windows /
 *   Linux / macOS 的 fs.watch recursive 在 Node 22+ 均可用）；
 * - 编程式 rebuild() 补跑一次全量重建（监听之外的场景）；
 * - 未知路由 → 404 页；
 * - close() → 服务器关闭（后续请求连接拒绝；closeIdleConnections 先掐 keep-alive）。
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createServer, get as httpGet, type IncomingHttpHeaders } from 'node:http'
import { brotliDecompressSync, gunzipSync } from 'node:zlib'
import type { AddressInfo, Server } from 'node:net'
import { startServeServer, createLogger, type ServeServerHandle } from '../../packages/oaspress/src/serve.js'
import { buildSite } from '../../packages/oaspress/src/ssg.js'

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

/** 原始 HTTP GET（绕过 fetch 自动解压，断言精确字节与原始响应头）。 */
function rawGet(
  port: number,
  reqPath: string,
  headers: Record<string, string> = {},
): Promise<{ status: number; headers: IncomingHttpHeaders; body: Buffer }> {
  return new Promise((resolve, reject) => {
    httpGet({ host: '127.0.0.1', port, path: reqPath, headers }, (res) => {
      const chunks: Buffer[] = []
      res.on('data', (chunk: Buffer) => chunks.push(chunk))
      res.on('end', () =>
        resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }),
      )
    }).on('error', reject)
  })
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

describe('oaspress serve 传输层（ETag/304、压缩协商、Range、500 页）', () => {
  let tPort: number
  let transportHandle: ServeServerHandle

  beforeAll(async () => {
    tPort = await freePort()
    transportHandle = await startServeServer({ config, configDir: SRC, port: tPort })
    handles.push(transportHandle)
  }, 30_000)

  it('HTML：强 ETag + If-None-Match 命中 → 304（无响应体，保留 no-cache 与 ETag）', async () => {
    const first = await rawGet(tPort, '/')
    expect(first.status).toBe(200)
    const etag = first.headers.etag
    expect(typeof etag).toBe('string')
    const second = await rawGet(tPort, '/', { 'if-none-match': etag as string })
    expect(second.status).toBe(304)
    expect(second.body.length).toBe(0)
    expect(second.headers['cache-control']).toBe('no-cache')
    expect(second.headers.etag).toBe(etag)
  })

  it('HTML：Accept-Encoding 协商 gzip / br（Vary + 表示化 ETag；q=0 显式拒绝）', async () => {
    const gz = await rawGet(tPort, '/', { 'accept-encoding': 'gzip' })
    expect(gz.status).toBe(200)
    expect(gz.headers['content-encoding']).toBe('gzip')
    expect(gz.body.subarray(0, 2).equals(Buffer.from([0x1f, 0x8b]))).toBe(true)
    expect(gunzipSync(gz.body).toString('utf8')).toContain('SERVE_MARKER')
    const br = await rawGet(tPort, '/', { 'accept-encoding': 'br' })
    expect(br.headers['content-encoding']).toBe('br')
    expect(brotliDecompressSync(br.body).toString('utf8')).toContain('SERVE_MARKER')
    // 拒绝 gzip → 回退 br；两者皆拒 → 身份表示
    const noGz = await rawGet(tPort, '/', { 'accept-encoding': 'gzip;q=0, br' })
    expect(noGz.headers['content-encoding']).toBe('br')
    const identity = await rawGet(tPort, '/', { 'accept-encoding': 'gzip;q=0, br;q=0' })
    expect(identity.headers['content-encoding']).toBeUndefined()
    expect(identity.body.toString('utf8')).toContain('SERVE_MARKER')
    // 协商响应必须带 Vary（共享缓存按 Accept-Encoding 分桶，防串表示）
    expect(gz.headers.vary).toContain('Accept-Encoding')
    // 压缩表示的校验器 ≠ 身份表示（表示不同 → 校验器不同，RFC 7232）
    expect(gz.headers.etag).not.toBe(identity.headers.etag)
  })

  it('静态资产：弱 ETag/304 + 单区间 Range（206 / 416 / 非法回全量）', async () => {
    const homeHtml = (await rawGet(tPort, '/')).body.toString('utf8')
    const matched = homeHtml.match(/src="([^"]*assets\/[^"]+\.js)"/)?.[1]
    expect(matched, '首页应引用 /assets/* 客户端产物').toBeTruthy()
    const assetPath = matched!.startsWith('/') ? matched! : `/${matched}`
    const full = await rawGet(tPort, assetPath)
    expect(full.status).toBe(200)
    const size = full.body.length
    expect(typeof full.headers.etag).toBe('string')
    expect(full.headers['accept-ranges']).toBe('bytes')
    // 弱 ETag 命中 → 304
    const notModified = await rawGet(tPort, assetPath, { 'if-none-match': full.headers.etag as string })
    expect(notModified.status).toBe(304)
    // 区间 → 206 + Content-Range + 精确字节
    const partial = await rawGet(tPort, assetPath, { range: 'bytes=0-9' })
    expect(partial.status).toBe(206)
    expect(partial.headers['content-range']).toBe(`bytes 0-9/${size}`)
    expect(partial.body.length).toBe(10)
    expect(partial.body.equals(full.body.subarray(0, 10))).toBe(true)
    // 后缀区间 → 最后 N 字节
    const suffix = await rawGet(tPort, assetPath, { range: 'bytes=-5' })
    expect(suffix.status).toBe(206)
    expect(suffix.headers['content-range']).toBe(`bytes ${size - 5}-${size - 1}/${size}`)
    expect(suffix.body.equals(full.body.subarray(size - 5))).toBe(true)
    // 首字节越界 → 416 + bytes */N
    const bad = await rawGet(tPort, assetPath, { range: `bytes=${size + 10}-` })
    expect(bad.status).toBe(416)
    expect(bad.headers['content-range']).toBe(`bytes */${size}`)
    // 非法格式（含多区间）→ 忽略，回全量 200
    const malformed = await rawGet(tPort, assetPath, { range: 'bytes=0-1,5-9' })
    expect(malformed.status).toBe(200)
    expect(malformed.body.length).toBe(size)
  })

  it('HEAD：响应头与 GET 等价（Content-Length 置位、无响应体）', async () => {
    const res = await fetch(`http://127.0.0.1:${tPort}/`, { method: 'HEAD' })
    expect(res.status).toBe(200)
    expect(Number(res.headers.get('content-length'))).toBeGreaterThan(0)
    expect(await res.text()).toBe('')
  })

  it('渲染失败 → 500 自包含 HTML 兜底页（text/html + no-store，非纯文本）', async () => {
    const faultPort = await freePort()
    let failRender = false
    const faultConfig = normalizeUserConfig({
      title: 'serve-unit-fault',
      lang: 'zh-CN',
      contentDir: SRC,
      outDir: OUT,
      search: false,
      sidebar: [{ text: 'Guide', items: [{ text: '首页', link: '/' }] }],
      plugins: [
        {
          name: 'fault-injection',
          transformHtml: (): void => {
            if (failRender) throw new Error('injected')
          },
        },
      ],
    })
    const faultHandle = await startServeServer({ config: faultConfig, configDir: SRC, port: faultPort })
    handles.push(faultHandle)
    // 顺序关键：翻转故障开关前不得请求页面——boot 快照渲染必须成功，请求缓存不得吸收故障路由
    failRender = true
    const res = await fetch(`http://127.0.0.1:${faultPort}/`)
    expect(res.status).toBe(500)
    expect(res.headers.get('content-type')).toContain('text/html')
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(await res.text()).toContain('500')
  })
})

describe('oaspress serve 健康检查（/healthz）', () => {
  let hPort: number
  let hHandle: ServeServerHandle

  beforeAll(async () => {
    hPort = await freePort()
    hHandle = await startServeServer({ config, configDir: SRC, port: hPort })
    handles.push(hHandle)
  }, 30_000)

  it('GET /healthz → 200 JSON（ok/name/version/uptimeSec/generation/lastRefresh），no-store', async () => {
    const res = await fetch(`http://127.0.0.1:${hPort}/healthz`)
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
    const body = (await res.json()) as Record<string, unknown>
    expect(body.ok).toBe(true)
    expect(body.name).toBe('oaspress-serve')
    expect(typeof body.version).toBe('string')
    expect(typeof body.uptimeSec).toBe('number')
    expect(typeof body.generation).toBe('number')
    const lastRefresh = body.lastRefresh as { ok: boolean; at: string }
    expect(lastRefresh.ok).toBe(true)
    expect(typeof lastRefresh.at).toBe('string')
  })

  it('HEAD /healthz → 200 无响应体；尾斜杠形态同样命中', async () => {
    const head = await fetch(`http://127.0.0.1:${hPort}/healthz`, { method: 'HEAD' })
    expect(head.status).toBe(200)
    expect(await head.text()).toBe('')
    const slash = await fetch(`http://127.0.0.1:${hPort}/healthz/`)
    expect(slash.status).toBe(200)
  })

  it('rebuild() 后 generation 递增、lastRefresh.durationMs 记录耗时', async () => {
    const before = ((await (await fetch(`http://127.0.0.1:${hPort}/healthz`)).json()) as Record<string, unknown>).generation as number
    await hHandle.rebuild()
    const after = (await (await fetch(`http://127.0.0.1:${hPort}/healthz`)).json()) as Record<string, unknown>
    expect(after.generation as number).toBe(before + 1)
    const lastRefresh = after.lastRefresh as { ok: boolean; durationMs?: number }
    expect(lastRefresh.ok).toBe(true)
    expect(typeof lastRefresh.durationMs).toBe('number')
  })
})
describe('oaspress serve 结构化日志（--log-format / OASPRESS_LOG_FORMAT）', () => {
  const captureLogs = (): { lines: string[]; restore: () => void } => {
    const lines: string[] = []
    const spy = vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
      lines.push(args.map(String).join(' '))
    })
    return { lines, restore: () => spy.mockRestore() }
  }
  const parseJsonLines = (lines: string[]): Array<Record<string, unknown> | null> =>
    lines.map((line) => {
      try {
        return JSON.parse(line) as Record<string, unknown>
      } catch {
        return null
      }
    })

  it('json：请求日志单行可解析，键含 time/level/msg/method/path/status/durationMs', async () => {
    const { lines, restore } = captureLogs()
    try {
      const port = await freePort()
      const handle = await startServeServer({ config, configDir: SRC, port, logFormat: 'json' })
      handles.push(handle)
      await fetch(`http://127.0.0.1:${port}/`)
      const requestLine = parseJsonLines(lines).find((entry) => entry?.msg === 'request')
      expect(requestLine).toMatchObject({ level: 'info', method: 'GET', path: '/', status: 200 })
      expect(typeof requestLine?.durationMs).toBe('number')
      expect(typeof requestLine?.time).toBe('string')
    } finally {
      restore()
    }
  })

  it('env OASPRESS_LOG_FORMAT=json 在未传选项时生效（全行 JSON）', async () => {
    process.env.OASPRESS_LOG_FORMAT = 'json'
    const { lines, restore } = captureLogs()
    try {
      const port = await freePort()
      const handle = await startServeServer({ config, configDir: SRC, port })
      handles.push(handle)
      const parsed = parseJsonLines(lines).filter((entry) => entry !== null)
      expect(parsed.length).toBeGreaterThan(0)
    } finally {
      restore()
      delete process.env.OASPRESS_LOG_FORMAT
    }
  })

  it('pretty（缺省）：人读单行（oaspress serve 前缀），非 JSON', async () => {
    const { lines, restore } = captureLogs()
    try {
      const port = await freePort()
      const handle = await startServeServer({ config, configDir: SRC, port })
      handles.push(handle)
      await fetch(`http://127.0.0.1:${port}/`)
      expect(lines.some((line) => line.includes('oaspress serve'))).toBe(true)
      expect(lines.every((line) => !line.trimStart().startsWith('{')))
    } finally {
      restore()
    }
  })
})
describe('oaspress serve 自定义 500 页（contentDir 根 500.md 约定）', () => {
  const scaffold500 = (name: string, with500: boolean): string => {
    const dir = path.join(ROOT, name)
    mkdirSync(path.join(dir, 'src'), { recursive: true })
    writeFileSync(
      path.join(dir, 'src', 'index.md'),
      '---\ntitle: 首页\n---\n\nCUSTOM500_INDEX_MARKER\n',
      'utf8',
    )
    if (with500) {
      writeFileSync(
        path.join(dir, 'src', '500.md'),
        '---\ntitle: 自定义服务错误页\n---\n\nCUSTOM500_BODY_MARKER\n',
        'utf8',
      )
    }
    return dir
  }

  it('build 产物含 500.html（站点 500.md 渲染结果）', async () => {
    const dir = scaffold500('custom500-build', true)
    const src = path.join(dir, 'src')
    const siteConfig = normalizeUserConfig({
      title: 'custom500',
      lang: 'zh-CN',
      contentDir: src,
      outDir: path.join(dir, 'dist'),
      search: false,
      sidebar: [{ text: 'Guide', items: [{ text: '首页', link: '/' }] }],
    })
    const { outDir } = await buildSite({ config: siteConfig, configDir: src })
    const html500 = readFileSync(path.join(outDir, '500.html'), 'utf8')
    expect(html500).toContain('CUSTOM500_BODY_MARKER')
    expect(html500).toContain('noindex')
    // 500 页不在站点层级（route '/' 口径）：无面包屑
    expect(html500).not.toContain('面包屑')
  }, 60_000)

  it('serve 渲染失败 → 站点 500 页；无 500.md → 内置自包含页', async () => {
    const dir = scaffold500('custom500-serve', true)
    const src = path.join(dir, 'src')
    let failRender = false
    const siteConfig = normalizeUserConfig({
      title: 'custom500-serve',
      lang: 'zh-CN',
      contentDir: src,
      outDir: path.join(dir, 'out'),
      search: false,
      sidebar: [{ text: 'Guide', items: [{ text: '首页', link: '/' }] }],
      plugins: [
        {
          name: 'fault-injection-500',
          transformHtml: (): void => {
            if (failRender) throw new Error('injected')
          },
        },
      ],
    })
    const port = await freePort()
    const handle = await startServeServer({ config: siteConfig, configDir: src, port })
    handles.push(handle)
    failRender = true
    const res = await fetch(`http://127.0.0.1:${port}/`)
    expect(res.status).toBe(500)
    expect(res.headers.get('content-type')).toContain('text/html')
    const text = await res.text()
    expect(text).toContain('CUSTOM500_BODY_MARKER')
    expect(text).not.toContain('Internal Server Error')

    // 无 500.md 站点回内置页
    const dir2 = scaffold500('builtin500-serve', false)
    const src2 = path.join(dir2, 'src')
    const config2 = normalizeUserConfig({
      title: 'builtin500',
      lang: 'zh-CN',
      contentDir: src2,
      outDir: path.join(dir2, 'out'),
      search: false,
      sidebar: [{ text: 'Guide', items: [{ text: '首页', link: '/' }] }],
      plugins: (siteConfig.plugins ?? []).slice(),
    })
    let fail2 = false
    ;(config2.plugins![0] as { transformHtml: () => void }).transformHtml = (): void => {
      if (fail2) throw new Error('injected')
    }
    const port2 = await freePort()
    const handle2 = await startServeServer({ config: config2, configDir: src2, port: port2 })
    handles.push(handle2)
    fail2 = true
    const res2 = await fetch(`http://127.0.0.1:${port2}/`)
    expect(res2.status).toBe(500)
    expect(await res2.text()).toContain('服务暂时不可用')
  }, 60_000)
})
describe('oaspress serve staging 引用计数删除（慢客户端不截断）', () => {
  it('持有中的资产流跨两次重建读取完整（与全量字节一致）', async () => {
    const port = await freePort()
    const handle = await startServeServer({ config, configDir: SRC, port })
    handles.push(handle)
    const homeHtml = await (await fetch(`http://127.0.0.1:${port}/`)).text()
    const assetPath = homeHtml.match(/src="([^"]*assets\/[^"]+\.js)"/)?.[1]
    expect(assetPath, '首页应引用 /assets/* 客户端产物').toBeTruthy()
    const url = new URL(assetPath!, `http://127.0.0.1:${port}/`).toString()
    // 全量基线
    const full = new Uint8Array(await (await fetch(url)).arrayBuffer())
    // 持有流不读 body（挂起），期间连推两次重建（旧代目录出保留窗）
    const held = await fetch(url)
    await handle.rebuild()
    await handle.rebuild()
    const heldBytes = new Uint8Array(await held.arrayBuffer())
    expect(heldBytes.length).toBe(full.length)
    expect(Buffer.from(heldBytes).equals(Buffer.from(full))).toBe(true)
  }, 60_000)
})
describe('oaspress serve 405 访问日志（K3.1 M5）', () => {
  it('非 GET/HEAD 方法响应同样入访问日志（status=405）', async () => {
    const lines: string[] = []
    const spy = vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
      lines.push(args.map(String).join(' '))
    })
    try {
      const port = await freePort()
      const handle = await startServeServer({ config, configDir: SRC, port, logFormat: 'json' })
      handles.push(handle)
      await fetch(`http://127.0.0.1:${port}/`, { method: 'POST' })
      const parsed = lines.map((line) => {
        try {
          return JSON.parse(line) as Record<string, unknown>
        } catch {
          return null
        }
      })
      const req = parsed.find((entry) => entry?.msg === 'request' && entry.method === 'POST')
      expect(req).toMatchObject({ level: 'info', status: 405 })
    } finally {
      spy.mockRestore()
    }
  })
})

describe('oaspress serve 日志健壮性（deferred minors 修复验证）', () => {
  it('json attrs 与保留键（time/level/msg）同名时予以剔除，键稳定契约不破', () => {
    const lines: string[] = []
    const spy = vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
      lines.push(args.map(String).join(' '))
    })
    try {
      const logger = createLogger('json')
      logger.info('真实消息', { level: 'hacked', msg: 'fake', time: 123, ok: true, durationMs: 5 })
      const parsed = JSON.parse(lines[0]!) as Record<string, unknown>
      expect(parsed.level).toBe('info')
      expect(parsed.msg).toBe('真实消息')
      expect(typeof parsed.time).toBe('string')
      expect(parsed.ok).toBe(true)
      expect(parsed.durationMs).toBe(5)
    } finally {
      spy.mockRestore()
    }
  })

  it('pretty 模式同样剔除保留键（后缀不出现 level= 注入）', () => {
    const lines: string[] = []
    const spy = vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
      lines.push(args.map(String).join(' '))
    })
    try {
      const logger = createLogger('pretty')
      logger.info('消息', { level: 'hacked', custom: 'v' })
      expect(lines[0]).toContain('custom=v')
      expect(lines[0]).not.toContain('level=hacked')
    } finally {
      spy.mockRestore()
    }
  })
})