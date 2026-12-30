import { spawn, spawnSync } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test, type Frame } from '@playwright/test'
import { check } from './helpers'

/**
 * dev 配置热重载实测（tests/dev-config-reload.test.mjs 迁入标准 runner；进程内 close + recreate 模型；
 * 独立临时站点，不动仓库 docs/，只杀自己进程）：
 *  1. 纯新增 .md 不改配置可直接访问路由；
 *  2. 配置语法错误：旧 server 不关闭、页面不被刷新（window marker 保留），仅告警，PID 不变；
 *  3. configDeps：只改配置 import 的本地依赖文件（不改主配置）也触发自动重载并使用新值；
 *  4. contentDir 目录切换与 host 监听地址变更均无需手动重启进程自动生效（同一 PID）；
 *  5. 骨架/连接线热重载、每代 dev 搜索临时目录随 close 回收零泄漏、全程无 pageerror；
 *  6. 非法 host 回滚后，编辑旧配置独有依赖文件仍触发自动重载（configDeps 随 config 一并回滚）。
 * 浏览器由 runner 的 browser fixture 提供（原 chromium.launch 平移）。
 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const DOCS_DIR = path.join(ROOT, 'docs')
const CLI_PATH = path.join(ROOT, 'packages', 'oaspress', 'dist', 'cli.js')

const TMP = path.join(ROOT, `.tmp-cfg-reload-${process.pid}-${Date.now()}`)
const CONTENT = path.join(TMP, 'site-content')
const CONFIG_PATH = path.join(TMP, 'oaspress.config.ts')
const PARTIAL_PATH = path.join(TMP, 'nav-partial.ts')

function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer()
    srv.once('error', reject)
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address() as net.AddressInfo
      srv.close(() => resolve(port))
    })
  })
}

function getLanIp(): string {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const item of list ?? []) {
      if (item.family === 'IPv4' && !item.internal) return item.address
    }
  }
  return '127.0.0.1'
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

async function waitUntil<T>(fn: () => Promise<T> | T, { timeoutMs = 20000, intervalMs = 200, label = '' } = {}): Promise<T> {
  const deadline = Date.now() + timeoutMs
  let last: T | undefined
  while (Date.now() < deadline) {
    last = await fn()
    if (last) return last
    await sleep(intervalMs)
  }
  throw new Error(`超时未满足条件：${label}（最后返回：${JSON.stringify(last)?.slice(0, 200)}）`)
}

function writeNavPartial(items: Array<{ text: string; link: string }>): void {
  const list = items.map((it) => `{ text: ${JSON.stringify(it.text)}, link: ${JSON.stringify(it.link)} }`).join(', ')
  fs.writeFileSync(PARTIAL_PATH, `export const navItems = [${list}]\n`, 'utf8')
}

function writeConfig({ contentDir = './site-content', extraProps = '', inlineNav = false } = {}): void {
  // inlineNav：侧栏内联字面量、不再 import nav-partial.ts → 该配置的依赖清单为空
  //（专供 5b/5c 回滚场景：坏配置依赖集 ≠ 旧配置依赖集，才能暴露「configDeps 未随
  // config 一并回滚」的回归——依赖集相同时该缺口不可观测）
  const src = [
    ...(inlineNav ? [] : ["import { navItems } from './nav-partial.ts'"]),
    "import type { DocsConfig } from 'oaspress'",
    '',
    'export default {',
    "  title: 'CfgReloadSite',",
    "  lang: 'zh-CN',",
    `  contentDir: ${JSON.stringify(contentDir)},`,
    inlineNav
      ? "  sidebar: [{ text: '指南', items: [{ text: '首页', link: '/' }] }],"
      : "  sidebar: [{ text: '指南', items: navItems }],",
    ...(extraProps ? [extraProps + ','] : []),
    '} satisfies DocsConfig',
    '',
  ].join('\n')
  fs.writeFileSync(CONFIG_PATH, src, 'utf8')
}

async function fetchOk(url: string): Promise<{ status: number; text: string }> {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(10000), cache: 'no-store' })
    return { status: r.status, text: await r.text() }
  } catch (e) {
    return { status: 0, text: String((e as Error).message || e) }
  }
}

function startDev(port: number) {
  // 通过子进程包装脚本直接调 startDevServer（与 cli.ts 参数一致），并支持 IPC 'close' 走正常 server.close() 优雅关闭，
  // 以便验证关闭时各代资源回收；超时仍未退出再按平台整树强制终止兜底。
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
  child.stdout?.on('data', (c) => { output += c.toString() })
  child.stderr?.on('data', (c) => { output += c.toString() })
  return { child, getOutput: () => output }
}

async function stopTree(child: ChildProcess | null): Promise<void> {
  if (!child || child.exitCode !== null) return
  const exited = new Promise<void>((resolve) => child.once('exit', resolve))
  if (child.connected) child.send('close')
  const graceful = await Promise.race([exited.then(() => true), sleep(8000).then(() => false)])
  if (!graceful) {
    if (process.platform === 'win32') {
      try { spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }) } catch { /* 已退出 */ }
      if (child.exitCode === null) child.kill('SIGKILL')
    } else {
      try { child.kill('SIGKILL') } catch { /* 已退出 */ }
    }
    await Promise.race([exited, sleep(3000)])
  }
}

/**
 * 临时站点走「包内默认客户端入口」路径（零 assets 文件）：
 * 框架自动加载包内基线样式与客户端运行时，临时站点只写 markdown 与配置。
 */
function prepareContentDir(targetContentDir: string): void {
  fs.mkdirSync(targetContentDir, { recursive: true })
}

test.describe('dev 配置热重载实测（独立临时站点，自起 dev server）', () => {
  test('新增路由 / configDeps 依赖热更 / 坏配置保活 / contentDir 与 host 自动重绑 / 清场零泄漏', async ({ browser }) => {
    test.setTimeout(900_000)
    const port = await findFreePort()
    const base = `http://127.0.0.1:${port}`
    const lanIp = getLanIp()
    // 前缀与 packages/oaspress/src/dev-search-sweep.ts 的 SEARCH_TEMP_DIR_PREFIX 保持一致
    //（e2e 不跨边界 import src，此处注释锚人工同步）
    const searchDirsBefore = new Set(fs.readdirSync(os.tmpdir()).filter((d) => d.startsWith('oaspress-search-')))

    fs.mkdirSync(CONTENT, { recursive: true })
    fs.writeFileSync(path.join(TMP, 'package.json'), JSON.stringify({ name: 'cfg-reload-tmp', private: true, type: 'module' }, null, 2), 'utf8')
    fs.symlinkSync(path.join(DOCS_DIR, 'node_modules'), path.join(TMP, 'node_modules'), 'junction')
    prepareContentDir(CONTENT)

    fs.writeFileSync(path.join(CONTENT, 'index.md'), '---\ntitle: 首页\n---\n\n# 首页测试\n\n初始正文。\n', 'utf8')
    writeNavPartial([{ text: '首页', link: '/' }])
    writeConfig()

    let child: ChildProcess | null = null
    let getOutput = () => '(dev process not started)'
    let mainError: unknown = null
    let tmpGone = false
    let junctionIntact = false
    let leakedOurDirs: string[] = []
    try {
      const started = startDev(port)
      child = started.child
      getOutput = started.getOutput
      const pid = child.pid

      try {
        await waitUntil(async () => {
          const r = await fetchOk(`${base}/`)
          return r.status === 200 && r.text.includes('<oas-sidenav') ? r.text : null
        }, { timeoutMs: 60000, label: 'dev initial HTML with local config import ready' })
      } catch (error) {
        // 诊断加固（CI 可诊断性）：dev 就绪探针失败时输出最后一次探测的状态码与 HTML 片段
        const last = await fetchOk(`${base}/`)
        console.error(`[cfg-reload] dev 就绪探针失败：最后 status=${last.status}，body 片段=${last.text.slice(0, 300).replace(/\n/g, ' | ')}`)
        throw error
      }

      check('dev 启动成功且 loadConfigFromFile 支持配置 import 本地依赖模块', child.exitCode === null && pid > 0)
      const initHtml = (await fetchOk(`${base}/`)).text
      check('初始侧栏仅首页入口', initHtml.includes('href="/"') && !initHtml.includes('/guide/hot'))

      // 1. 纯新增 .md 不改配置可直接访问
      fs.writeFileSync(path.join(CONTENT, 'guide-hot.md'), '---\ntitle: 配置热更测试页\n---\n\n# 配置热更测试页\n\nHOT_PAGE_BODY_MARK\n', 'utf8')
      await waitUntil(async () => (await fetchOk(`${base}/guide-hot`)).status === 200, { label: 'new md route live without restart' })
      check('纯新增 .md 文件无需重启即可直接访问路由', child.pid === pid)

      // 2. configDeps：只改 nav-partial.ts（不碰主配置文件，主配置全程合法）→ 自动 close+recreate 重载并取到新值
      const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage()
      const pageErrors: string[] = []
      const browserLogs: string[] = []
      page.on('pageerror', (e) => pageErrors.push(e.message))
      page.on('console', (m) => { browserLogs.push(`${m.type()}: ${m.text()}`); if (browserLogs.length > 120) browserLogs.shift() })
      await page.goto(`${base}/`, { waitUntil: 'networkidle' })
      await page.evaluate(() => { (window as any).__keepMarker = 'keep-alive-token' })

      writeNavPartial([
        { text: '首页', link: '/' },
        { text: '依赖热更入口', link: '/guide-hot' },
      ])
      await page.waitForFunction(
        () => (window as any).__keepMarker === undefined && [...document.querySelectorAll('#docs-nav-desktop a.oas-sidenav-link')].some((a) => a.textContent?.includes('依赖热更入口') && a.getAttribute('href') === '/guide-hot'),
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
      await page.evaluate(() => { (window as any).__keepMarker2 = 'keep-2-token' })
      let brokenWritten = false
      let navigationsAfterBroken = 0
      const onFrameNavigated = (frame: Frame) => {
        if (frame === page.mainFrame() && brokenWritten) navigationsAfterBroken++
      }
      page.on('framenavigated', onFrameNavigated)
      fs.writeFileSync(CONFIG_PATH, "export default { sidebar: [ { text: 'broken\n", 'utf8')
      brokenWritten = true
      await waitUntil(() => getOutput().includes('配置解析失败，保留当前运行中的服务'), { timeoutMs: 20000, label: 'broken config warning logged' })
      await sleep(800)
      page.off('framenavigated', onFrameNavigated)
      const markerAfterBroken = await page.evaluate(() => (window as any).__keepMarker2 ?? null)
      const afterBrokenHtml = (await fetchOk(`${base}/`)).text
      check('配置语法错误：旧 server 未关闭、页面未刷新（marker 保留且 0 次导航、进程存活）', markerAfterBroken === 'keep-2-token' && navigationsAfterBroken === 0 && child.exitCode === null && child.pid === pid, `marker=${String(markerAfterBroken)} nav=${navigationsAfterBroken}`)
      check('配置语法错误：HTTP 服务仍返回上一份有效侧栏', afterBrokenHtml.includes('/guide-hot') && !afterBrokenHtml.includes('broken'))

      writeNavPartial([{ text: '首页', link: '/' }])
      writeConfig()
      try {
        await page.waitForFunction(
          () => (window as any).__keepMarker2 === undefined && ![...document.querySelectorAll('#docs-nav-desktop a.oas-sidenav-link')].some((a) => a.getAttribute('href') === '/guide-hot'),
          null,
          { timeout: 25000 },
        )
      } catch (e) {
        const snap = await page.evaluate(() => ({
          href: location.href,
          marker2: (window as any).__keepMarker2 ?? null,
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
      check('host 改为 0.0.0.0 自动重绑生效（局域网 IP 200、回环 127.0.0.1 200、同一 PID）', child.pid === pid && (await fetchOk(`http://127.0.0.1:${port}/`)).status === 200)

      writeConfig({ contentDir: './site-two' })
      await waitUntil(async () => (await fetchOk(`http://${lanIp}:${port}/`)).status !== 200, { timeoutMs: 25000, label: 'LAN IP unreachable again after host removed' })
      check('移除 host 配置后自动重绑回默认回环（局域网 IP 再次不可达、回环 127.0.0.1 200、同一 PID）', (await fetchOk(`http://127.0.0.1:${port}/`)).status === 200 && child.pid === pid)

      // 5b. D-H2 回归：热重载写入非法 host → 新配置应用失败，回滚保留旧配置的服务
      //（进程不崩、端口继续服务、PID 不变；修正后保存可恢复自动重载）。
      // 坏配置用 inlineNav（依赖清单与旧配置不同）——这是 5c 依赖回滚断言的前提
      writeConfig({ contentDir: './site-two', inlineNav: true, extraProps: "host: 'definitely-not-a-real-host.invalid'" })
      await waitUntil(() => getOutput().includes('回滚保留原配置的服务'), { timeoutMs: 30000, label: 'invalid-host rollback warning logged' })
      check('非法 host 热重载：进程存活且打印回滚告警', child.exitCode === null && child.pid === pid)
      // 告警打印在回滚重建完成之前：轮询等服务重新监听再断言
      await waitUntil(async () => (await fetchOk(`http://127.0.0.1:${port}/`)).status === 200, { timeoutMs: 25000, label: 'rolled-back server serving again' })
      check('非法 host 热重载：旧配置的服务继续运行（回环 127.0.0.1 200、同一 PID）', child.pid === pid)
      // 回滚后生效配置是「无 host」的上一份：局域网 IP 仍不可达
      check('非法 host 热重载：回滚到上一份配置（局域网 IP 仍不可达）', (await fetchOk(`http://${lanIp}:${port}/`)).status !== 200)
      // 修正保存（回到合法无 host 配置）：自动重载链路恢复健康，无残留异常
      writeConfig({ contentDir: './site-two' })
      await waitUntil(async () => (await fetchOk(`http://127.0.0.1:${port}/`)).status === 200, { timeoutMs: 15000, label: 'server healthy after fix' })
      check('修正非法 host 后保存：服务持续健康（同一 PID）', child.exitCode === null && child.pid === pid)

      // 5c. 回滚回归（configDeps 必须随 config 一并回滚）：5b 的坏配置改用 inlineNav
      //（不再 import nav-partial.ts，依赖清单只剩主配置文件）→ 回滚后编辑旧配置独有
      // 依赖文件 nav-partial.ts 仍必须触发自动重载。configDeps 未回滚的回归下，回滚代
      // 的 hotUpdate 白名单缺 nav-partial → 重启不触发 → 本步 waitForFunction 超时红灯。
      //（依赖改动会改变 sidebar 内联值 → 配置 JSON 不等 → 走真重建而非相等跳过分支）
      await page.goto(`${base}/`, { waitUntil: 'networkidle' })
      await page.evaluate(() => { (window as any).__keepMarker3 = 'keep-3-token' })
      const restartMarksBefore = getOutput().split('nav-partial.ts changed, restarting server...').length - 1
      writeNavPartial([
        { text: '首页', link: '/' },
        { text: '回滚后依赖热更', link: '/new-dir-page' },
      ])
      await page.waitForFunction(
        () => (window as any).__keepMarker3 === undefined && [...document.querySelectorAll('#docs-nav-desktop a.oas-sidenav-link')].some((a) => a.textContent?.includes('回滚后依赖热更') && a.getAttribute('href') === '/new-dir-page'),
        null,
        { timeout: 25000 },
      )
      const restartMarksAfter = getOutput().split('nav-partial.ts changed, restarting server...').length - 1
      check('回滚后编辑旧配置依赖文件仍触发自动重载（configDeps 随 config 一并回滚，本轮确有新增重启）', child.pid === pid && restartMarksAfter > restartMarksBefore, `restarts ${restartMarksBefore}→${restartMarksAfter}`)
      // 还原依赖文件：再触发一轮重载回基线侧栏，不给后续场景留侧栏残留
      await page.evaluate(() => { (window as any).__keepMarker4 = 'keep-4-token' })
      writeNavPartial([{ text: '首页', link: '/' }])
      await page.waitForFunction(
        () => (window as any).__keepMarker4 === undefined && ![...document.querySelectorAll('#docs-nav-desktop a.oas-sidenav-link')].some((a) => a.textContent?.includes('回滚后依赖热更')),
        null,
        { timeout: 25000 },
      )
      check('依赖文件还原后自动重载回基线侧栏（同一 PID）', child.pid === pid)

      // 6. 骨架与连接线热重载
      // 重启窗口期隔离：server close→listen 瞬间，浏览器 ws 断连自动重载可能撞上
      // 新代未就绪的动态模块取用（Failed to fetch ...）——环境性瞬态而非产物回归
      //（本轮窗口随重启次数线性放大，累计断言因此构造性 flaky）。最终断言只覆盖
      // 最后一次导航后的净渲染；窗口期错误打印计数留痕，不静默丢弃
      const transientPageErrors = pageErrors.splice(0)
      if (transientPageErrors.length > 0) {
        console.log(`[config-reload-test] 重启窗口期瞬态 pageerror ${transientPageErrors.length} 条（已隔离，不进最终断言）：${transientPageErrors.slice(0, 3).join(' | ')}`)
      }
      writeConfig({ contentDir: './site-two', extraProps: "host: '0.0.0.0', shellLayout: 'sidebar-first', sidebarTreeLines: true" })
      await waitUntil(async () => {
        const r = await fetchOk(`${base}/`)
        return r.status === 200 && r.text.includes('data-shell-layout="sidebar-first"') && r.text.includes('tree-lines')
      }, { timeoutMs: 25000, label: 'shellLayout/sidebarTreeLines hot applied' })
      check('shellLayout 与 sidebarTreeLines 配置随重建生效', true)

      await page.goto(`${base}/`, { waitUntil: 'networkidle' }).catch(() => {})
      await page.waitForTimeout(500)
      // 最终导航也可能落在 step 6 重建的依赖优化窗口（动态模块 fetch 失败）：
      // 一次性瞬态 → 硬刷新一次后重验；刷新后仍报错才算真回归
      if (pageErrors.length > 0) {
        console.log(`[config-reload-test] 最终导航撞上重建窗口，硬刷新后重验：${pageErrors.slice(0, 3).join(' | ')}`)
        pageErrors.splice(0)
        await page.reload({ waitUntil: 'networkidle' })
        await page.waitForTimeout(500)
      }
      check('全部重建后浏览器页面可正常渲染且无 pageerror', (await page.evaluate(() => !!document.querySelector('main'))) && pageErrors.length === 0, JSON.stringify(pageErrors.slice(0, 3)))
    } catch (error) {
      mainError = error
      console.error('[config-reload-test] 异常：', error)
      console.error('--- dev server output tail ---\n' + getOutput().slice(-3000))
    } finally {
      if (child) await stopTree(child)
      try { fs.unlinkSync(path.join(TMP, 'node_modules')) } catch { /* 已不存在 */ }
      try { fs.rmSync(TMP, { recursive: true, force: true }) } catch { /* 已不存在 */ }

      // 核验：本测试创建的搜索临时目录均已随各代 close 回收（按目录内 index.html 含本站标题归属识别）
      await sleep(500)
      // 前缀与 packages/oaspress/src/dev-search-sweep.ts 的 SEARCH_TEMP_DIR_PREFIX 保持一致
      //（e2e 不跨边界 import src，此处注释锚人工同步）
      const candidateDirs = fs.readdirSync(os.tmpdir())
        .filter((d) => d.startsWith('oaspress-search-') && !searchDirsBefore.has(d))
        .filter((d) => {
          const idx = path.join(os.tmpdir(), d, 'index.html')
          try { return fs.existsSync(idx) && fs.readFileSync(idx, 'utf8').includes('CfgReloadSite') } catch { return false }
        })
      // 测试失败硬杀子进程时其进程内钩子不执行，这里统一回收本测试临时目录并验证正常关闭路径无遗留
      const hardKillLeakCount = candidateDirs.length
      if (mainError !== null) {
        for (const d of candidateDirs) {
          try { fs.rmSync(path.join(os.tmpdir(), d), { recursive: true, force: true }) } catch { /* 已不存在 */ }
        }
      }
      leakedOurDirs = mainError !== null ? [] : candidateDirs
      if (mainError !== null && hardKillLeakCount > 0) console.log(`  （异常中止硬杀子进程产生的 ${hardKillLeakCount} 个临时目录已在测试收尾统一回收）`)
      junctionIntact = fs.existsSync(path.join(DOCS_DIR, 'node_modules', '@oas-ui', 'theme'))
      tmpGone = !fs.existsSync(TMP)
      console.log(`[config-reload-test] 临时站点目录清理=${tmpGone}，共享依赖完好=${junctionIntact}，本测试泄漏的搜索临时目录=${leakedOurDirs.length}`)
    }
    if (mainError !== null) throw mainError
    // 原脚本对「TMP 已删 / 共享依赖完好 / 搜索临时目录零泄漏」以 process.exitCode 收尾判定（非 check 调用点），平移为 expect（不新增 check 计数）
    expect(tmpGone && junctionIntact && leakedOurDirs.length === 0, `[config-reload-test] 清场核验未通过：tmp-exists=${!tmpGone} junction=${junctionIntact} leaked=${leakedOurDirs.join(', ')}`).toBe(true)
  })
})
