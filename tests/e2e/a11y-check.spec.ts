import { spawn, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, test } from '@playwright/test'
import { AxeBuilder } from '@axe-core/playwright'
import { AXE_TAGS } from './helpers'

/**
 * axe 无障碍门禁（Playwright chromium + @axe-core/playwright），自 tests/a11y-check.test.mjs
 * 原样包成标准 runner spec（自起 preview + 自起 chromium 的流程不变，本 spec 不使用
 * page fixture——多 context / 多视口 / colorScheme 由套件自管）：
 *
 * 流程：
 *  1. node:net 找一个空闲端口；spawn 本仓 CLI 的 preview 服务器
 *     （`node packages/oaspress/dist/cli.js preview --port <port>`，cwd = docs/，
 *     runner webServer 已先行产出 docs/dist）。
 *  2. 轮询 HTTP 就绪后用 chromium 扫描页面：
 *     - 桌面 1280×720：每页 light / dark 各一遍（dark = 根元素加 `dark` 类，
 *       与站点主题约定一致），另测 /guide/plugin-author 上搜索弹层打开态；
 *     - 移动端 390×844：MOBILE_PAGES（首页、中文指南页、插件编写指南页及阿语页）light / dark 各一遍，附带横向
 *       溢出门禁（全页 scrollWidth 不得超视口），并扫描移动抽屉打开态（面板 +
 *       遮罩）与关闭验证；
 *     - 主题 auto 态：独立 context（colorScheme=dark、无 localStorage）验证
 *       THEME_BOOT 首帧自动深色后再扫描。
 *  3. 输出每页 violation 数量与详情（id / impact / description / targets），
 *     按 impact 汇总；有 violation 或溢出 / auto 态门禁失败 → 用例失败。
 *
 * 纪律：
 *  - finally 只 kill 本 spec 自己 spawn 的 child（绝不按端口杀进程，不碰他人端口；
 *    Windows 走进程树终止兜底，其余平台信号终止）；
 *  - 规则忽略必须逐条显式写进 IGNORED_RULES 并注明原因（尽量保持为空），
 *    未在清单里的 violation 一律计失败，不静默放过。
 *
 * 规则集：wcag2a / wcag2aa / wcag21a / wcag21aa / wcag22aa。
 */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const DOCS_DIR = path.join(ROOT, 'docs')
const CLI_PATH = path.join(ROOT, 'packages', 'oaspress', 'dist', 'cli.js')
const DIST_DIR = path.join(DOCS_DIR, 'dist')
/** 可选临时配置文件（环境变量）：扫描另一套配置构建（如切换控件外观组合）；空 = 默认配置。 */
const TEST_CONFIG = process.env.OASPRESS_TEST_CONFIG ?? ''

/**
 * 显式忽略清单：key = 规则 id，value = 原因说明（谁产生、为何站点侧无法修复）。
 * 保持为空是目标；任何新增都必须在这里写明理由并同步 README「无障碍门禁」。
 * 未在清单里的 violation 一律计失败，不静默放过。
 * 当前状态：空（0 忽略）——侧栏换用原生披露式导航树后，历史导航菜单组件
 * shadow 内 aria-label 与可见文本不一致触发的 label-content-name-mismatch
 * 误报已随组件移除而根除。
 */
const IGNORED_RULES = new Map<string, string>()

/** 扫描页面清单（preview 服务器相对路径）。404 用不存在的路由验证。 */
const SCAN_PAGES = [
  '/',
  '/guide/introduction',
  '/guide/getting-started',
  '/guide/configuration',
  '/guide/authoring',
  '/guide/diagrams-math',
  '/guide/theming',
  '/guide/deployment',
  '/guide/i18n',
  '/guide/search',
  '/guide/accessibility',
  '/guide/roadmap',
  '/guide/plugin-author',
  '/custom-page',
  '/en',
  '/en/guide/introduction',
  '/en/guide/getting-started',
  '/en/guide/configuration',
  '/en/guide/authoring',
  '/en/guide/diagrams-math',
  '/en/guide/theming',
  '/en/guide/deployment',
  '/en/guide/i18n',
  '/en/guide/search',
  '/en/guide/accessibility',
  '/en/guide/roadmap',
  '/en/guide/plugin-author',
  '/en/custom-page',
  '/ar',
  '/ar/guide/introduction',
  '/ar/guide/diagrams-math',
  '/ar/guide/theming',
  '/ar/guide/i18n',
  '/ar/guide/search',
  '/ar/guide/accessibility',
  '/ar/guide/roadmap',
  '/ar/guide/plugin-author',
  '/ar/custom-page',
  '/no-such-page',
]

/** 搜索弹层打开态扫描的宿主页面。 */
const SEARCH_HOST_PAGE = '/guide/plugin-author'

/** 导航分组下拉打开态扫描的宿主页面（顶栏含「示例」分组）。 */
const NAV_DROPDOWN_HOST_PAGE = '/'

/** 移动端（390×844）扫描页面：首页、全部中文指南模板、插件编写指南页与阿语对应页（light + dark + 横向溢出）。 */
const MOBILE_PAGES = [
  '/',
  '/guide/introduction',
  '/guide/getting-started',
  '/guide/configuration',
  '/guide/authoring',
  '/guide/diagrams-math',
  '/guide/theming',
  '/guide/deployment',
  '/guide/i18n',
  '/guide/search',
  '/guide/accessibility',
  '/guide/roadmap',
  '/guide/plugin-author',
  '/ar/guide/introduction',
  '/ar/guide/plugin-author',
]

/** 移动端视口（390×844，iPhone 12/13/14 尺寸）。 */
const MOBILE_VIEWPORT = { width: 390, height: 844 }

type ScanPage = import('@playwright/test').Page

/** 让页面"安静下来"：网络空闲 + 固定等待（自定义元素升级 / 主题应用）。 */
async function settlePage(page: ScanPage) {
  try {
    await page.waitForLoadState('networkidle', { timeout: 8000 })
  } catch {
    // 个别页面有长连接行为时降级为固定等待
  }
  await page.waitForTimeout(500)
}

/** 进入 dark 主题（与站点客户端 applyTheme 相同约定：根元素 dark 类）。 */
async function enterDarkMode(page: ScanPage) {
  await page.evaluate(() => document.documentElement.classList.add('dark'))
  await page.waitForTimeout(400)
}

/** 打开搜索弹层并等待其就绪（搜索宿主组件拿到 open 属性）。 */
async function openSearchOverlay(page: ScanPage) {
  await page.click('#docs-search-trigger')
  await page.waitForFunction(
    () => document.getElementById('docs-search-command')?.hasAttribute('open') === true,
    { timeout: 5000 },
  )
  await page.waitForTimeout(500)
}

/**
 * 打开顶栏导航分组下拉（桌面端）：点击下拉触发器，等待宿主拿到
 * open 属性且面板（portal 宿主 shadow 内菜单）完成渲染。
 */
async function openNavDropdown(page: ScanPage) {
  await page.click('.docs-nav-dropdown button.docs-nav-trigger')
  await page.waitForFunction(
    () => document.querySelector('.docs-nav-dropdown')?.hasAttribute('open') === true,
    { timeout: 5000 },
  )
  await page.waitForTimeout(500)
}

/**
 * 关闭导航分组下拉：按 Esc（组件共享 Esc 层负责关闭并把焦点还给触发器），
 * 供后续扫描复用同一页面。
 */
async function closeNavDropdown(page: ScanPage) {
  await page.keyboard.press('Escape')
  await page.waitForFunction(
    () => document.querySelector('.docs-nav-dropdown')?.hasAttribute('open') === false,
    { timeout: 5000 },
  )
  await page.waitForTimeout(300)
}

/**
 * 打开顶栏切换控件图标外观（langSwitch / themeSwitch = 'icon'）的下拉菜单：
 * 点击原生图标触发按钮，等宿主拿到 open 属性且 portal 面板渲染完成。
 */
async function openIconDropdown(page: ScanPage, dropdownSelector: string, triggerSelector: string) {
  await page.click(triggerSelector)
  await page.waitForFunction(
    (selector) => document.querySelector(selector)?.hasAttribute('open') === true,
    dropdownSelector,
    { timeout: 5000 },
  )
  await page.waitForTimeout(500)
}

/** 关闭图标外观下拉（Esc；组件共享 Esc 层负责关闭并把焦点还给触发器）。 */
async function closeIconDropdown(page: ScanPage, dropdownSelector: string) {
  await page.keyboard.press('Escape')
  await page.waitForFunction(
    (selector) => document.querySelector(selector)?.hasAttribute('open') === false,
    dropdownSelector,
    { timeout: 5000 },
  )
  await page.waitForTimeout(300)
}

/**
 * 横向溢出门禁：全页 documentElement 不得横向溢出（顶栏内容把页面撑宽
 * 即为溢出）。返回溢出像素数（0 = 通过）。
 */
async function measureHorizontalOverflow(page: ScanPage) {
  return page.evaluate(() => {
    const doc = document.documentElement
    return Math.max(0, doc.scrollWidth - doc.clientWidth)
  })
}

/**
 * 打开移动抽屉（≤768px）：点击顶栏汉堡钮（shadow 内 part=menu-button，
 * Playwright CSS 引擎可穿透 open shadow DOM），等待抽屉拿到 visible。
 */
async function openMobileDrawer(page: ScanPage) {
  await page.click('.docs-topbar [part="menu-button"]')
  await page.waitForFunction(
    () => document.getElementById('docs-nav-drawer')?.hasAttribute('visible') === true,
    { timeout: 5000 },
  )
  await page.waitForTimeout(400)
}

/**
 * 关闭移动抽屉：按 Esc（抽屉组件自行移除 visible；抽屉打开时遮罩盖住
 * 顶栏汉堡钮，再点按钮不可行，Esc 也是键盘用户的标准关闭通道）。
 */
async function closeMobileDrawer(page: ScanPage) {
  await page.keyboard.press('Escape')
  await page.waitForFunction(
    () => document.getElementById('docs-nav-drawer')?.hasAttribute('visible') === false,
    { timeout: 5000 },
  )
  await page.waitForTimeout(300)
}

/** node:net 找空闲端口（listen 0 → 系统分配，拿到即关，随后交给 preview）。 */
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

/** spawn preview 服务器（只 kill 自己启动的这个 child）。 */
function startPreviewServer(port: number) {
  const args = [CLI_PATH, 'preview', '--port', String(port)]
  if (TEST_CONFIG !== '') args.push('--config', TEST_CONFIG)
  const child = spawn(process.execPath, args, { cwd: DOCS_DIR, stdio: ['ignore', 'pipe', 'pipe'] })
  let output = ''
  child.stdout.on('data', (chunk) => { output += chunk })
  child.stderr.on('data', (chunk) => { output += chunk })
  return { child, getOutput: () => output }
}

/** 轮询 preview 就绪（首页 200）；超时抛错。 */
async function waitForServerReady(port: number, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs
  const url = `http://127.0.0.1:${port}/`
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(2000) })
      if (response.ok) return
    } catch {
      // 尚未就绪，继续轮询
    }
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  throw new Error(`preview 服务器 ${timeoutMs}ms 内未就绪：${url}`)
}

/**
 * 停掉自己启动的 child（先温和终止并等 3s；仍未退出时按平台兜底——
 * Windows 对进程树强制终止（子进程可能持有端口句柄），其余平台信号终止；
 * 只对 child 句柄操作，绝不按端口杀）。
 */
async function stopPreviewServer(child: import('node:child_process').ChildProcess) {
  if (child.exitCode !== null || child.killed) return
  child.kill()
  const exited = new Promise((resolve) => child.once('exit', resolve))
  const timer = new Promise((resolve) => setTimeout(resolve, 3000))
  await Promise.race([exited, timer])
  if (child.exitCode === null) {
    if (process.platform === 'win32') {
      try {
        spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
      } catch {
        try { child.kill('SIGKILL') } catch { /* 进程已退出 */ }
      }
    } else {
      try { child.kill('SIGKILL') } catch { /* 进程已退出 */ }
    }
  }
  await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 1000))])
}

/** 单次扫描：返回过滤显式忽略后的 violations。 */
async function scanPage(page: ScanPage) {
  const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze()
  const ignored = results.violations.filter((violation) => IGNORED_RULES.has(violation.id))
  const remaining = results.violations.filter((violation) => !IGNORED_RULES.has(violation.id))
  return { remaining, ignored }
}

/** 打印单条 violation 详情（含关键节点的检查数据，便于定位颜色 / 原因）。 */
function printViolation(violation: Awaited<ReturnType<AxeBuilder['analyze']>>['violations'][number]) {
  const targets = new Set<string>()
  for (const node of violation.nodes ?? []) {
    for (const target of node.target ?? []) targets.add(target)
  }
  console.log(`    [${violation.id}] impact=${violation.impact ?? 'n/a'} nodes=${(violation.nodes ?? []).length}`)
  console.log(`      ${violation.description ?? violation.help ?? ''}`)
  console.log(`      targets: ${[...targets].slice(0, 8).join(' | ') || '(none)'}`)
  // color-contrast 类违规附首节点与最差节点的实测值（fg / bg / 实测比 / 要求比）
  if (violation.id === 'color-contrast') {
    const details = (violation.nodes ?? [])
      .map((node) => {
        const found = (node.any ?? []).find((c) => Array.isArray(c.data?.fgColor))
        return found?.data ?? null
      })
      .filter(Boolean) as Array<Record<string, unknown>>
    details.sort((a, b) => (Number(a.contrastRatio ?? 0)) - (Number(b.contrastRatio ?? 0)))
    for (const d of details.slice(0, 3)) {
      console.log(
        `      worst: fg=${d.fgColor} bg=${d.bgColor} ratio=${Number(d.contrastRatio ?? 0).toFixed(2)} (need ${Number(d.expectedContrastRatio ?? 0).toFixed(2)}, ${d.fontSize ?? '?'}px/${d.fontWeight ?? '?'})`,
      )
    }
    if (details.length > 3) console.log(`      …共 ${details.length} 个节点`)
  }
}

test.use({ viewport: { width: 1280, height: 720 } })

test.describe('axe 无障碍门禁', () => {
  /**
   * 多页多态扫描全量跑一遍（本套件不含 check 断言调用点——原脚本即门禁汇总型：
   * violation / 溢出 / auto 态任一失败即用例失败，与原退出码语义一致）。
   */
  test('全站扫描：桌面 light/dark + 弹层打开态 + 移动端 + auto 主题', async () => {
    test.setTimeout(900_000)
    if (!existsSync(CLI_PATH)) throw new Error(`[a11y] 找不到 CLI：${CLI_PATH}（先 pnpm --filter oaspress build）`)
    if (!existsSync(DIST_DIR)) throw new Error(`[a11y] 找不到构建产物：${DIST_DIR}（先 pnpm --filter oaspress-example build）`)

    const port = await findFreePort()
    const { child, getOutput } = startPreviewServer(port)
    let browser: import('@playwright/test').Browser | null = null
    /** { "页面 · 主题": violations[] }，另加 ignored 记录。 */
    const report: Array<{ label: string, remaining: Array<Parameters<typeof printViolation>[0]>, ignored: Array<Parameters<typeof printViolation>[0]> }> = []
    const overflowFailures: string[] = []
    let totalRemaining = 0
    let totalIgnored = 0
    let gateMessage: string | null = null

    try {
      await waitForServerReady(port)
      const base = `http://127.0.0.1:${port}`
      browser = await chromium.launch()
      const context = await browser.newContext({ viewport: { width: 1280, height: 720 } })
      const page = await context.newPage()

      /** 单次扫描（可带前置操作与溢出门禁）。 */
      const scanOnce = async (route: string, themeLabel: string, extra?: (p: ScanPage) => Promise<void>, hostPage: ScanPage = page) => {
        await hostPage.goto(`${base}${route}`, { waitUntil: 'load', timeout: 20_000 })
        await settlePage(hostPage)
        if (extra) await extra(hostPage)
        const label = `${route} · ${themeLabel}`
        const overflow = await measureHorizontalOverflow(hostPage)
        if (overflow > 0) overflowFailures.push(`${label} → 横向溢出 ${overflow}px`)
        const { remaining, ignored } = await scanPage(hostPage)
        totalRemaining += remaining.length
        totalIgnored += ignored.length
        report.push({ label, remaining, ignored })
        console.log(
          `  ${label} → violations: ${remaining.length}` +
            `${overflow > 0 ? `（横向溢出 ${overflow}px）` : ''}` +
            `${ignored.length > 0 ? `（ignored: ${ignored.length}）` : ''}`,
        )
      }

      console.log(`[a11y] preview: http://127.0.0.1:${port}（规则集：${AXE_TAGS.join(', ')}）`)
      // 桌面（1280×720）：全页 × light / dark + 搜索弹层打开态
      for (const route of SCAN_PAGES) {
        await scanOnce(route, 'light')
        await scanOnce(route, 'dark', enterDarkMode)
      }
      // 搜索弹层打开态（light + dark）
      await scanOnce(SEARCH_HOST_PAGE, 'light+search-open', openSearchOverlay)
      await scanOnce(SEARCH_HOST_PAGE, 'dark+search-open', async (p) => {
        await enterDarkMode(p)
        await openSearchOverlay(p)
      })

      // 桌面端导航分组下拉打开态（light + dark）：axe 扫描展开后的菜单面板
      try {
        await scanOnce(NAV_DROPDOWN_HOST_PAGE, 'light+nav-dropdown-open', openNavDropdown)
        await closeNavDropdown(page)
        await scanOnce(NAV_DROPDOWN_HOST_PAGE, 'dark+nav-dropdown-open', async (p) => {
          await enterDarkMode(p)
          await openNavDropdown(p)
        })
        await closeNavDropdown(page)
      } catch (error) {
        overflowFailures.push(
          `导航下拉打开/关闭失败：${error instanceof Error ? error.message.split('\n').slice(0, 2).join(' | ') : String(error)}`,
        )
      }

      // 顶栏切换控件图标外观（langSwitch / themeSwitch = 'icon'）菜单打开态（light + dark）：
      // 按当前构建配置的 body[data-*-switch] 分支探测，dropdown 外观时跳过；
      // 覆盖菜单打开后背景 inert / focus 与选中勾选态的无障碍扫描
      try {
        await page.goto(`${base}${NAV_DROPDOWN_HOST_PAGE}`, { waitUntil: 'load', timeout: 20_000 })
        await settlePage(page)
        const appearance = await page.evaluate(() => ({
          lang: document.body.dataset.langSwitch ?? 'dropdown',
          theme: document.body.dataset.themeSwitch ?? 'dropdown',
        }))
        if (appearance.theme === 'icon') {
          for (const theme of ['light', 'dark']) {
            await scanOnce(NAV_DROPDOWN_HOST_PAGE, `${theme}+theme-icon-menu-open`, async (p) => {
              if (theme === 'dark') await enterDarkMode(p)
              await openIconDropdown(p, '.docs-theme-icon-dropdown', '.docs-theme-icon-trigger')
            })
            await closeIconDropdown(page, '.docs-theme-icon-dropdown')
          }
        }
        if (appearance.lang === 'icon') {
          for (const theme of ['light', 'dark']) {
            await scanOnce(NAV_DROPDOWN_HOST_PAGE, `${theme}+lang-icon-menu-open`, async (p) => {
              if (theme === 'dark') await enterDarkMode(p)
              await openIconDropdown(p, '.docs-lang-icon-dropdown', '.docs-lang-icon-trigger')
            })
            await closeIconDropdown(page, '.docs-lang-icon-dropdown')
          }
        }
      } catch (error) {
        overflowFailures.push(
          `图标外观菜单打开/关闭失败：${error instanceof Error ? error.message.split('\n').slice(0, 2).join(' | ') : String(error)}`,
        )
      }

      // 移动端（390×844）：MOBILE_PAGES 各页 × light / dark，附带横向溢出门禁
      const mobileContext = await browser.newContext({ viewport: MOBILE_VIEWPORT })
      const mobilePage = await mobileContext.newPage()
      for (const route of MOBILE_PAGES) {
        await scanOnce(route, 'mobile-light', undefined, mobilePage)
        await scanOnce(route, 'mobile-dark', enterDarkMode, mobilePage)
      }

      // 移动抽屉打开态（面板 + 遮罩，light）+ 关闭验证；入口异常记录失败并继续
      //（保证后续明细段执行，不因单点交互异常吞掉全部扫描结果）
      try {
        const route = SEARCH_HOST_PAGE
        await mobilePage.goto(`${base}${route}`, { waitUntil: 'load', timeout: 20_000 })
        await settlePage(mobilePage)
        await openMobileDrawer(mobilePage)
        const overflow = await measureHorizontalOverflow(mobilePage)
        if (overflow > 0) overflowFailures.push(`移动抽屉打开 → 横向溢出 ${overflow}px`)
        const label = `${route} · mobile-drawer-open`
        const { remaining, ignored } = await scanPage(mobilePage)
        totalRemaining += remaining.length
        totalIgnored += ignored.length
        report.push({ label, remaining, ignored })
        console.log(`  ${label} → violations: ${remaining.length}（横向溢出 ${overflow}px）`)
        await closeMobileDrawer(mobilePage)
      } catch (error) {
        overflowFailures.push(
          `移动抽屉打开/关闭失败：${error instanceof Error ? error.message.split('\n').slice(0, 2).join(' | ') : String(error)}`,
        )
      }
      await mobileContext.close()

      // 主题 auto 态（跟随系统）：新 context 不注入 localStorage、系统偏好深色，
      // 验证 THEME_BOOT 首帧自动深色后再扫描
      {
        const autoContext = await browser.newContext({
          viewport: { width: 1280, height: 720 },
          colorScheme: 'dark',
        })
        const autoPage = await autoContext.newPage()
        await autoPage.goto(`${base}${SEARCH_HOST_PAGE}`, { waitUntil: 'load', timeout: 20_000 })
        await settlePage(autoPage)
        const autoDark = await autoPage.evaluate(() =>
          document.documentElement.classList.contains('dark'),
        )
        if (!autoDark) {
          overflowFailures.push('auto 态（系统深色）首帧未应用 dark 类（THEME_BOOT 失效）')
          console.log('  主题 auto 态 → 首帧未自动进入深色（THEME_BOOT 失效）')
        }
        const label = `${SEARCH_HOST_PAGE} · auto-system-dark`
        const { remaining, ignored } = await scanPage(autoPage)
        totalRemaining += remaining.length
        totalIgnored += ignored.length
        report.push({ label, remaining, ignored })
        console.log(
          `  ${label} → violations: ${remaining.length}${autoDark ? '' : '（首帧未自动深色！）'}`,
        )
        await autoContext.close()
      }

      console.log('\n[a11y] 违规明细（未被显式忽略的全部列出）')
      for (const entry of report) {
        if (entry.remaining.length === 0 && entry.ignored.length === 0) continue
        console.log(`  ${entry.label}`)
        for (const violation of entry.remaining) printViolation(violation)
        for (const violation of entry.ignored) {
          console.log(`    [ignored:${violation.id}] ${IGNORED_RULES.get(violation.id) ?? ''}`)
        }
      }

      // 按 impact 汇总
      const byImpact = new Map<string, number>()
      for (const entry of report) {
        for (const violation of entry.remaining) {
          const key = violation.impact ?? 'unknown'
          byImpact.set(key, (byImpact.get(key) ?? 0) + violation.nodes.length)
        }
      }
      console.log('\n[a11y] 汇总（按 impact，计数为受影响节点数）')
      if (byImpact.size === 0) console.log('  0 — 全部通过')
      for (const [impact, count] of byImpact) console.log(`  ${impact}: ${count}`)
      console.log(`  ignored（显式忽略规则种数）: ${IGNORED_RULES.size}`)

      const hasOverflowFailure = overflowFailures.length > 0
      if (hasOverflowFailure) {
        console.error('\n[a11y] 横向溢出 / auto 态门禁失败：')
        for (const item of overflowFailures) console.error(`  - ${item}`)
      }
      if (totalRemaining > 0) {
        console.error(`\n[a11y] 未通过：${totalRemaining} 条 violation（明细见上）`)
        gateMessage = `[a11y] 未通过：${totalRemaining} 条 violation（明细见上）`
      } else if (hasOverflowFailure) {
        console.error('\n[a11y] 未通过：violation 为 0，但溢出 / auto 态门禁失败（见上）')
        gateMessage = '[a11y] 未通过：violation 为 0，但溢出 / auto 态门禁失败（见上）'
      } else {
        console.log(`\n[a11y] 通过：全部页面 0 violation${totalIgnored > 0 ? `（另显式忽略 ${totalIgnored} 条，清单见 IGNORED_RULES）` : ''}`)
      }
    } catch (error) {
      console.error(`[a11y] 执行失败：${error instanceof Error ? error.stack : String(error)}`)
      const output = getOutput()
      if (output.trim()) console.error(`[a11y] preview 输出：\n${output}`)
      throw error instanceof Error ? error : new Error(String(error))
    } finally {
      if (browser) await browser.close().catch(() => {})
      await stopPreviewServer(child)
    }

    // 门禁裁决（放在 finally 之后：清理必达，且不吞原始异常）
    if (gateMessage !== null) throw new Error(gateMessage)
  })
})
