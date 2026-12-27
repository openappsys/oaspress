#!/usr/bin/env node
/**
 * dev 配置热重载实测（进程内 close + recreate 模型；独立临时站点，不动仓库 docs/，只杀自己进程）：
 *  1. 纯新增 .md 不改配置可直接访问路由；
 *  2. 配置语法错误：旧 server 不关闭、页面不被刷新（window marker 保留），仅告警，PID 不变；
 *  3. configDeps：只改配置 import 的本地依赖文件（不改主配置）也触发自动重载并使用新值；
 *  4. contentDir 目录切换与 host 监听地址变更均无需手动重启进程自动生效（同一 PID）；
 *  5. 骨架/连接线热重载、每代 dev 搜索临时目录随 close 回收零泄漏、全程无 pageerror。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import net from 'node:net'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DOCS_DIR = path.join(ROOT, 'docs')
const CLI_PATH = path.join(ROOT, 'packages', 'oaspress', 'dist', 'cli.js')
const require = createRequire(path.join(ROOT, 'package.json'))
const { chromium } = require('@playwright/test')

const TMP = path.join(ROOT, `.tmp-cfg-reload-${process.pid}-${Date.now()}`)
const CONTENT = path.join(TMP, 'site-content')
const CONFIG_PATH = path.join(TMP, 'oaspress.config.ts')
const PARTIAL_PATH = path.join(TMP, 'nav-partial.ts')

function findFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer()
    srv.once('error', reject)
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address()
      srv.close(() => resolve(port))
    })
  })
}

function getLanIp() {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const item of list ?? []) {
      if (item.family === 'IPv4' && !item.internal) return item.address
    }
  }
  return '127.0.0.1'
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function waitUntil(fn, { timeoutMs = 20000, intervalMs = 200, label = '' } = {}) {
  const deadline = Date.now() + timeoutMs
  let last
  while (Date.now() < deadline) {
    last = await fn()
    if (last) return last
    await sleep(intervalMs)
  }
  throw new Error(`超时未满足条件：${label}（最后返回：${JSON.stringify(last)?.slice(0, 200)}）`)
}

function writeNavPartial(items) {
  const list = items.map((it) => `{ text: ${JSON.stringify(it.text)}, link: ${JSON.stringify(it.link)} }`).join(', ')
  fs.writeFileSync(PARTIAL_PATH, `export const navItems = [${list}]\n`, 'utf8')
}

function writeConfig({ contentDir = './site-content', extraProps = '' } = {}) {
  const src = [
    "import { navItems } from './nav-partial.ts'",
    "import type { DocsConfig } from 'oaspress'",
    '',
    'export default {',
    "  title: 'CfgReloadSite',",
    "  lang: 'zh-CN',",
    `  contentDir: ${JSON.stringify(contentDir)},`,
    "  sidebar: [{ text: '指南', items: navItems }],",
    ...(extraProps ? [extraProps + ','] : []),
    '} satisfies DocsConfig',
    '',
  ].join('\n')
  fs.writeFileSync(CONFIG_PATH, src, 'utf8')
}

async function fetchOk(url) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(10000), cache: 'no-store' })
    return { status: r.status, text: await r.text() }
  } catch (e) {
    return { status: 0, text: String(e.message || e) }
  }
}

function startDev(port) {
  // 通过子进程包装脚本直接调 startDevServer（与 cli.ts 参数一致），并支持 IPC 'close' 走正常 server.close() 优雅关闭，
  // 以便验证关闭时各代资源回收；超时仍未退出再 taskkill 兜底。
  const distDir = path.dirname(CLI_PATH).replace(/\\/g, '/')
  const wrapper = [
    `import { startDevServer } from 'file:///${distDir}/dev.js'`,
    `import { loadConfig } from 'file:///${distDir}/config.js'`,
    'const configPath = process.argv[1]',
    'const port = Number(process.argv[2])',
    'const { config, configDir, dependencies } = await loadConfig(configPath, process.cwd(), { command: "serve" })',
    'const srv = await startDevServer({ config, configDir, port, host: undefined, configPath, configDeps: dependencies })',
    'process.on("message", async (m) => { if (m === "close") { await srv.close(); process.exit(0) } })',
  ].join('\n')
  const child = spawn(process.execPath, ['--input-type=module', '-e', wrapper, CONFIG_PATH, String(port)], {
    cwd: TMP,
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    shell: false,
  })
  let output = ''
  child.stdout.on('data', (c) => { output += c.toString() })
  child.stderr.on('data', (c) => { output += c.toString() })
  return { child, getOutput: () => output }
}

async function stopTree(child) {
  if (!child || child.exitCode !== null) return
  const exited = new Promise((resolve) => child.once('exit', resolve))
  if (child.connected) child.send('close')
  const graceful = await Promise.race([exited.then(() => true), sleep(8000).then(() => false)])
  if (!graceful) {
    if (process.platform === 'win32') {
      try { spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }) } catch {}
      if (child.exitCode === null) child.kill('SIGKILL')
    } else {
      try { child.kill('SIGKILL') } catch {}
    }
    await Promise.race([exited, sleep(3000)])
  }
}

const results = []
function check(name, ok, detail = '') {
  results.push({ name, ok: !!ok })
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}${detail !== '' ? ` — ${String(detail).slice(0, 200)}` : ''}`)
}

/**
 * 临时站点走「包内默认客户端入口」路径（零 assets 文件）：
 * 框架自动加载包内基线样式与客户端运行时，临时站点只写 markdown 与配置。
 */
function prepareContentDir(targetContentDir) {
  fs.mkdirSync(targetContentDir, { recursive: true })
}

async function main() {
  const port = await findFreePort()
  const base = `http://localhost:${port}`
  const lanIp = getLanIp()
  const searchDirsBefore = new Set(fs.readdirSync(os.tmpdir()).filter((d) => d.startsWith('oaspress-search-')))

  fs.mkdirSync(CONTENT, { recursive: true })
  fs.writeFileSync(path.join(TMP, 'package.json'), JSON.stringify({ name: 'cfg-reload-tmp', private: true, type: 'module' }, null, 2), 'utf8')
  fs.symlinkSync(path.join(DOCS_DIR, 'node_modules'), path.join(TMP, 'node_modules'), 'junction')
  prepareContentDir(CONTENT)

  fs.writeFileSync(path.join(CONTENT, 'index.md'), '---\ntitle: 首页\n---\n\n# 首页测试\n\n初始正文。\n', 'utf8')
  writeNavPartial([{ text: '首页', link: '/' }])
  writeConfig()

  let child = null
  let browser = null
  let getOutput = () => '(dev process not started)'
  try {
    const started = startDev(port)
    child = started.child
    getOutput = started.getOutput
    const pid = child.pid

    await waitUntil(async () => {
      const r = await fetchOk(`${base}/`)
      return r.status === 200 && r.text.includes('<oas-sidenav') ? r.text : null
    }, { timeoutMs: 60000, label: 'dev initial HTML with local config import ready' })

    check('dev 启动成功且 loadConfigFromFile 支持配置 import 本地依赖模块', child.exitCode === null && pid > 0)
    const initHtml = (await fetchOk(`${base}/`)).text
    check('初始侧栏仅首页入口', initHtml.includes('href="/"') && !initHtml.includes('/guide/hot'))

    // 1. 纯新增 .md 不改配置可直接访问
    fs.writeFileSync(path.join(CONTENT, 'guide-hot.md'), '---\ntitle: 配置热更测试页\n---\n\n# 配置热更测试页\n\nHOT_PAGE_BODY_MARK\n', 'utf8')
    await waitUntil(async () => (await fetchOk(`${base}/guide-hot`)).status === 200, { label: 'new md route live without restart' })
    check('纯新增 .md 文件无需重启即可直接访问路由', child.pid === pid)

    // 2. configDeps：只改 nav-partial.ts（不碰主配置文件，主配置全程合法）→ 自动 close+recreate 重载并取到新值
    browser = await chromium.launch()
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage()
    const pageErrors = []
    const browserLogs = []
    page.on('pageerror', (e) => pageErrors.push(e.message))
    page.on('console', (m) => { browserLogs.push(`${m.type()}: ${m.text()}`); if (browserLogs.length > 120) browserLogs.shift() })
    await page.goto(`${base}/`, { waitUntil: 'networkidle' })
    await page.evaluate(() => { window.__keepMarker = 'keep-alive-token' })

    writeNavPartial([
      { text: '首页', link: '/' },
      { text: '依赖热更入口', link: '/guide-hot' },
    ])
    await page.waitForFunction(
      () => window.__keepMarker === undefined && [...document.querySelectorAll('#docs-nav-desktop a.oas-sidenav-link')].some((a) => a.textContent?.includes('依赖热更入口') && a.getAttribute('href') === '/guide-hot'),
      null,
      { timeout: 25000 },
    )
    check('configDeps：只改本地依赖文件自动触发重建并使用重算后的新值', child.pid === pid && getOutput().includes('restarting server...') && getOutput().includes('配置已重载'))

    // full-reload 兜底可能在配置重载完成瞬间触发整页刷新，与紧随的点击存在一次
    // 竞态：点击后未完成 SPA 跳转则等页面稳定后重试一次（断言不变：最终必须 SPA
    // 到达目标页且标题正确）
    await page.click('#docs-nav-desktop a.oas-sidenav-link[href="/guide-hot"]')
    try {
      await page.waitForFunction(() => location.pathname === '/guide-hot' && document.querySelector('main h1')?.textContent?.trim() === '配置热更测试页', null, { timeout: 10000 })
    } catch {
      await page.waitForLoadState('load')
      await page.click('#docs-nav-desktop a.oas-sidenav-link[href="/guide-hot"]')
      await page.waitForFunction(() => location.pathname === '/guide-hot' && document.querySelector('main h1')?.textContent?.trim() === '配置热更测试页', null, { timeout: 10000 })
    }
    check('点击自动新增的侧栏链接正常打开页面', await page.evaluate(() => document.querySelector('main')?.textContent?.includes('HOT_PAGE_BODY_MARK')))

    // 3. 写坏主配置：保留当前 server 与页面不刷新（marker 原样保留且 0 次主框架导航）；修好后自动恢复
    // 先等上一次成功重建的页面完成 load 与网络空闲，避免把上一次重启的收尾加载/模块优化刷新
    // 误算进本次「写坏配置」观察窗；再用主框架 framenavigated 精确计量写坏配置落盘后的刷新次数。
    await page.waitForLoadState('load')
    await page.waitForLoadState('networkidle')
    await page.evaluate(() => { window.__keepMarker2 = 'keep-2-token' })
    let brokenWritten = false
    let navigationsAfterBroken = 0
    const onFrameNavigated = (frame) => {
      if (frame === page.mainFrame() && brokenWritten) navigationsAfterBroken++
    }
    page.on('framenavigated', onFrameNavigated)
    fs.writeFileSync(CONFIG_PATH, "export default { sidebar: [ { text: 'broken\n", 'utf8')
    brokenWritten = true
    await waitUntil(() => getOutput().includes('配置解析失败，保留当前运行中的服务'), { timeoutMs: 20000, label: 'broken config warning logged' })
    await sleep(800)
    page.off('framenavigated', onFrameNavigated)
    const markerAfterBroken = await page.evaluate(() => window.__keepMarker2 ?? null)
    const afterBrokenHtml = (await fetchOk(`${base}/`)).text
    check('配置语法错误：旧 server 未关闭、页面未刷新（marker 保留且 0 次导航、进程存活）', markerAfterBroken === 'keep-2-token' && navigationsAfterBroken === 0 && child.exitCode === null && child.pid === pid, `marker=${String(markerAfterBroken)} nav=${navigationsAfterBroken}`)
    check('配置语法错误：HTTP 服务仍返回上一份有效侧栏', afterBrokenHtml.includes('/guide-hot') && !afterBrokenHtml.includes('broken'))

    writeNavPartial([{ text: '首页', link: '/' }])
    writeConfig()
    try {
      await page.waitForFunction(
        () => window.__keepMarker2 === undefined && ![...document.querySelectorAll('#docs-nav-desktop a.oas-sidenav-link')].some((a) => a.getAttribute('href') === '/guide-hot'),
        null,
        { timeout: 25000 },
      )
    } catch (e) {
      const snap = await page.evaluate(() => ({
        href: location.href,
        marker2: window.__keepMarker2 ?? null,
        links: [...document.querySelectorAll('#docs-nav-desktop a.oas-sidenav-link')].map((a) => a.getAttribute('href')),
        visibility: document.visibilityState,
      })).catch((err) => String(err))
      console.error('step3 timeout browser snapshot:', JSON.stringify(snap))
      console.error('browser logs tail:\n' + browserLogs.slice(-40).join('\n'))
      throw e
    }
    check('修好主配置后自动重建恢复（侧栏回到初始项且页面刷新）', child.pid === pid)
    await page.goto(`${base}/`, { waitUntil: 'networkidle' })

    // 4. contentDir 切换：同进程自动换内容目录，无需手动重启
    const CONTENT2 = path.join(TMP, 'site-two')
    prepareContentDir(CONTENT2)
    fs.writeFileSync(path.join(CONTENT2, 'index.md'), '---\ntitle: 第二目录首页\n---\n\n# 第二目录首页\n', 'utf8')
    fs.writeFileSync(path.join(CONTENT2, 'new-dir-page.md'), '---\ntitle: 新目录专属页\n---\n\n# 新目录专属页\n\nSECOND_DIR_MARK\n', 'utf8')
    writeConfig({ contentDir: './site-two' })
    await waitUntil(async () => {
      const r = await fetchOk(`${base}/new-dir-page`)
      return r.status === 200 && r.text.includes('SECOND_DIR_MARK')
    }, { timeoutMs: 25000, label: 'contentDir switch route from new directory live' })
    const newRootHtml = (await fetchOk(`${base}/`)).text
    check('contentDir 切换自动生效（新目录路由与首页可读、PID 不变、无需手动重启）', newRootHtml.includes('第二目录首页') && child.exitCode === null && child.pid === pid)

    // 5. host 监听地址变更：用真实网络可达性做双向验证（局域网 IP 由不可达 → 可达 → 再不可达），PID 不变
    check('改 host 前默认仅绑回环地址（局域网 IP 不可达）', (await fetchOk(`http://${lanIp}:${port}/`)).status !== 200)
    writeConfig({ contentDir: './site-two', extraProps: "host: '0.0.0.0'" })
    await waitUntil(async () => (await fetchOk(`http://${lanIp}:${port}/`)).status === 200, { timeoutMs: 25000, label: 'LAN IP reachable after host rebind to 0.0.0.0' })
    check('host 改为 0.0.0.0 自动重绑生效（局域网 IP 200、localhost 200、同一 PID）', child.pid === pid && (await fetchOk(`http://localhost:${port}/`)).status === 200)

    writeConfig({ contentDir: './site-two' })
    await waitUntil(async () => (await fetchOk(`http://${lanIp}:${port}/`)).status !== 200, { timeoutMs: 25000, label: 'LAN IP unreachable again after host removed' })
    check('移除 host 配置后自动重绑回默认回环（局域网 IP 再次不可达、localhost 200、同一 PID）', (await fetchOk(`http://localhost:${port}/`)).status === 200 && child.pid === pid)

    // 6. 骨架与连接线热重载
    writeConfig({ contentDir: './site-two', extraProps: "host: '0.0.0.0', shellLayout: 'sidebar-first', sidebarTreeLines: true" })
    await waitUntil(async () => {
      const r = await fetchOk(`${base}/`)
      return r.status === 200 && r.text.includes('data-shell-layout="sidebar-first"') && r.text.includes('tree-lines')
    }, { timeoutMs: 25000, label: 'shellLayout/sidebarTreeLines hot applied' })
    check('shellLayout 与 sidebarTreeLines 配置随重建生效', true)

    await page.goto(`${base}/`, { waitUntil: 'networkidle' }).catch(() => {})
    await page.waitForTimeout(500)
    check('全部重建后浏览器页面可正常渲染且无 pageerror', (await page.evaluate(() => !!document.querySelector('main'))) && pageErrors.length === 0, JSON.stringify(pageErrors.slice(0, 3)))

    const failed = results.filter((r) => !r.ok)
    console.log(`\n[config-reload-test] 结果：${results.length - failed.length}/${results.length} 通过`)
    if (failed.length) process.exitCode = 1
  } catch (error) {
    console.error('[config-reload-test] 异常：', error)
    console.error('--- dev server output tail ---\n' + getOutput().slice(-3000))
    process.exitCode = 1
  } finally {
    if (browser) await browser.close().catch(() => {})
    if (child) await stopTree(child)
    try { fs.unlinkSync(path.join(TMP, 'node_modules')) } catch {}
    try { fs.rmSync(TMP, { recursive: true, force: true }) } catch {}

    // 核验：本测试创建的搜索临时目录均已随各代 close 回收（按目录内 index.html 含本站标题归属识别）
    await sleep(500)
    const candidateDirs = fs.readdirSync(os.tmpdir())
      .filter((d) => d.startsWith('oaspress-search-') && !searchDirsBefore.has(d))
      .filter((d) => {
        const idx = path.join(os.tmpdir(), d, 'index.html')
        try { return fs.existsSync(idx) && fs.readFileSync(idx, 'utf8').includes('CfgReloadSite') } catch { return false }
      })
    // 测试失败硬杀子进程时其进程内钩子不执行，这里统一回收本测试临时目录并验证正常关闭路径无遗留
    const hardKillLeakCount = candidateDirs.length
    if (process.exitCode) {
      for (const d of candidateDirs) {
        try { fs.rmSync(path.join(os.tmpdir(), d), { recursive: true, force: true }) } catch {}
      }
    }
    const leakedOurDirs = process.exitCode ? [] : candidateDirs
    if (process.exitCode && hardKillLeakCount > 0) console.log(`  （异常中止硬杀子进程产生的 ${hardKillLeakCount} 个临时目录已在测试收尾统一回收）`)
    const junctionIntact = fs.existsSync(path.join(DOCS_DIR, 'node_modules', '@oas-ui', 'theme'))
    console.log(`[config-reload-test] 临时站点目录清理=${!fs.existsSync(TMP)}，共享依赖完好=${junctionIntact}，本测试泄漏的搜索临时目录=${leakedOurDirs.length}`)
    if (fs.existsSync(TMP) || !junctionIntact || leakedOurDirs.length > 0 || process.exitCode) process.exitCode = 1
  }
}

await main()
