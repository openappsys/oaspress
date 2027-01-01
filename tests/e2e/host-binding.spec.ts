import { spawn, spawnSync } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { test, type Page } from '@playwright/test'
import { check } from './helpers'

/**
 * 监听地址（host / --host）实测（tests/host-binding.test.mjs 迁入标准 runner；
 * 自起随机空闲端口的 dev / preview，只杀自己启动的进程）：
 *  1. loadConfig 对 host 的归一（非空 trim / 空白 / 非字符串忽略）；
 *  2. 缺省不配 host、不传 --host：绑定归一为字面量 127.0.0.1（回环 200 可达）；
 *  3. CLI --host 127.0.0.1：绑定 IPv4 回环可访问；
 *  4. CLI --host 0.0.0.0：局域网 IPv4 全链路可达 + 真浏览器交互（经局域网 IP 访问）；
 *  5. 纯 config host（不传 CLI --host）：局域网 IPv4 可达；
 *  6. 裸 --host（含「后面紧跟其他参数」与「放末尾」两种位置）+ --help 文案；
 *  7. CLI --host 覆盖 config.host；
 *  8. preview 的 --host 0.0.0.0 局域网可达 + 缺省 preview 向后兼容。
 *
 * 临时配置写 os.tmpdir() 下 mkdtemp 子目录，finally 清理；测试前需先构建（dev / preview 依赖 dist CLI）。
 * 浏览器由 runner 的 browser fixture 提供（原 chromium.launch 平移）。
 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const DOCS_DIR = path.join(ROOT, 'docs')
const DIST_DIR = path.join(DOCS_DIR, 'dist')
const CLI_PATH = path.join(ROOT, 'packages', 'oaspress', 'dist', 'cli.js')
const CONFIG_MOD_PATH = path.join(ROOT, 'packages', 'oaspress', 'dist', 'config.js')

type CliEntry = { child: ChildProcess; getOutput: () => string }

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * 随机空闲端口：取系统动态端口段（49152+）之外的随机端口并试绑通配地址——
 * 动态端口段里可能存在系统保留的排除区间（绑通配地址会 EACCES，绑回环却可能成功），
 * 试绑失败即换一个重试。
 */
async function findFreePort(): Promise<number> {
  for (let attempt = 0; attempt < 50; attempt++) {
    const candidate = 20000 + Math.floor(Math.random() * 20000)
    const ok = await new Promise<boolean>((resolve) => {
      const server = net.createServer()
      server.once('error', () => resolve(false))
      server.listen(candidate, '0.0.0.0', () => {
        server.close(() => resolve(true))
      })
    })
    if (ok) return candidate
  }
  throw new Error('找不到可绑定的空闲端口')
}

/** 本机局域网 IPv4：取非回环、非链路本地（169.254.x 为 RFC 标准排除）的候选，
 *  逐个做真实绑定探测（listen 成功 = 本机可绑接口），第一个可绑者胜出——
 *  不做任何网段前缀假设，物理网卡与虚拟适配器一视同仁。 */
async function pickLanIp(): Promise<{ ip: string; all: string[] }> {
  const all: string[] = []
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.family === 'IPv4' && !entry.internal && !entry.address.startsWith('169.254.')) {
        all.push(entry.address)
      }
    }
  }
  if (all.length === 0) throw new Error('未找到任何非回环 IPv4 地址，无法测试局域网访问')
  for (const candidate of all) {
    const server = net.createServer()
    const bindable = await new Promise<boolean>((resolve) => {
      server.once('error', () => resolve(false))
      server.listen(0, candidate, () => {
        server.close(() => resolve(true))
      })
    })
    if (bindable) return { ip: candidate, all }
  }
  throw new Error('未找到可绑定的非回环 IPv4 地址，无法测试局域网访问')
}

function startCli(args: string[], options: { cwd?: string } = {}): CliEntry {
  const child = spawn(process.execPath, [CLI_PATH, ...args], {
    cwd: options.cwd ?? DOCS_DIR,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let output = ''
  child.stdout?.on('data', (chunk) => { output += chunk.toString() })
  child.stderr?.on('data', (chunk) => { output += chunk.toString() })
  return { child, getOutput: () => output }
}

/** 停止自己启动的 CLI 子进程：先温和终止并等待，仍未退出时按平台整树强制终止（子进程可能持有端口句柄）。 */
async function stopChild(child: ChildProcess | null): Promise<void> {
  if (!child || child.exitCode !== null) return
  child.kill()
  const exited = new Promise<void>((resolve) => child.once('exit', resolve))
  await Promise.race([exited, sleep(3000)])
  if (child.exitCode === null) {
    if (process.platform === 'win32') {
      try { spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }) } catch {
        try { child.kill('SIGKILL') } catch { /* 进程已退出 */ }
      }
    } else {
      try { child.kill('SIGKILL') } catch { /* 进程已退出 */ }
    }
    await Promise.race([exited, sleep(1500)])
  }
}

/** 条件轮询直到 probe() 返回 ok；子进程提前退出时立即失败（不空等超时）。 */
async function pollUntil(describe: string, probe: () => Promise<{ ok: boolean; reason: string }>, options: { timeoutMs?: number; entry?: CliEntry } = {}): Promise<{ ok: boolean; reason: string }> {
  const timeoutMs = options.timeoutMs ?? 90_000
  const entry = options.entry
  const deadline = Date.now() + timeoutMs
  let lastReason = '尚未得到响应'
  while (Date.now() < deadline) {
    if (entry && entry.child.exitCode !== null) {
      const tail = entry.getOutput().split('\n').slice(-8).join(' | ')
      throw new Error(`${describe}：子进程已退出（code=${entry.child.exitCode}）：${tail}`)
    }
    try {
      const outcome = await probe()
      if (outcome.ok) return outcome
      lastReason = outcome.reason
    } catch (error) {
      lastReason = error instanceof Error ? error.message : String(error)
    }
    await sleep(250)
  }
  throw new Error(`${describe}：${timeoutMs}ms 内未满足（${lastReason}）`)
}

/** 剥离 ANSI SGR 颜色转义：CI=true / TERM / 平台差异下日志加粗位置不同，统一先转纯文本再断言。 */
function stripAnsi(text: string): string {
  return text.replace(/\u001b\[[0-9;]*m/g, '')
}

async function fetchText(url: string, timeoutMs = 4000): Promise<{ status: number; body: string }> {
  const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) })
  const body = await response.text()
  return { status: response.status, body }
}

function waitHttpOk(url: string, entry: CliEntry, timeoutMs = 90_000): Promise<{ ok: boolean; reason: string }> {
  return pollUntil(`GET ${url}`, async () => {
    try {
      const { status, body } = await fetchText(url)
      return { ok: status === 200, reason: `HTTP ${status}，body 长度 ${body.length}` }
    } catch (error) {
      return { ok: false, reason: error instanceof Error ? error.message : String(error) }
    }
  }, { timeoutMs, entry })
}

function waitHttpInclude(url: string, needle: string, entry: CliEntry, timeoutMs = 90_000): Promise<{ ok: boolean; reason: string }> {
  return pollUntil(`GET ${url} 含「${needle}」`, async () => {
    try {
      const { status, body } = await fetchText(url)
      return {
        ok: status === 200 && body.includes(needle),
        reason: `HTTP ${status}，含目标文本=${body.includes(needle)}`,
      }
    } catch (error) {
      return { ok: false, reason: error instanceof Error ? error.message : String(error) }
    }
  }, { timeoutMs, entry })
}

let tempRoot: string
let configCounter = 0

function writeTempConfig(fields: Record<string, string | number | boolean>): string {
  configCounter += 1
  const file = path.join(tempRoot, `config-${configCounter}.mts`)
  const lines = [
    'export default {',
    "  title: 'Host 测试站',",
    "  sidebar: [{ text: '指南', items: [{ text: '页面编写', link: '/guide/authoring' }] }],",
    `  contentDir: ${JSON.stringify(DOCS_DIR.replace(/\\/g, '/'))},`,
  ]
  for (const [key, value] of Object.entries(fields)) {
    lines.push(`  ${key}: ${typeof value === 'string' ? JSON.stringify(value) : String(value)},`)
  }
  lines.push('}', '')
  writeFileSync(file, lines.join('\n'), 'utf8')
  return file
}

const liveChildren = new Set<ChildProcess>()
function track(entry: CliEntry): CliEntry {
  liveChildren.add(entry.child)
  entry.child.once('exit', () => liveChildren.delete(entry.child))
  return entry
}

/**
 * 起一个 CLI 子进程执行 probe(entry, port)：启动期绑定失败（端口被系统保留等）时
 * 换新端口重试（至多 3 次）；probe 抛错（就绪前失败）才重试，断言失败不重跑——
 * runner 版 check 失败即抛（错误带 matcherResult 标记），据此与就绪失败区分、原样上抛。
 */
async function withCli(label: string, buildArgs: (port: number) => string[], probe: (entry: CliEntry, port: number) => Promise<unknown>): Promise<void> {
  let lastError: unknown
  for (let attempt = 1; attempt <= 3; attempt++) {
    const port = await findFreePort()
    const entry = track(startCli(buildArgs(port)))
    try {
      await probe(entry, port)
      return
    } catch (error) {
      if (isAssertionFailure(error)) throw error
      lastError = error
      const tail = entry.getOutput().split('\n').slice(-6).join(' | ')
      console.log(
        `[host-test] ${label} 第 ${attempt} 次失败：${error instanceof Error ? error.message.split('\n')[0] : String(error)}；输出末尾：${tail}`,
      )
      if (attempt === 3) throw error
    } finally {
      await stopChild(entry.child)
    }
  }
  throw lastError
}

/** 断言失败识别：helpers.check 基于 expect，失败抛出的错误自带 matcherResult 属性。 */
function isAssertionFailure(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'matcherResult' in error
}

test.describe('监听地址（host / --host）实测（自起随机端口 dev / preview）', () => {
  test('host 归一 / CLI 与 config host / 裸 --host / 优先级 / preview 兼容 / 穿越加固 / 局域网真浏览器', async ({ browser }) => {
    test.setTimeout(900_000)
    tempRoot = mkdtempSync(path.join(os.tmpdir(), 'oaspress-host-test-'))
    const { ip: lanIp, all: allLanIps } = await pickLanIp()
    console.log(`[host-test] 局域网 IPv4（实际使用）：${lanIp}（全部候选：${allLanIps.join(', ')}）`)

    try {
      /* ── 1. loadConfig 归一 ─────────────────────────────── */
      const { loadConfig } = await import(pathToFileURL(CONFIG_MOD_PATH).href)
      const cases: Array<{ host: string | number | null; expect: string | undefined; label: string }> = [
        { host: '0.0.0.0', expect: '0.0.0.0', label: "'0.0.0.0' 保留" },
        { host: null, expect: undefined, label: '未配置 → undefined' },
        { host: '  127.0.0.1  ', expect: '127.0.0.1', label: '前后空白 trim' },
        { host: '   ', expect: undefined, label: '纯空白 → undefined' },
        { host: 123, expect: undefined, label: '非字符串 → undefined' },
      ]
      for (const item of cases) {
        const fields = item.host === null ? {} : { host: item.host }
        const cfgPath = writeTempConfig(fields)
        const { config } = await loadConfig(cfgPath, tempRoot)
        check(`loadConfig host 归一：${item.label}`, config.host === item.expect, `got=${JSON.stringify(config.host)}`)
      }

      /* ── 2. 缺省默认本机绑定 ────────────────────────────── */
      await withCli(
        '缺省缺 host',
        (port) => ['dev', '--config', writeTempConfig({ outDir: path.join(tempRoot, 'out-default') }), '--port', String(port)],
        async (entry, port) => {
          await waitHttpOk(`http://127.0.0.1:${port}/`, entry)
          check('缺省缺 host：回环 http://127.0.0.1:<port>/ 200 可访问（缺省绑定归一 127.0.0.1）', true)
          const out = stripAnsi(entry.getOutput())
          check(
            '缺省缺 host：保留原 dev 启动日志行',
            out.includes(`oaspress dev → http://localhost:${port}/`),
            out.split('\n').find((line) => line.includes('oaspress dev')) ?? '',
          )
        },
      )

      /* ── 3. CLI --host 127.0.0.1 ────────────────────────── */
      await withCli(
        'CLI --host 127.0.0.1',
        (port) => ['dev', '--config', writeTempConfig({ outDir: path.join(tempRoot, 'out-loopback') }), '--port', String(port), '--host', '127.0.0.1'],
        async (entry, port) => {
          await waitHttpInclude(`http://127.0.0.1:${port}/guide/authoring`, '页面编写', entry)
          check('CLI --host 127.0.0.1：IPv4 回环访问 /guide/authoring 200 且含页面标题', true)
          const out = stripAnsi(entry.getOutput())
          check(
            'CLI --host 127.0.0.1：输出具体监听地址提示行',
            out.includes(`oaspress dev 监听地址 → http://127.0.0.1:${port}/`),
          )
        },
      )

      /* ── 4. CLI --host 0.0.0.0：局域网 IP 全链路 + 真浏览器交互 ── */
      await withCli(
        'CLI --host 0.0.0.0',
        (port) => ['dev', '--config', writeTempConfig({ outDir: path.join(tempRoot, 'out-lan') }), '--port', String(port), '--host', '0.0.0.0'],
        async (entry, port) => {
          const lanBase = `http://${lanIp}:${port}`
          await waitHttpInclude(`${lanBase}/guide/authoring`, '页面编写', entry)
          check(`CLI --host 0.0.0.0：经局域网地址 ${lanBase}/guide/authoring 200 可达`, true)
          const out = stripAnsi(entry.getOutput())
          check(
            'CLI --host 0.0.0.0：dev 输出含 Vite Network 地址行且端口一致',
            new RegExp('Network:\\s*http://\\S+:' + port + '/').test(out),
            out.split('\n').filter((line) => line.includes('Network')).join(' |'),
          )

          // ── dev 目录穿越加固：contentDir 外哨兵文件经编码穿越路径不可达 ──
          // 哨兵目录放 contentDir 同盘父级（跨盘时 path.relative 返回绝对路径不成
          // `..` 形态，会让测试构造本身失效）；请求用 node:http 裸 path，避免客户端
          // URL 解析改写请求行
          {
            const travDir = path.join(ROOT, `.tmp-host-traversal-${process.pid}`)
            mkdirSync(travDir, { recursive: true })
            const secretMd = `HOST_TRAVERSAL_SECRET_MD_${process.pid}`
            const secretHtml = `HOST_TRAVERSAL_SECRET_HTML_${process.pid}`
            writeFileSync(path.join(travDir, 'outside-secret.md'), secretMd, 'utf8')
            writeFileSync(path.join(travDir, 'outside-secret.html'), secretHtml, 'utf8')
            const travRel = path.relative(DOCS_DIR, travDir).split(path.sep).join('/')
            // 测试构造自检：相对路径必须真在 contentDir 外（.. 开头），否则断言无效
            check('穿越测试构造自检：哨兵相对路径以 .. 开头（确在 contentDir 外）', travRel.startsWith('..'), travRel)
            const rawHttpGet = (rawPath: string) =>
              new Promise<{ status: number; body: string }>((resolve) => {
                const req = http.request({ hostname: '127.0.0.1', port, path: rawPath, method: 'GET', timeout: 8000 }, (res) => {
                  let body = ''
                  res.on('data', (c) => { body += c.toString() })
                  res.on('end', () => resolve({ status: res.statusCode ?? 0, body }))
                })
                req.on('error', () => resolve({ status: 0, body: '' }))
                req.on('timeout', () => { req.destroy(); resolve({ status: 0, body: '' }) })
                req.end()
              })
            // ① / + travRel（/ 全替换 %2f）+ /outside-secret.md
            const r1 = await rawHttpGet(`/${travRel.split('/').join('%2f')}/outside-secret.md`)
            check(
              '穿越 %2f 编码 .md：非 200 且不泄露哨兵内容',
              r1.status !== 200 && !r1.body.includes(secretMd),
              `status=${r1.status}`,
            )
            // ② travRel 段用 %5c（反斜杠）连接 + %5coutside-secret.md（前导 /）
            const r2 = await rawHttpGet(`/${travRel.split('/').filter(Boolean).join('%5c')}%5coutside-secret.md`)
            check(
              '穿越 %5c 反斜杠分隔 .md：400 拒绝且不泄露哨兵内容',
              r2.status !== 200 && !r2.body.includes(secretMd),
              `status=${r2.status}`,
            )
            // ③ / + %2f 编码 travRel + /outside-secret（解析到 .html）
            const r3 = await rawHttpGet(`/${travRel.split('/').join('%2f')}/outside-secret`)
            check(
              '穿越编码路径解析 .html：非 200 且不泄露 HTML 哨兵内容',
              r3.status !== 200 && !r3.body.includes(secretHtml),
              `status=${r3.status}`,
            )
            // ④ 双编码 %252f 版本路径（解码一次后仍是字面 %2f，不构成真实穿越段）
            const r4 = await rawHttpGet(`/${travRel.split('/').join('%252f')}/outside-secret.md`)
            check('双编码 %252f 路径：不泄露哨兵内容', !r4.body.includes(secretMd), `status=${r4.status}`)
            // ⑤ 畸形 % 序列 → 400（URIError 不再 500）
            const r5a = await rawHttpGet('/%E0%A4%A')
            const r5b = await rawHttpGet('/%')
            check(
              '畸形 % 序列路径：/ %E0%A4%A 与 /% 均 400',
              r5a.status === 400 && r5b.status === 400,
              `s1=${r5a.status} s2=${r5b.status}`,
            )
            const r5c = await rawHttpGet('/pagefind/%zz')
            check('pagefind 索引路径畸形 % 编码返回 400（不抛未处理拒绝）', r5c.status === 400, `status=${r5c.status}`)
            // ⑥ 随后正常请求仍 200：证明 server 健康、未被畸形请求打崩
            const r6 = await rawHttpGet('/guide/authoring')
            check('穿越/畸形请求后正常页面仍 200（server 健康未崩）', r6.status === 200 && r6.body.includes('页面编写'), `status=${r6.status}`)
            check('畸形请求后 dev 子进程仍存活（exitCode 为 null）', entry.child.exitCode === null, `exitCode=${entry.child.exitCode}`)
            rmSync(travDir, { recursive: true, force: true })
          }

          let page: Page | null = null
          try {
            page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
            const consoleMessages: string[] = []
            page.on('console', (message) => {
              if (message.type() === 'error' || message.type() === 'warning') {
                consoleMessages.push(`${message.type()}: ${message.text()}`)
              }
            })
            page.on('pageerror', (error) => consoleMessages.push(`pageerror: ${error.message}`))

            // networkidle（而非 load）：冷启动的 dev server 在页面打开后仍可能完成
            // optimizeDeps 并触发一次自动整页刷新，若点击目录流程撞上该刷新会重置
            // 滚动动画；等网络空闲（含刷新后的第二次加载）再执行交互断言
            const response = await page.goto(`${lanBase}/guide/authoring`, { waitUntil: 'networkidle', timeout: 30_000 })
            const title = await page.title()
            const bodyText = await page.evaluate(() => document.body.textContent ?? '')
            check(
              '局域网 IP 打开 /guide/authoring：页面 title 含「页面编写」且未被 allow list 拦截',
              (response?.status() ?? 0) === 200 && title.includes('页面编写') && !bodyText.includes('Blocked request'),
              `status=${response?.status()} title=${JSON.stringify(title)}`,
            )

            // oas-anchor 升级且 shadow 内出现目录链接（客户端 JS 经局域网地址正常加载）
            await page.waitForFunction(
              () => {
                const host = document.querySelector('.docs-anchor')
                return host !== null && host.shadowRoot !== null && host.shadowRoot.querySelector('[part="link"]') !== null
              },
              null,
              { polling: 100, timeout: 15_000 },
            )
            const linkCount = await page.evaluate(() => {
              const host = document.querySelector('.docs-anchor')
              return host && host.shadowRoot ? host.shadowRoot.querySelectorAll('[part="link"]').length : 0
            })
            check('局域网 IP：.docs-anchor 已升级，shadow 内出现目录链接', linkCount > 0, `links=${linkCount}`)

            // 真鼠标点击右栏目录「代码块与高亮」→ 标题顶距顶 72px（容差 4）+ active 同步
            const spot: any = await page.evaluate(() => {
              const host = document.querySelector('.docs-anchor')
              if (!host || !host.shadowRoot) return { error: 'no-anchor' }
              const links = [...host.shadowRoot.querySelectorAll('[part="link"]')]
              const match = (raw: string | null) => {
                if (raw === '#代码块与高亮') return true
                try { return decodeURIComponent(raw ?? '') === '#代码块与高亮' } catch { return false }
              }
              const link = links.find((a) => match(a.getAttribute('href') ?? ''))
              if (!link) return { error: 'no-link', have: links.map((a) => a.getAttribute('href')) }
              const rect = link.getBoundingClientRect()
              const x = rect.left + rect.width / 2
              const y = rect.top + rect.height / 2
              const hit = document.elementFromPoint(x, y)
              const innerHit = host.shadowRoot && typeof host.shadowRoot.elementFromPoint === 'function'
                ? host.shadowRoot.elementFromPoint(x, y)
                : null
              const hitOk = (hit === host || (hit !== null && host.contains(hit))) &&
                innerHit !== null && (innerHit === link || link.contains(innerHit))
              return { x, y, hitOk, href: link.getAttribute('href') }
            })
            if (!spot.error && spot.hitOk) await page.mouse.click(spot.x, spot.y)

            let landed = false
            try {
              await page.waitForFunction(
                () => {
                  const el = document.querySelector('#代码块与高亮')
                  const host = document.querySelector('.docs-anchor')
                  if (!el || !host) return false
                  const top = el.getBoundingClientRect().top
                  return Math.abs(top - 72) <= 4 && (host.getAttribute('active') ?? '') === '#代码块与高亮'
                },
                null,
                { polling: 50, timeout: 8000 },
              )
              landed = true
            } catch { /* 下方读取现场报告失败 */ }
            const tocState: any = await page.evaluate(() => {
              const el = document.querySelector('#代码块与高亮')
              const host = document.querySelector('.docs-anchor')
              return {
                headingTop: el ? Math.round(el.getBoundingClientRect().top * 10) / 10 : null,
                active: host ? (host.getAttribute('active') ?? '') : '',
              }
            })
            check(
              '局域网 IP：真鼠标点击目录「代码块与高亮」→ 标题顶距顶 72px（容差 4）且 active 同步',
              landed && tocState.headingTop !== null && Math.abs(tocState.headingTop - 72) <= 4 &&
                tocState.active === '#代码块与高亮',
              JSON.stringify({ click: spot, landed, state: tocState }),
            )

            check('局域网 IP：console error / pageerror 为 0', consoleMessages.length === 0, consoleMessages.slice(0, 3).join(' | '))
          } finally {
            if (page) await page.close().catch(() => {})
          }
        },
      )

      /* ── 5. 纯 config host（不传 CLI --host） ───────────── */
      await withCli(
        'config.host = 0.0.0.0',
        (port) => ['dev', '--config', writeTempConfig({ host: '0.0.0.0', outDir: path.join(tempRoot, 'out-config-host') }), '--port', String(port)],
        async (entry, port) => {
          await waitHttpOk(`http://${lanIp}:${port}/`, entry)
          check('config.host = 0.0.0.0（不带 CLI --host）：经局域网 IP 访问 200', true)
        },
      )

      /* ── 6. 裸 --host ───────────────────────────────────── */
      {
        const help = startCli(['--help'])
        try {
          await new Promise<void>((resolve) => help.child.once('exit', resolve))
        } finally {
          await stopChild(help.child)
        }
        const helpText = stripAnsi(help.getOutput())
        check(
          '--host 用法文案：--help 含 dev / preview 的 --host 说明',
          (helpText.match(/--host <addr>/g) ?? []).length >= 2,
        )
      }
      await withCli(
        '裸 --host（紧跟 --port）',
        (port) => ['dev', '--config', writeTempConfig({ outDir: path.join(tempRoot, 'out-bare-before') }), '--host', '--port', String(port)],
        async (entry, port) => {
          await waitHttpOk(`http://${lanIp}:${port}/`, entry)
          check('裸 --host（紧跟 --port）：解析为 0.0.0.0 且不消费 --port，局域网 IP 200', true)
        },
      )
      await withCli(
        '裸 --host（放末尾）',
        (port) => ['dev', '--config', writeTempConfig({ outDir: path.join(tempRoot, 'out-bare-end') }), '--port', String(port), '--host'],
        async (entry, port) => {
          await waitHttpOk(`http://${lanIp}:${port}/`, entry)
          check('裸 --host（放末尾）：解析为 0.0.0.0，局域网 IP 200', true)
        },
      )

      /* ── 7. CLI 优先级高于 config ───────────────────────── */
      await withCli(
        'CLI 覆盖 config.host',
        (port) => ['dev', '--config', writeTempConfig({ host: '127.0.0.1', outDir: path.join(tempRoot, 'out-priority') }), '--port', String(port), '--host', '0.0.0.0'],
        async (entry, port) => {
          await waitHttpOk(`http://${lanIp}:${port}/`, entry)
          check('CLI --host 0.0.0.0 覆盖 config.host = 127.0.0.1：经局域网 IP 访问 200', true)
        },
      )

      /* ── 8. preview 的 host 支持 + 缺省向后兼容 ─────────── */
      await withCli(
        'preview --host 0.0.0.0',
        (port) => ['preview', '--config', writeTempConfig({ outDir: DIST_DIR.replace(/\\/g, '/') }), '--port', String(port), '--host', '0.0.0.0'],
        async (entry, port) => {
          await waitHttpOk(`http://${lanIp}:${port}/`, entry)
          check('preview --host 0.0.0.0：经局域网 IP 访问 200', true)
          const out = stripAnsi(entry.getOutput())
          check(
            'preview --host 0.0.0.0：保留原日志行并打印局域网地址提示',
            out.includes(`oaspress preview → http://localhost:${port}/`) &&
              out.includes(`oaspress preview 局域网地址 → http://${lanIp}:${port}/`),
          )
        },
      )
      await withCli(
        'preview 缺省',
        (port) => ['preview', '--config', writeTempConfig({ outDir: DIST_DIR.replace(/\\/g, '/') }), '--port', String(port)],
        async (entry, port) => {
          await waitHttpOk(`http://127.0.0.1:${port}/`, entry)
          check('preview 缺省不传 host：127.0.0.1 访问 200（向后兼容）', true)
          const out = stripAnsi(entry.getOutput())
          check(
            'preview 缺省不传 host：原日志行不变',
            out.includes(`oaspress preview → http://localhost:${port}/`) &&
              !out.includes('局域网地址'),
          )
          // D-H1：默认只绑本机回环，局域网 IP 不可达（历史上未配 host 实测绑 0.0.0.0，
          // 与文档「仅本机」相悖；连接被拒 / 超时均视为不可达）
          let lanReachable = true
          try {
            const lan = await fetchText(`http://${lanIp}:${port}/`, 3000)
            lanReachable = lan.status === 200
          } catch {
            lanReachable = false
          }
          check('preview 缺省不传 host：局域网 IP 不可达（默认绑回环，安全默认）', !lanReachable)
        },
      )

      /* ── 9. 端口占用 / 非法 host：友好中文报错 + 非零码退出（不裸崩） ── */
      {
        const port = await findFreePort()
        // 占位要拦住 dev（缺省绑定已归一为字面量 127.0.0.1）与 preview（显式
        // 127.0.0.1）：Windows 上 libuv 设 SO_REUSEADDR，:: 通配不拦具体地址
        // 绑定，因此对 127.0.0.1 与 ::1 各挂一个占位 listener
        const holders = await Promise.all(['127.0.0.1', '::1'].map((address) => new Promise<http.Server>((resolve, reject) => {
          const holder = http.createServer((_req, res) => { res.end('occupied') })
          holder.once('error', reject)
          holder.listen(port, address, () => resolve(holder))
        })))
        try {
          const previewEntry = track(startCli(['preview', '--config', writeTempConfig({ outDir: DIST_DIR.replace(/\\/g, '/') }), '--port', String(port)]))
          await pollUntil('preview 端口占用退出', async () => ({ ok: previewEntry.child.exitCode !== null, reason: `exitCode=${previewEntry.child.exitCode}` }), { timeoutMs: 30_000 })
          const previewOut = stripAnsi(previewEntry.getOutput())
          check('preview 端口占用：输出「端口 X 已被占用」中文提示', /端口 \d+ 已被占用/.test(previewOut), previewOut.split('\n').slice(-3).join(' | '))
          check('preview 端口占用：以非零码退出', previewEntry.child.exitCode === 1, `exitCode=${previewEntry.child.exitCode}`)
          check('preview 端口占用：不出现 EADDRINUSE 英文裸栈', !previewOut.includes('EADDRINUSE'), '')

          const devEntry = track(startCli(['dev', '--config', writeTempConfig({ outDir: path.join(tempRoot, 'out-busy-port') }), '--port', String(port)]))
          // dev 冷启动（内容扫描 + 高亮器 + 搜索索引）本身就需数十秒，监听失败
          // 发生在启动链路末尾：轮询窗口给足 120s
          await pollUntil('dev 端口占用退出', async () => ({ ok: devEntry.child.exitCode !== null, reason: `exitCode=${devEntry.child.exitCode}` }), { timeoutMs: 120_000 })
          const devOut = stripAnsi(devEntry.getOutput())
          check('dev 端口占用：输出「端口 X 已被占用」中文提示', /端口 \d+ 已被占用/.test(devOut), devOut.split('\n').slice(-3).join(' | '))
          check('dev 端口占用：以非零码退出', devEntry.child.exitCode === 1, `exitCode=${devEntry.child.exitCode}`)
          check('dev 端口占用：不出现 EADDRINUSE / already in use 英文原文', !devOut.includes('EADDRINUSE') && !devOut.includes('already in use'), '')
        } finally {
          for (const holder of holders) holder.close()
        }
      }
      {
        // 非法 host：preview 与 dev 都给「监听地址无效」友好报错并以非零码退出
        const port = await findFreePort()
        const previewEntry = track(startCli(['preview', '--config', writeTempConfig({ outDir: DIST_DIR.replace(/\\/g, '/') }), '--port', String(port), '--host', 'definitely-not-a-real-host.invalid']))
        await pollUntil('preview 非法 host 退出', async () => ({ ok: previewEntry.child.exitCode !== null, reason: `exitCode=${previewEntry.child.exitCode}` }), { timeoutMs: 30_000 })
        const previewOut = stripAnsi(previewEntry.getOutput())
        check('preview 非法 host：输出「监听地址无效」中文提示', previewOut.includes('监听地址无效'), previewOut.split('\n').slice(-3).join(' | '))
        check('preview 非法 host：以非零码退出', previewEntry.child.exitCode === 1, `exitCode=${previewEntry.child.exitCode}`)

        const devEntry = track(startCli(['dev', '--config', writeTempConfig({ outDir: path.join(tempRoot, 'out-bad-host') }), '--port', String(port), '--host', 'definitely-not-a-real-host.invalid']))
        await pollUntil('dev 非法 host 退出', async () => ({ ok: devEntry.child.exitCode !== null, reason: `exitCode=${devEntry.child.exitCode}` }), { timeoutMs: 120_000 })
        const devOut = stripAnsi(devEntry.getOutput())
        check('dev 非法 host：输出「监听地址无效」中文提示', devOut.includes('监听地址无效'), devOut.split('\n').slice(-3).join(' | '))
        check('dev 非法 host：以非零码退出', devEntry.child.exitCode === 1, `exitCode=${devEntry.child.exitCode}`)
      }
    } catch (error) {
      check('流程完成', false, error instanceof Error ? error.message.split('\n')[0] : String(error))
    } finally {
      for (const child of [...liveChildren]) await stopChild(child)
      try {
        rmSync(tempRoot, { recursive: true, force: true })
      } catch { /* 清理失败不影响判定 */ }
      // 穿越哨兵目录兜底清理（正常路径已在用完即删）
      try {
        rmSync(path.join(ROOT, `.tmp-host-traversal-${process.pid}`), { recursive: true, force: true })
      } catch { /* 清理失败不影响判定 */ }
    }
  })
})
