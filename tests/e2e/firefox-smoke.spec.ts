import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { firefox, test } from '@playwright/test'
import { check } from './helpers'

/**
 * Firefox 跨浏览器冒烟测试（抽样层），自 tests/firefox-smoke.test.mjs 原样包成
 * 标准 runner spec：
 *
 * 自起 preview 服务器（随机空闲端口，只杀自己 spawn 的进程），用 @playwright/test 的
 * firefox 引擎对 docs/dist 构建产物跑跨引擎稳定的行为断言（选择器与交互步骤
 * 复用既有已验证写法，去掉 Chromium 专属像素 / 几何断言）：
 *  1. 首页 200、标题非空、<oas-sidenav> 完成原位接管增强（is-enhanced + 链接渲染）；
 *  2. 真实鼠标点击侧栏内链 → SPA 换页（pathname 变化、页面级 marker 保留证明非
 *     整页刷新、正文 H1 更新）；浏览器后退（goBack）回到原路由且内容还原；
 *  3. 富内容页 /guide/authoring：oas-alert 升级且可见、代码组 oas-tabs 真点击
 *     第 2 个标签后激活面板切换（面板 2 可见、面板 1 隐藏）；
 *  4. 搜索弹层：打开 → 输入站内关键词 → 结果列表非空且含 <mark> 高亮 → Esc 关闭；
 *  5. 主题 icon 菜单：点「深色」→ <html> 有 dark 类；点回「浅色」恢复；
 *  6. 移动端 390×844：汉堡钮打开抽屉（visible + 抽屉内 sidenav 已增强）→ Esc 关闭；
 *  7. 暗色正文页 + 亮色页各截图 1 张（tests/tmp-preview-shots/firefox-smoke/，
 *     可用 FIREFOX_TEST_SHOTS_DIR 覆盖）；
 *  8. 全程 pageerror 0、console error 0、console warning 0（无任何前缀放行；
 *     若出现浏览器内部噪声，必须先定位并精确按前缀过滤且注明原因，不许全忽略）。
 *
 * Firefox 启动方式与原脚本一致：`firefox.launch()`（@playwright/test 导出的
 * firefox 引擎，本机须已 playwright install firefox）。check 断言从 ./helpers
 * 导入（调用点与原脚本逐字一致）；Playwright 语义下任一 check 失败即中止用例。
 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const DOCS_DIR = path.join(ROOT, 'docs')
const CLI_PATH = path.join(ROOT, 'packages', 'oaspress', 'dist', 'cli.js')
const DIST_DIR = path.join(DOCS_DIR, 'dist')
/** 截图留档目录（tests/tmp-preview-shots/firefox-smoke/；可用环境变量覆盖，供人工目验）。 */
const SHOTS_DIR = process.env.FIREFOX_TEST_SHOTS_DIR || path.join(ROOT, 'tests', 'tmp-preview-shots', 'firefox-smoke')

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

function findFreePort() {
  return new Promise<number>((resolve, reject) => {
    const server = net.createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as net.AddressInfo
      server.close(() => resolve(port))
    })
  })
}

function startPreview(port: number) {
  const child = spawn(process.execPath, [CLI_PATH, 'preview', '--port', String(port), '--host', '127.0.0.1'], {
    cwd: DOCS_DIR,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let output = ''
  child.stdout.on('data', (chunk) => { output += chunk })
  child.stderr.on('data', (chunk) => { output += chunk })
  return { child, getOutput: () => output }
}

async function waitForServerReady(port: number, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs
  const url = `http://127.0.0.1:${port}/`
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(2000), cache: 'no-store' })
      if (response.ok) return response
    } catch { /* 尚未就绪 */ }
    await sleep(250)
  }
  return null
}

/**
 * 停掉自己 spawn 的 preview 并确认退出：温和终止 → 3s 未退按平台兜底强制终止
 * （Windows 走进程树终止，防子进程持有端口句柄；绝不按端口杀）。
 */
async function stopPreview(child: import('node:child_process').ChildProcess) {
  if (child.exitCode !== null || child.killed) return
  const exited = new Promise((resolve) => child.once('exit', resolve))
  child.kill()
  const graceful = await Promise.race([exited.then(() => true), sleep(3000).then(() => false)])
  if (!graceful) {
    if (process.platform === 'win32') {
      try {
        spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
      } catch {
        try { child.kill('SIGKILL') } catch { /* 尽力终止 */ }
      }
    } else {
      try { child.kill('SIGKILL') } catch { /* 尽力终止 */ }
    }
    await Promise.race([exited, sleep(2000)])
  }
}

/** 收集 pageerror 与 console error / warning（统一带页面标记入桶）。 */
function collectConsole(page: import('@playwright/test').Page, bucket: string[], label: string) {
  page.on('pageerror', (error) => bucket.push(`${label} pageerror: ${error.message}`))
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') {
      bucket.push(`${label} console.${message.type()}: ${message.text()}`)
    }
  })
}

test.use({ viewport: { width: 1280, height: 900 } })

test.describe('Firefox 跨引擎冒烟', () => {
  test('桌面 SPA / 富内容 / 搜索 / 主题 + 移动抽屉（firefox.launch）', async () => {
    test.setTimeout(900_000)
    if (!existsSync(CLI_PATH)) throw new Error(`找不到 CLI：${CLI_PATH}（先 pnpm --filter oaspress build）`)
    if (!existsSync(DIST_DIR)) throw new Error(`找不到构建产物：${DIST_DIR}（先 pnpm build）`)

    /** 等在途 ViewTransition 完全结束（动画排空）再继续。 */
    async function drainViewTransition(page: import('@playwright/test').Page) {
      await page.waitForFunction(() => document.getAnimations().length === 0, null, { timeout: 3000 }).catch(() => {})
      await page.waitForTimeout(350)
    }

    const port = await findFreePort()
    const { child, getOutput } = startPreview(port)
    let browser: import('@playwright/test').Browser | null = null
    const consoleIssues: string[] = []
    try {
      const ready = await waitForServerReady(port)
      check('preview 服务器就绪（/ 200）', ready !== null, getOutput().slice(-300))
      if (ready === null) throw new Error('preview 未就绪')
      const base = `http://127.0.0.1:${port}`
      const homeStatus = await fetch(`${base}/`, { cache: 'no-store' })
      check('HTTP 首页 200 且 HTML 非空', homeStatus.status === 200 && (await homeStatus.text()).length > 1000, String(homeStatus.status))

      browser = await firefox.launch()
      mkdirSync(SHOTS_DIR, { recursive: true })

      /* ── 桌面：首页壳层 + SPA + 富内容页 + 搜索 + 主题 ── */
      const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
      const page = await context.newPage()
      collectConsole(page, consoleIssues, 'desktop')

      await page.goto(`${base}/`, { waitUntil: 'load', timeout: 20_000 })
      await page.waitForTimeout(900)
      check('首页标题非空', (await page.title()).trim() !== '', await page.title())
      const homeFacade = await page.evaluate(() => ({
        title: document.title,
        layout: document.body.getAttribute('data-layout'),
        sidebar: document.body.getAttribute('data-sidebar'),
        toc: document.body.getAttribute('data-toc'),
        footer: document.body.getAttribute('data-footer'),
        h1Count: document.querySelectorAll('main h1').length,
        h1Text: document.querySelector('main h1')?.textContent ?? '',
        sidebarColDisplay: (() => {
          const col = document.querySelector('.docs-sidebar-col')
          return col === null ? '' : getComputedStyle(col).display
        })(),
      }))
      check(
        '门面首页：title=OASPress、data-layout=home + sidebar/toc/footer off、唯一 H1 门面大标题、侧栏列隐藏',
        homeFacade.title === 'OASPress' && homeFacade.layout === 'home' && homeFacade.sidebar === 'off' &&
          homeFacade.toc === 'off' && homeFacade.footer === 'off' && homeFacade.h1Count === 1 &&
          homeFacade.h1Text.includes('文档站框架') && homeFacade.sidebarColDisplay === 'none',
        JSON.stringify(homeFacade),
      )

      // 侧栏交互移到带侧栏的文档页（门面首页侧栏隐藏）：<oas-sidenav> 完成原位接管增强
      await page.goto(`${base}/guide/introduction`, { waitUntil: 'load', timeout: 20_000 })
      await page.waitForTimeout(900)
      const sidenav = await page.evaluate(() => {
        const nav = document.getElementById('docs-nav-desktop')
        return {
          registered: customElements.get('oas-sidenav') !== null,
          enhanced: nav?.classList.contains('is-enhanced') ?? false,
          links: nav?.querySelectorAll('a.oas-sidenav-link').length ?? 0,
        }
      })
      check('<oas-sidenav> 完成原位接管增强（组件已注册 + is-enhanced + 链接已渲染）',
        sidenav.registered && sidenav.enhanced && sidenav.links > 0, JSON.stringify(sidenav))

      // 真实鼠标点击侧栏内链 → SPA 换页（marker 保留证明非整页刷新，正文 H1 更新）
      await page.evaluate(() => { (window as unknown as Record<string, string>).__ffMark = 'kept' })
      await page.click('#docs-nav-desktop a.oas-sidenav-link[href="/guide/authoring"]')
      await page.waitForFunction(() => location.pathname === '/guide/authoring', null, { timeout: 15_000 })
      await page.waitForFunction(() => document.querySelector('main h1')?.textContent?.trim() === '页面编写', null, { timeout: 10_000 })
      const spaState = await page.evaluate(() => ({
        path: location.pathname,
        markerKept: (window as unknown as Record<string, string>).__ffMark === 'kept',
        h1: document.querySelector('main h1')?.textContent?.trim() ?? '',
      }))
      check('真实点击侧栏内链 SPA 换页（pathname 变化 + marker 保留 + H1 更新为「页面编写」）',
        spaState.path === '/guide/authoring' && spaState.markerKept && spaState.h1 === '页面编写', JSON.stringify(spaState))

      // 浏览器后退 → 回原路由且内容还原（popstate 走 SPA 重载）
      await page.goBack()
      await page.waitForFunction(() => location.pathname === '/guide/introduction' && document.querySelector('main h1')?.textContent?.trim() === '介绍', null, { timeout: 15_000 })
      const backState = await page.evaluate(() => ({
        path: location.pathname,
        h1: document.querySelector('main h1')?.textContent?.trim() ?? '',
        markerKept: (window as unknown as Record<string, string>).__ffMark === 'kept',
      }))
      check('浏览器后退回原路由（/guide/introduction 且 H1 还原为「介绍」）', backState.path === '/guide/introduction' && backState.h1 === '介绍', JSON.stringify(backState))

      // 等在途 ViewTransition 完全结束再整页跳转（对齐真实用户「看完一拍过渡再离开」
      // 的节奏）：过渡进行中发生整页导航会拆除文档，Firefox 会以 InvalidStateError
      // 在 console 记一条引擎内部跳过日志（"Skipped ViewTransition due to document
      // being hidden"）。该日志由引擎发出，页面 JS 无法拦截（产品已 catch
      // ready/finished 拒绝；实测 pagehide 主动 skipTransition 亦无法抑制）。
      // 这里只调步骤节奏，不削弱任何断言；console 门禁保持 0 噪声。
      await drainViewTransition(page)

      // 富内容页：oas-alert 升级可见 + 代码组切换
      await page.goto(`${base}/guide/authoring`, { waitUntil: 'load', timeout: 20_000 })
      await page.waitForFunction(() => {
        const alert = document.querySelector('main.docs-content oas-alert')
        const tabs = document.querySelector('oas-tabs.docs-code-group')
        return alert !== null && alert.shadowRoot !== null && tabs !== null && tabs.shadowRoot !== null
      }, null, { timeout: 15_000 })
      const richState = await page.evaluate(() => {
        const alerts = [...document.querySelectorAll('main.docs-content oas-alert')]
        const firstAlert = alerts[0]
        const rect = firstAlert?.getBoundingClientRect()
        return {
          alertCount: alerts.length,
          alertUpgraded: alerts.length > 0 && alerts.every((a) => a.shadowRoot !== null),
          alertVisible: rect !== undefined && rect.height > 0,
          panelHidden: [...document.querySelectorAll('oas-tabs.docs-code-group oas-tab-panel')].map((p) => p.hidden),
        }
      })
      check('富内容页 oas-alert 升级且可见（shadow 就绪 + 高度 > 0）',
        richState.alertCount > 0 && richState.alertUpgraded && richState.alertVisible, JSON.stringify(richState))
      // 标签按钮在 oas-tabs shadow 内：原生 querySelector 不穿 shadow，用 Playwright
      // locator（可穿透 open shadow）计数与点击
      const tabCount = await page.locator('oas-tabs.docs-code-group .tab').count()
      check('代码组初始态：2 个标签、面板 1 可见、面板 2 隐藏',
        tabCount === 2 && richState.panelHidden[0] === false && richState.panelHidden[1] === true, JSON.stringify({ tabCount, panelHidden: richState.panelHidden }))
      await page.locator('oas-tabs.docs-code-group .tab').nth(1).click()
      await page.waitForFunction(() => {
        const panels = [...document.querySelectorAll('oas-tabs.docs-code-group oas-tab-panel')]
        return panels[1]?.hidden === false && panels[0]?.hidden === true
      }, null, { timeout: 8000 })
      const tabPanelsAfter = await page.evaluate(() => [...document.querySelectorAll('oas-tabs.docs-code-group oas-tab-panel')].map((el) => el.hidden))
      check('真点击第 2 个代码组标签 → 激活面板切换（面板 2 可见、面板 1 隐藏）', tabPanelsAfter.length >= 2 && tabPanelsAfter[0] === true && tabPanelsAfter[1] === false, JSON.stringify(tabPanelsAfter))

      // 主题 icon 菜单：深色 → html.dark；浅色 → 恢复
      await page.click('.docs-theme-icon-trigger')
      await page.waitForFunction(() => document.querySelector('.docs-theme-icon-dropdown')?.hasAttribute('open') === true, null, { timeout: 5000 })
      await page.waitForTimeout(350)
      await page.getByText('深色', { exact: true }).last().click()
      await page.waitForFunction(() => document.documentElement.classList.contains('dark'), null, { timeout: 5000 })
      const darkApplied = await page.evaluate(() => ({
        dark: document.documentElement.classList.contains('dark'),
        stored: localStorage.getItem('oaspress:theme') ?? '',
      }))
      check('主题菜单点「深色」→ <html> 有 dark 类且 localStorage 持久化', darkApplied.dark && darkApplied.stored === 'dark', JSON.stringify(darkApplied))
      await page.waitForTimeout(400)
      await page.screenshot({ path: path.join(SHOTS_DIR, 'authoring-dark.png'), fullPage: false })

      await page.click('.docs-theme-icon-trigger')
      await page.waitForFunction(() => document.querySelector('.docs-theme-icon-dropdown')?.hasAttribute('open') === true, null, { timeout: 5000 })
      await page.waitForTimeout(350)
      await page.getByText('浅色', { exact: true }).last().click()
      await page.waitForFunction(() => !document.documentElement.classList.contains('dark'), null, { timeout: 5000 })
      const lightRestored = await page.evaluate(() => ({
        dark: document.documentElement.classList.contains('dark'),
        stored: localStorage.getItem('oaspress:theme') ?? '',
      }))
      check('主题菜单点「浅色」→ dark 类移除且 localStorage 同步', !lightRestored.dark && lightRestored.stored === 'light', JSON.stringify(lightRestored))

      // 搜索弹层：打开 → 输入 → 结果非空含 <mark> → Esc 关闭
      await page.goto(`${base}/`, { waitUntil: 'load', timeout: 20_000 })
      await page.waitForTimeout(800)
      await page.screenshot({ path: path.join(SHOTS_DIR, 'home-light.png'), fullPage: false })
      await page.click('#docs-search-trigger')
      await page.waitForFunction(() => document.getElementById('docs-search-command')?.hasAttribute('open') === true, null, { timeout: 5000 })
      const searchOpened = await page.evaluate(() => document.getElementById('docs-search-command')?.hasAttribute('open') === true)
      check('搜索弹层打开（oas-command 拿到 open）', searchOpened, String(searchOpened))
      const portalInput = page.locator('[data-oas-command-portal] input')
      const fallbackInput = page.locator('#docs-search-command input')
      const searchInput = (await portalInput.count()) > 0 ? portalInput : fallbackInput
      await searchInput.first().fill('容器')
      await page.waitForFunction(() => {
        const items = JSON.parse(document.getElementById('docs-search-command')?.getAttribute('items') ?? '[]')
        return Array.isArray(items) && items.length > 0
      }, null, { timeout: 15_000 })
      const markHit = await page.evaluate(() => {
        const command = document.getElementById('docs-search-command')
        const roots = [command?.shadowRoot]
        for (const host of document.querySelectorAll('[data-oas-command-portal]')) roots.push(host.shadowRoot)
        for (const root of roots) {
          if (!root) continue
          const marks = root.querySelectorAll('[part="option-desc"] mark')
          if (marks.length > 0) return { count: marks.length, text: marks[0].textContent }
        }
        return null
      })
      check('搜索结果非空且含 <mark> 关键词高亮', markHit !== null && markHit.count > 0, JSON.stringify(markHit))
      await page.keyboard.press('Escape')
      await page.waitForFunction(() => document.getElementById('docs-search-command')?.hasAttribute('open') === false, null, { timeout: 5000 })
      const searchClosed = await page.evaluate(() => document.getElementById('docs-search-command')?.hasAttribute('open') === false)
      check('Esc 关闭搜索弹层', searchClosed, String(searchClosed))
      await context.close()

      /* ── 移动端 390×844：汉堡钮开抽屉 → Esc 关 ── */
      const mobileContext = await browser.newContext({ viewport: { width: 390, height: 844 } })
      const mobilePage = await mobileContext.newPage()
      collectConsole(mobilePage, consoleIssues, 'mobile')
      await mobilePage.goto(`${base}/`, { waitUntil: 'load', timeout: 20_000 })
      await mobilePage.waitForTimeout(800)
      const menuVisible = await mobilePage.locator('.docs-topbar [part="menu-button"]').isVisible()
      check('移动端汉堡钮可见（Playwright 穿透 open shadow）', menuVisible)
      await mobilePage.click('.docs-topbar [part="menu-button"]')
      await mobilePage.waitForFunction(() => document.getElementById('docs-nav-drawer')?.hasAttribute('visible') === true, null, { timeout: 5000 })
      const drawerOpen = await mobilePage.evaluate(() => {
        const drawerNav = document.querySelector('oas-sidenav[data-docs-nav="drawer"]')
        return {
          visible: document.getElementById('docs-nav-drawer')?.hasAttribute('visible') === true,
          menuOpen: document.querySelector('.docs-topbar')?.hasAttribute('menu-open') === true,
          drawerNavEnhanced: drawerNav?.classList.contains('is-enhanced') ?? false,
          drawerNavLinks: drawerNav?.querySelectorAll('a.oas-sidenav-link').length ?? 0,
        }
      })
      check('点汉堡钮打开抽屉（visible + menu-open + 抽屉内 sidenav 已增强且含链接）',
        drawerOpen.visible && drawerOpen.menuOpen && drawerOpen.drawerNavEnhanced && drawerOpen.drawerNavLinks > 0, JSON.stringify(drawerOpen))
      await mobilePage.keyboard.press('Escape')
      await mobilePage.waitForFunction(() => document.getElementById('docs-nav-drawer')?.hasAttribute('visible') === false, null, { timeout: 5000 })
      const drawerClosed = await mobilePage.evaluate(() => document.querySelector('.docs-topbar')?.hasAttribute('menu-open') === false)
      check('Esc 关闭抽屉且 menu-open 复位', drawerClosed)
      await mobileContext.close()

      check('全程 pageerror 0、console error/warning 0（Firefox）', consoleIssues.length === 0,
        consoleIssues.slice(0, 5).join(' | '))
    } catch (error) {
      console.error('[firefox-smoke] 异常：', error instanceof Error ? error.stack ?? error.message : error)
      const output = getOutput()
      if (output.trim()) console.error('[firefox-smoke] preview 输出：\n' + output.slice(-800))
      throw error instanceof Error ? error : new Error(String(error))
    } finally {
      if (browser) await browser.close().catch(() => {})
      await stopPreview(child)
    }

    console.log(`\n[firefox-smoke] 全部断言通过（Playwright 语义：任一 check 失败即中止）`)
    console.log(`[firefox-smoke] 截图目录：${SHOTS_DIR}`)
  })
})
