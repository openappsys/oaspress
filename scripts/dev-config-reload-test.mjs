#!/usr/bin/env node
/**
 * dev 配置文件热重载实测（独立临时站点，不动仓库 docs/ 示例站内容，只杀自己启动的进程）：
 * 机制：站点配置文件经插件登记进 Vite configFileDependencies，走 Vite 原生 isConfigDependency
 * 分支 server.restart() 重建中间件栈（不手搓广播或进程内闭包替换）。
 * 断言覆盖：新增文件直达访问、改 sidebar 自动刷新出侧栏入口、PID 不变、点击新入口正常、
 * 语法错误回退上一份有效配置不挂服务、修好后自动恢复、骨架/tree-lines 与新高亮语言热生效、
 * host 监听绑定提示需手动重启但原端口服务不断。
 */
import fs from 'node:fs'
import { spawn, spawnSync } from 'node:child_process'
import net from 'node:net'
import path from 'node:path'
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

function writeConfig({ title = 'CfgReloadSite', extraItems = [], extraProps = '' }) {
  const items = [{ text: '首页', link: '/' }, ...extraItems]
    .map((it) => `{ text: ${JSON.stringify(it.text)}, link: ${JSON.stringify(it.link)} }`)
    .join(', ')
  const src = [
    "import type { DocsConfig } from 'oaspress'",
    '',
    'export default {',
    `  title: ${JSON.stringify(title)},`,
    "  lang: 'zh-CN',",
    "  contentDir: './site-content',",
    `  sidebar: [{ text: '指南', items: [${items}] }],`,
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
  const child = spawn(process.execPath, [CLI_PATH, 'dev', '--config', CONFIG_PATH, '--port', String(port)], {
    cwd: TMP,
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: false,
  })
  let output = ''
  child.stdout.on('data', (c) => { output += c.toString() })
  child.stderr.on('data', (c) => { output += c.toString() })
  return { child, getOutput: () => output }
}

async function stopTree(child) {
  if (!child || child.exitCode !== null) return
  try { spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }) } catch {}
  if (child.exitCode === null) child.kill('SIGKILL')
  await new Promise((resolve) => {
    const t = setTimeout(resolve, 3000)
    child.once('exit', () => { clearTimeout(t); resolve() })
  })
}

const results = []
function check(name, ok, detail = '') {
  results.push({ name, ok: !!ok })
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}${detail !== '' ? ` — ${String(detail).slice(0, 200)}` : ''}`)
}

async function main() {
  const port = await findFreePort()
  const base = `http://localhost:${port}`

  fs.mkdirSync(CONTENT, { recursive: true })
  fs.writeFileSync(path.join(TMP, 'package.json'), JSON.stringify({ name: 'cfg-reload-tmp', private: true, type: 'module' }, null, 2), 'utf8')
  fs.symlinkSync(path.join(DOCS_DIR, 'node_modules'), path.join(TMP, 'node_modules'), 'junction')
  fs.cpSync(path.join(DOCS_DIR, 'assets'), path.join(CONTENT, 'assets'), { recursive: true })
  const clientFile = path.join(CONTENT, 'assets', 'client.ts')
  let clientTs = fs.readFileSync(clientFile, 'utf8')
  clientTs = clientTs.replace(
    /import \{ MOON_ICON_SVG, SUN_ICON_SVG \} from ['"][^'"]*theme-icons\.js['"]/,
    "const MOON_ICON_SVG = ''\nconst SUN_ICON_SVG = ''",
  )
  if (!clientTs.includes("const MOON_ICON_SVG = ''")) throw new Error('fixture client.ts icon import replace failed')
  fs.writeFileSync(clientFile, clientTs, 'utf8')

  fs.writeFileSync(path.join(CONTENT, 'index.md'), '---\ntitle: 首页\ndescription: 配置热重载测试首页\n---\n\n# 首页测试\n\n初始正文。\n', 'utf8')
  fs.mkdirSync(path.join(CONTENT, 'guide'), { recursive: true })
  writeConfig({})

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
    }, { timeoutMs: 60000, label: 'dev server initial HTML ready' })

    check('临时站点 dev 启动成功（config 位于 contentDir 外）', child.exitCode === null)
    check('dev HTML 响应带 Cache-Control: no-store', (await fetch(`${base}/`)).headers.get('cache-control') === 'no-store')

    const initialHtml = (await fetchOk(`${base}/`)).text
    check('初始侧栏仅有首页链接且未出现后续新增项', initialHtml.includes('href="/"') && !initialHtml.includes('/guide/hot'))

    fs.writeFileSync(path.join(CONTENT, 'guide', 'hot.md'), '---\ntitle: 配置热更测试页\n---\n\n# 配置热更测试页\n\nHOT_PAGE_BODY_MARK\n', 'utf8')
    await waitUntil(async () => (await fetchOk(`${base}/guide/hot`)).status === 200, { label: 'new md route live without restart' })
    check('纯新增 .md 文件无需重启即可访问路由', true)
    const beforeCfgEdit = (await fetchOk(`${base}/`)).text
    check('未改 sidebar 配置前侧栏尚未包含新文件入口（侧栏由 config 决定）', !beforeCfgEdit.includes('href="/guide/hot"'))

    browser = await chromium.launch()
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } })
    const page = await ctx.newPage()
    const pageErrors = []
    page.on('pageerror', (e) => pageErrors.push(e.message))
    await page.goto(`${base}/`, { waitUntil: 'networkidle' })
    await page.evaluate(() => { window.__cfgBefore = 'alive' })

    // 同时保存新 .md 与配置：走 Vite 原生配置重启一次收敛，不与 content-changed 打架
    fs.writeFileSync(path.join(CONTENT, 'guide', 'hot.md'), '---\ntitle: 配置热更测试页\n---\n\n# 配置热更测试页\n\nHOT_PAGE_BODY_MARK_V2\n', 'utf8')
    writeConfig({ extraItems: [{ text: '配置热更测试页', link: '/guide/hot' }] })
    await page.waitForFunction(
      () => window.__cfgBefore === undefined && !!document.querySelector('#docs-nav-desktop a.oas-sidenav-link[href="/guide/hot"]'),
      null,
      { timeout: 25000 },
    )
    check('改 sidebar 配置后浏览器自动刷新且出现新侧栏入口（无需手动重启）', true)
    check('热重载过程 dev 进程未退出（同一 PID）', child.exitCode === null && child.pid === pid)

    await page.click('#docs-nav-desktop a.oas-sidenav-link[href="/guide/hot"]')
    await page.waitForFunction(() => location.pathname === '/guide/hot' && document.querySelector('main h1')?.textContent?.trim() === '配置热更测试页', null, { timeout: 10000 })
    const bodyHasMark = await page.evaluate(() => document.querySelector('main')?.textContent?.includes('HOT_PAGE_BODY_MARK'))
    check('点击新侧栏入口打开新页面且正文内容正确', bodyHasMark === true)

    // 写坏配置：终端输出告警，服务不挂且保留上一份有效侧栏
    fs.writeFileSync(CONFIG_PATH, "export default { sidebar: [ { text: '未闭合的配置\n", 'utf8')
    await waitUntil(() => getOutput().includes('配置有误，沿用上一份有效配置'), { timeoutMs: 20000, label: 'invalid config fallback warning logged' })
    await sleep(1200)
    const brokenState = await fetchOk(`${base}/`)
    check('配置语法错误时 dev 进程仍存活且保留上一份有效侧栏配置', child.exitCode === null && brokenState.status === 200 && brokenState.text.includes('href="/guide/hot"'))

    // 修好后自动恢复出新侧栏条目
    fs.writeFileSync(path.join(CONTENT, 'guide', 'second.md'), '---\ntitle: 恢复后页面\n---\n\n# 恢复后页面\n', 'utf8')
    writeConfig({
      extraItems: [
        { text: '配置热更测试页', link: '/guide/hot' },
        { text: '恢复后条目', link: '/guide/second' },
      ],
    })
    await waitUntil(async () => {
      const r = await fetchOk(`${base}/guide/hot`)
      return r.status === 200 && r.text.includes('href="/guide/second"') && r.text.includes('href="/guide/hot"')
    }, { timeoutMs: 20000, label: 'server serves recovered sidebar after fix' })
    await page.reload({ waitUntil: 'networkidle' }).catch(() => {})
    await page.waitForFunction(
      () => {
        const links = [...document.querySelectorAll('#docs-nav-desktop a.oas-sidenav-link')].map((a) => a.getAttribute('href'))
        return links.includes('/guide/hot') && links.includes('/guide/second')
      },
      null,
      { timeout: 20000 },
    )
    check('写坏后修配自动恢复，侧栏包含全部新条目且页面正常渲染', true)

    // 骨架与连接线配置热重载
    writeConfig({
      extraItems: [
        { text: '配置热更测试页', link: '/guide/hot' },
        { text: '新语言页', link: '/guide/lang' },
      ],
      extraProps: "shellLayout: 'sidebar-first', sidebarTreeLines: true",
    })
    fs.writeFileSync(path.join(CONTENT, 'guide', 'lang.md'), '---\ntitle: 新语言页\n---\n\n# 新语言页\n\n```rust\nfn main() { let answer = 42; }\n```\n', 'utf8')
    await waitUntil(async () => {
      const r = await fetchOk(`${base}/guide/lang`)
      return r.status === 200 && r.text.includes('data-shell-layout="sidebar-first"') && r.text.includes('tree-lines')
    }, { timeoutMs: 20000, label: 'shellLayout/tree-lines hot reloaded on server' })
    const langHtml = (await fetchOk(`${base}/guide/lang`)).text
    check('shellLayout 与 sidebarTreeLines 配置热重载生效', true)
    check('配置重载时高亮器同步重扫新语言（rust 不再按纯文本兜底）', langHtml.includes('<pre class="shiki') && !langHtml.includes('docs-code-plain'))

    // host 变更：监听绑定保持原端口并提示需重启，原服务正常
    writeConfig({
      extraItems: [
        { text: '配置热更测试页', link: '/guide/hot' },
        { text: '新语言页', link: '/guide/lang' },
      ],
      extraProps: "host: '0.0.0.0'",
    })
    await waitUntil(() => getOutput().includes('host 监听地址变更需重启 dev'), { timeoutMs: 20000, label: 'host restart notice logged' })
    const afterHostChange = await fetchOk(`${base}/guide/hot`)
    check('host 配置变更仅提示需重启监听绑定，原端口服务与页面仍正常', afterHostChange.status === 200 && child.exitCode === null)

    check('配置热重载全流程无浏览器 pageerror', pageErrors.length === 0, JSON.stringify(pageErrors.slice(0, 3)))

    const failed = results.filter((r) => !r.ok)
    console.log(`\n[config-reload-test] 结果：${results.length - failed.length}/${results.length} 通过`)
    if (failed.length) {
      console.log('--- dev server output tail ---\n' + getOutput().slice(-2000))
      process.exitCode = 1
    }
  } catch (error) {
    console.error('[config-reload-test] 异常：', error)
    console.error('--- dev server output tail ---\n' + getOutput().slice(-3000))
    process.exitCode = 1
  } finally {
    if (browser) await browser.close().catch(() => {})
    if (child) await stopTree(child)
    try { fs.unlinkSync(path.join(TMP, 'node_modules')) } catch {}
    try { fs.rmSync(TMP, { recursive: true, force: true }) } catch {}
    const junctionTarget = path.join(DOCS_DIR, 'node_modules', '@oas-ui', 'theme')
    console.log(`[config-reload-test] 临时目录已清理=${!fs.existsSync(TMP)}，共享依赖完好=${fs.existsSync(junctionTarget)}`)
    if (fs.existsSync(TMP) || !fs.existsSync(junctionTarget)) process.exitCode = 1
  }
}

await main()
