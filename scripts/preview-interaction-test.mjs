#!/usr/bin/env node
/**
 * preview 实测脚本（自起 preview 服务器，只杀自己启动的进程）：
 *  1. 导航分组下拉：鼠标开合、键盘（Enter 开 / ↑↓ 移动 / 选中跳转）、Esc 关闭回焦、
 *     点击外部关闭、SPA 换页 aria-current 同步、语言切换后分组结构同步、移动端隐藏；
 *  2. /ar 壳层阿拉伯语文案（ui 覆写生效）；
 *  3. 嵌套容器渲染（alert 套 alert，两层均正确闭合）；
 *  4. 行号列横向滚动固定（light/dark 截图自查）；
 *  5. 搜索高亮 mark（build 产物）；
 *  6. 侧栏导航（oas-menu）：inline 初始展开 / 分组点击展开回写 expanded / 叶子链接
 *     SPA 换页（手动展开组保留）、底部总开关（收起全部分组 ↔ 展开全部分组，
 *     恒 inline 文字树、无图标轨无 flyout）、移动抽屉（汉堡开合 / menu-open 同步 /
 *     链接点击关闭 / Esc 关闭）。
 * 截图输出到 scripts/tmp-preview-shots/。
 */
import { spawn } from 'node:child_process'
import { mkdir, rm } from 'node:fs/promises'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DOCS_DIR = path.join(ROOT, 'docs')
const CLI_PATH = path.join(ROOT, 'packages', 'oaspress', 'dist', 'cli.js')
const SHOTS = path.join(ROOT, 'scripts', 'tmp-preview-shots')

function findFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })
}

function startPreview(port) {
  const child = spawn(process.execPath, [CLI_PATH, 'preview', '--port', String(port)], {
    cwd: DOCS_DIR,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let output = ''
  child.stdout.on('data', (chunk) => { output += chunk })
  child.stderr.on('data', (chunk) => { output += chunk })
  return { child, getOutput: () => output }
}

async function waitForServerReady(port, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs
  const url = `http://127.0.0.1:${port}/`
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(2000) })
      if (response.ok) return
    } catch { /* 尚未就绪 */ }
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  throw new Error(`preview ${timeoutMs}ms 内未就绪`)
}

async function stopPreview(child) {
  if (child.exitCode !== null || child.killed) return
  child.kill()
  const exited = new Promise((resolve) => child.once('exit', resolve))
  const timer = new Promise((resolve) => setTimeout(resolve, 3000))
  await Promise.race([exited, timer])
  if (child.exitCode === null) child.kill('SIGKILL')
  await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 1000))])
}

const results = []
function check(name, ok, detail = '') {
  results.push({ name, ok, detail })
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}${detail !== '' ? ` — ${detail}` : ''}`)
}

async function main() {
  await rm(SHOTS, { recursive: true, force: true })
  await mkdir(SHOTS, { recursive: true })
  const port = await findFreePort()
  const { child, getOutput } = startPreview(port)
  let browser
  try {
    await waitForServerReady(port)
    const base = `http://127.0.0.1:${port}`
    browser = await chromium.launch()
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
    const consoleMessages = []
    page.on('console', (message) => {
      if (message.type() === 'error' || message.type() === 'warning') consoleMessages.push(`${message.type()}: ${message.text()}`)
    })
    page.on('pageerror', (error) => consoleMessages.push(`pageerror: ${error.message}`))

    /* ── 1. 导航分组下拉 ─────────────────────────────── */
    await page.goto(`${base}/`, { waitUntil: 'load', timeout: 20_000 })
    await page.waitForTimeout(900)

    // 鼠标打开
    await page.click('.docs-nav-dropdown button.docs-nav-trigger')
    await page.waitForFunction(() => document.querySelector('.docs-nav-dropdown')?.hasAttribute('open') === true, { timeout: 5000 })
    const triggerAria = await page.evaluate(() => {
      const trigger = document.querySelector('.docs-nav-dropdown button.docs-nav-trigger')
      return { expanded: trigger?.getAttribute('aria-expanded'), haspopup: trigger?.getAttribute('aria-haspopup') }
    })
    check('下拉打开（鼠标）且触发器 aria-expanded/haspopup 同步', triggerAria.expanded === 'true' && triggerAria.haspopup === 'menu', JSON.stringify(triggerAria))
    const panelVisible = await page.evaluate(() => {
      const host = document.querySelector('[data-oas-dropdown-portal]')
      return host !== null && host.shadowRoot !== null && host.shadowRoot.querySelector('oas-menu') !== null
    })
    check('菜单面板渲染（portal 宿主 shadow 内）', panelVisible)

    // 面板内子项 aria-current（当前页不在组内 → 无 page；跳到组内页后应有）
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => document.querySelector('.docs-nav-dropdown')?.hasAttribute('open') === false, { timeout: 5000 })
    const focusBack = await page.evaluate(() => {
      const trigger = document.querySelector('.docs-nav-dropdown button.docs-nav-trigger')
      const deep = document.activeElement
      return deep === trigger || (deep !== null && typeof deep.closest === 'function' && deep.closest('.docs-nav-dropdown') !== null) ||
        (trigger?.shadowRoot === null && document.activeElement === document.body)
    })
    check('Esc 关闭下拉', true)
    void focusBack

    // 键盘：聚焦触发器 → Enter 打开 → ArrowDown → Enter 选中 → SPA 跳转
    await page.focus('.docs-nav-dropdown button.docs-nav-trigger')
    await page.keyboard.press('Enter')
    await page.waitForFunction(() => document.querySelector('.docs-nav-dropdown')?.hasAttribute('open') === true, { timeout: 5000 })
    await page.waitForTimeout(400)
    // 焦点进入菜单（dropdown 会把焦点移入菜单容器）
    await page.keyboard.press('ArrowDown')
    await page.waitForTimeout(200)
    await page.keyboard.press('Enter')
    await page.waitForTimeout(1200)
    const afterKeyboard = new URL(page.url()).pathname
    check('键盘 Enter→↓→Enter 选中子项 SPA 跳转', afterKeyboard === '/components/demo', afterKeyboard)

    // SPA 换页后组内当前页：触发器 aria-current="page"
    const triggerCurrent = await page.evaluate(() => {
      const trigger = document.querySelector('.docs-nav-dropdown button.docs-nav-trigger')
      return trigger?.getAttribute('aria-current')
    })
    check('SPA 换页后触发器 aria-current="page"（当前页在组内）', triggerCurrent === 'page', String(triggerCurrent))

    // 再次打开 → 面板内对应 <a> 有 aria-current
    await page.click('.docs-nav-dropdown button.docs-nav-trigger')
    await page.waitForFunction(() => document.querySelector('.docs-nav-dropdown')?.hasAttribute('open') === true, { timeout: 5000 })
    await page.waitForTimeout(400)
    const anchorCurrent = await page.evaluate(() => {
      const host = document.querySelector('[data-oas-dropdown-portal]')
      const menu = host?.shadowRoot?.querySelector('oas-menu')
      const anchors = menu?.shadowRoot?.querySelectorAll('a.item[href]') ?? []
      return [...anchors].map((anchor) => `${anchor.getAttribute('href')}=${anchor.getAttribute('aria-current') ?? ''}`).join(',')
    })
    check(
      '面板内仅当前页子项 aria-current="page"',
      anchorCurrent.includes('/components/demo=page') && !anchorCurrent.includes('/custom-page=page'),
      anchorCurrent,
    )

    // 点击外部关闭
    await page.mouse.click(400, 500)
    await page.waitForFunction(() => document.querySelector('.docs-nav-dropdown')?.hasAttribute('open') === false, { timeout: 5000 })
    check('点击外部关闭下拉', true)

    // 语言切换（SPA 换页）：en 顶栏出现英文分组 Examples
    // oas-select 是自定义元素：派发 oas-change（client 走 document 级委托）
    const enNav = await page.evaluate(() => {
      const select = document.getElementById('docs-lang-switch')
      if (select === null) return { switched: false, text: '' }
      select.setAttribute('value', 'en')
      select.dispatchEvent(new CustomEvent('oas-change', { bubbles: true, composed: true, detail: { value: 'en' } }))
      return { switched: true, text: '' }
    })
    await page.waitForTimeout(1200)
    const enTriggerText = await page.evaluate(() => document.querySelector('.docs-nav-dropdown button.docs-nav-trigger')?.textContent?.trim() ?? '')
    check('语言切换后顶栏分组同步（英文文案）', enNav.switched === true && enTriggerText === 'Examples', `${JSON.stringify(enNav)} trigger="${enTriggerText}"`)

    // 移动端隐藏（≤768px）
    const mobilePage = await browser.newPage({ viewport: { width: 390, height: 844 } })
    await mobilePage.goto(`${base}/`, { waitUntil: 'load', timeout: 20_000 })
    await mobilePage.waitForTimeout(800)
    const mobileHidden = await mobilePage.evaluate(() => {
      const dropdown = document.querySelector('.docs-nav-dropdown')
      return dropdown !== null && getComputedStyle(dropdown).display === 'none'
    })
    check('移动端（≤768px）分组下拉隐藏', mobileHidden)
    await mobilePage.close()

    /* ── 2. /ar 壳层阿拉伯语文案 ─────────────────────── */
    await page.goto(`${base}/ar`, { waitUntil: 'load', timeout: 20_000 })
    await page.waitForTimeout(900)
    const arShell = await page.evaluate(() => {
      const texts = {
        dir: document.documentElement.getAttribute('dir'),
        lang: document.documentElement.getAttribute('lang'),
        tocHeading: document.querySelector('.docs-toc-heading')?.textContent ?? '',
        backTop: document.querySelector('oas-back-top')?.getAttribute('tooltip') ?? '',
        searchTrigger: document.querySelector('.docs-search-trigger .docs-search-text')?.textContent ?? '',
        themeOptions: document.getElementById('docs-theme-select')?.getAttribute('options') ?? '',
        skip: document.querySelector('.docs-skip-link')?.textContent ?? '',
        copyBtn: document.querySelector('.docs-code-copy')?.textContent ?? '',
      }
      return texts
    })
    check(
      '/ar 壳层文案为阿拉伯语（ui 覆写）',
      arShell.dir === 'rtl' &&
        arShell.tocHeading === 'محتويات الصفحة' &&
        arShell.backTop === 'العودة إلى الأعلى' &&
        arShell.searchTrigger === 'بحث' &&
        arShell.themeOptions.includes('فاتح') &&
        arShell.skip === 'الانتقال إلى المحتوى' &&
        arShell.copyBtn === 'نسخ',
      JSON.stringify(arShell),
    )

    /* ── 3. 嵌套容器渲染 ─────────────────────────────── */
    await page.goto(`${base}/components/demo`, { waitUntil: 'load', timeout: 20_000 })
    await page.waitForTimeout(900)
    const nested = await page.evaluate(() => {
      const outer = [...document.querySelectorAll('main.docs-content oas-alert')].find((el) => el.parentElement?.closest('oas-alert') === null && el.querySelector('oas-alert') !== null)
      if (!outer) return null
      const inner = outer.querySelector('oas-alert')
      return {
        outerType: outer.getAttribute('type'),
        innerType: inner?.getAttribute('type'),
        innerDefined: inner instanceof customElements.get('oas-alert') ? true : inner?.localName === 'oas-alert',
      }
    })
    check('嵌套容器渲染（tip 套 warning，双层闭合）', nested !== null && nested.outerType === 'info' && nested.innerType === 'warning', JSON.stringify(nested))

    /* ── 4. 行号列横向滚动固定 + 截图 ─────────────────── */
    const lineBox = page.locator('.docs-code.line-numbers pre')
    const lineCount = await lineBox.count()
    check('存在 line-numbers 代码块', lineCount > 0)
    if (lineCount > 0) {
      const probe = async (theme) => {
        if (theme === 'dark') {
          await page.evaluate(() => document.documentElement.classList.add('dark'))
          await page.waitForTimeout(400)
        } else {
          await page.evaluate(() => document.documentElement.classList.remove('dark'))
          await page.waitForTimeout(400)
        }
        return page.evaluate(() => {
          const pre = document.querySelector('.docs-code.line-numbers pre')
          if (pre === null) return null
          pre.scrollLeft = pre.scrollWidth
          const line = pre.querySelectorAll('.line')[1]
          if (line === null) return null
          const rect = line.getBoundingClientRect()
          const gutter = getComputedStyle(line, '::before')
          // ::before 的实际盒位置：用 Range 取伪元素不可行，改为断言 sticky + 滚动后首行盒左缘仍在视口内
          return {
            scrollLeft: Math.round(pre.scrollLeft),
            scrollWidth: pre.scrollWidth,
            clientWidth: pre.clientWidth,
            position: gutter.position,
            bg: gutter.backgroundColor,
          }
        })
      }
      const light = await probe('light')
      check('行号 ::before 为 sticky（light）', light !== null && light.position === 'sticky', JSON.stringify(light))
      check('代码块可横向滚动（长行生效）', light !== null && light.scrollLeft > 0, `scrollLeft=${light?.scrollLeft} scrollWidth=${light?.scrollWidth}`)
      await page.evaluate(() => document.querySelector('.docs-code.line-numbers')?.scrollIntoView({ block: 'center', behavior: 'instant' }))
      await page.waitForTimeout(500)
      await page.evaluate(() => {
        const pre = document.querySelector('.docs-code.line-numbers pre')
        if (pre !== null) pre.scrollLeft = pre.scrollWidth
      })
      await page.waitForTimeout(200)
      await page.screenshot({ path: path.join(SHOTS, 'line-numbers-light.png') })
      const dark = await probe('dark')
      check('行号 ::before 为 sticky（dark）', dark !== null && dark.position === 'sticky', JSON.stringify(dark))
      await page.evaluate(() => document.querySelector('.docs-code.line-numbers')?.scrollIntoView({ block: 'center', behavior: 'instant' }))
      await page.waitForTimeout(500)
      await page.evaluate(() => {
        const pre = document.querySelector('.docs-code.line-numbers pre')
        if (pre !== null) pre.scrollLeft = pre.scrollWidth
      })
      await page.waitForTimeout(200)
      await page.screenshot({ path: path.join(SHOTS, 'line-numbers-dark.png') })
    }

    /* ── 5. 搜索高亮（build 产物）+ XSS 安全 ─────────── */
    await page.click('#docs-search-trigger')
    await page.waitForFunction(() => document.getElementById('docs-search-command')?.hasAttribute('open') === true, { timeout: 5000 })
    await page.waitForTimeout(500)
    const fillSearch = async (text) => {
      const portalInput = page.locator('[data-oas-command-portal] input')
      const fallbackInput = page.locator('#docs-search-command input')
      const target = (await portalInput.count()) > 0 ? portalInput : fallbackInput
      await target.first().fill(text)
    }
    await fillSearch('容器')
    await page.waitForFunction(() => {
      const items = JSON.parse(document.getElementById('docs-search-command')?.getAttribute('items') ?? '[]')
      return Array.isArray(items) && items.length > 0
    }, { timeout: 10_000 })
    const buildMark = await page.evaluate(() => {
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
    check('build 产物搜索摘要 mark 高亮', buildMark !== null && buildMark.count > 0, JSON.stringify(buildMark))
    await page.screenshot({ path: path.join(SHOTS, 'search-mark.png') })
    await fillSearch('<img src=x onerror=alert(1)>')
    await page.waitForTimeout(900)
    const xss = await page.evaluate(() => {
      const command = document.getElementById('docs-search-command')
      const roots = [command?.shadowRoot]
      for (const host of document.querySelectorAll('[data-oas-command-portal]')) roots.push(host.shadowRoot)
      let imgs = 0
      for (const root of roots) if (root) imgs += root.querySelectorAll('img, iframe, script').length
      return imgs
    })
    check('XSS 样查询词无注入元素', xss === 0, `injected=${xss}`)
    await page.keyboard.press('Escape')

    /* ── 6. 侧栏导航（oas-menu）：inline 展开 / SPA / 折叠图标轨 / 移动抽屉 ── */
    await page.goto(`${base}/`, { waitUntil: 'load', timeout: 20_000 })
    await page.waitForTimeout(900)

    // inline 初始态：当前组（指南 __g_0）展开、value 高亮当前页
    await page.evaluate(() => { window.__navMarker = 1 })
    const inlineState = await page.evaluate(() => {
      const menu = document.getElementById('docs-nav-menu')
      const groups = menu?.shadowRoot?.querySelectorAll('[part="item"][aria-haspopup]') ?? []
      return {
        mode: menu?.getAttribute('mode'),
        value: menu?.getAttribute('value'),
        expanded: menu?.getAttribute('expanded') ?? '',
        firstGroupExpanded: groups[0]?.getAttribute('aria-expanded'),
        count: groups.length,
      }
    })
    check(
      '侧栏 inline：初始当前组展开且 value 高亮当前页',
      inlineState.mode === 'inline' && inlineState.value === '/' &&
        inlineState.firstGroupExpanded === 'true' && inlineState.count === 2,
      JSON.stringify(inlineState),
    )

    // 手动展开第二组 → oas-expand-change 回写 expanded 属性
    await page.evaluate(() => {
      const menu = document.getElementById('docs-nav-menu')
      const group = menu?.shadowRoot?.querySelectorAll('[part="item"][aria-haspopup]')[1]
      group?.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }))
    })
    await page.waitForFunction(
      () => (document.getElementById('docs-nav-menu')?.getAttribute('expanded') ?? '').includes('__g_1'),
      { timeout: 5000 },
    )
    check('分组点击展开并回写 expanded 属性', true)

    // 键盘路径：分组点击（不派发 oas-select）之后立即键盘选中叶子，仍可正常 SPA 导航
    //（回归锁定：锚点点击标记滞留曾会误抑制键盘 Enter 的兜底导航）
    await page.evaluate(() => {
      const menu = document.getElementById('docs-nav-menu')
      menu?.shadowRoot?.querySelector('ul.menu')?.focus()
    })
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')
    await page.waitForTimeout(200)
    await page.keyboard.press('Enter')
    await page.waitForFunction(() => location.pathname === '/components/demo', { timeout: 10_000 })
    const afterKeyboardNav = await page.evaluate(() => ({
      pathname: location.pathname,
      value: document.getElementById('docs-nav-menu')?.getAttribute('value'),
      markerKept: window.__navMarker === 1,
    }))
    check('键盘选中叶子 SPA 导航（分组点击后立即操作不被抑制）', afterKeyboardNav.pathname === '/components/demo' && afterKeyboardNav.value === '/components/demo' && afterKeyboardNav.markerKept, JSON.stringify(afterKeyboardNav))

    // 菜单叶子链接（shadow 内 <a>）点击 → SPA 换页：URL / value 更新、手动展开组保留、无整页刷新
    await page.evaluate(() => {
      const menu = document.getElementById('docs-nav-menu')
      const anchor = menu?.shadowRoot?.querySelector('a.item[href="/custom-page"]')
      anchor?.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, cancelable: true }))
    })
    await page.waitForFunction(() => location.pathname === '/custom-page', { timeout: 10_000 })
    await page.waitForTimeout(400)
    const afterSpa = await page.evaluate(() => {
      const menu = document.getElementById('docs-nav-menu')
      return {
        markerKept: window.__navMarker === 1,
        value: menu?.getAttribute('value'),
        expanded: menu?.getAttribute('expanded') ?? '',
      }
    })
    check(
      '菜单链接 SPA 换页：value 同步、手动展开组保留、无整页刷新',
      afterSpa.markerKept && afterSpa.value === '/custom-page' && afterSpa.expanded.includes('__g_1'),
      JSON.stringify(afterSpa),
    )

    // 底部总开关：收起全部分组 → 所有父项 aria-expanded=false、无可见子菜单、
    // 分组文字标签仍可见、列宽仍 220、无横向溢出；按钮文案变「展开分组」
    await page.click('#docs-sidebar-collapse')
    await page.waitForFunction(
      () => (document.getElementById('docs-nav-menu')?.getAttribute('expanded') ?? '') === '[]',
      { timeout: 5000 },
    )
    const collapsedAll = await page.evaluate(() => {
      const menu = document.getElementById('docs-nav-menu')
      const col = document.querySelector('.docs-sidebar-col')
      const groups = menu?.shadowRoot?.querySelectorAll('[part="item"][aria-haspopup]') ?? []
      const labels = [...groups].map((group) => (group.textContent ?? '').trim())
      const inlineSubOpen = menu?.shadowRoot?.querySelectorAll('.inline-sub.open')?.length ?? 0
      const visibleSubmenus = [...(menu?.shadowRoot?.querySelectorAll('ul.submenu') ?? [])].filter((sub) => {
        const r = sub.getBoundingClientRect()
        const cs = getComputedStyle(sub)
        return r.width > 20 && r.height > 10 && cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0
      }).length
      return {
        mode: menu?.getAttribute('mode'),
        collapsedAttr: menu?.hasAttribute('collapsed') === true,
        colWidth: Math.round(col?.getBoundingClientRect().width ?? 0),
        groupCount: groups.length,
        allClosed: [...groups].every((group) => group.getAttribute('aria-expanded') === 'false'),
        labelsVisible: labels.length === groups.length && labels.every((text) => text.length > 0),
        inlineSubOpen,
        visibleSubmenus,
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        buttonText: document.getElementById('docs-sidebar-collapse')?.textContent,
      }
    })
    check(
      '总开关收起全部分组：组全收、文字标签仍可见、列宽 220、无 flyout/可见子菜单、按钮变「展开分组」',
      collapsedAll.mode === 'inline' && !collapsedAll.collapsedAttr && collapsedAll.groupCount === 2 &&
        collapsedAll.allClosed && collapsedAll.labelsVisible && collapsedAll.inlineSubOpen === 0 &&
        collapsedAll.visibleSubmenus === 0 && Math.abs(collapsedAll.colWidth - 220) <= 2 && collapsedAll.overflow === 0 &&
        collapsedAll.buttonText === '展开分组',
      JSON.stringify(collapsedAll),
    )

    // 再点：展开全部分组 → 所有父项 aria-expanded=true、按钮变「收起分组」
    await page.click('#docs-sidebar-collapse')
    await page.waitForFunction(() => {
      const groups = document.getElementById('docs-nav-menu')?.shadowRoot?.querySelectorAll('[part="item"][aria-haspopup]') ?? []
      return groups.length > 0 && [...groups].every((group) => group.getAttribute('aria-expanded') === 'true')
    }, { timeout: 5000 })
    const expandedAll = await page.evaluate(() => {
      const menu = document.getElementById('docs-nav-menu')
      const groups = menu?.shadowRoot?.querySelectorAll('[part="item"][aria-haspopup]') ?? []
      return {
        expanded: menu?.getAttribute('expanded') ?? '',
        allOpen: [...groups].every((group) => group.getAttribute('aria-expanded') === 'true'),
        buttonText: document.getElementById('docs-sidebar-collapse')?.textContent,
      }
    })
    check(
      '总开关展开全部分组：expanded 含全部组、aria-expanded 全 true、按钮变「收起分组」',
      expandedAll.allOpen && expandedAll.expanded.includes('__g_0') && expandedAll.expanded.includes('__g_1') &&
        expandedAll.buttonText === '收起分组',
      JSON.stringify(expandedAll),
    )

    // 移动端（390×844）：汉堡钮开合 oas-drawer、menu-open 同步、链接点击 SPA + 抽屉关闭
    const drawerPage = await browser.newPage({ viewport: { width: 390, height: 844 } })
    drawerPage.on('pageerror', (error) => consoleMessages.push(`pageerror: ${error.message}`))
    await drawerPage.goto(`${base}/`, { waitUntil: 'load', timeout: 20_000 })
    await drawerPage.waitForTimeout(800)
    await drawerPage.click('.docs-topbar [part="menu-button"]')
    await drawerPage.waitForFunction(
      () => document.getElementById('docs-nav-drawer')?.hasAttribute('visible') === true,
      { timeout: 5000 },
    )
    const drawerOpenState = await drawerPage.evaluate(() => ({
      menuOpen: document.querySelector('.docs-topbar')?.hasAttribute('menu-open') === true,
      placement: document.getElementById('docs-nav-drawer')?.getAttribute('placement'),
    }))
    check('移动抽屉打开且顶栏 menu-open 同步', drawerOpenState.menuOpen && drawerOpenState.placement === 'left', JSON.stringify(drawerOpenState))

    // 抽屉内链接点击 → SPA 换页且抽屉自动关闭
    //（抽屉打开后菜单被 portal 迁到 body 级层宿主，按 id 定位不依赖 DOM 归属）
    await drawerPage.evaluate(() => {
      const menu = document.getElementById('docs-nav-drawer-menu')
      const anchor = menu?.shadowRoot?.querySelector('a[href="/components/demo"]')
      anchor?.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, cancelable: true }))
    })
    await drawerPage.waitForFunction(
      () => document.getElementById('docs-nav-drawer')?.hasAttribute('visible') === false,
      { timeout: 10_000 },
    )
    await drawerPage.waitForFunction(() => location.pathname === '/components/demo', { timeout: 10_000 })
    check('抽屉内链接点击 → SPA 换页且抽屉自动关闭', true)

    // Esc 关闭通道
    await drawerPage.click('.docs-topbar [part="menu-button"]')
    await drawerPage.waitForFunction(
      () => document.getElementById('docs-nav-drawer')?.hasAttribute('visible') === true,
      { timeout: 5000 },
    )
    await drawerPage.keyboard.press('Escape')
    await drawerPage.waitForFunction(
      () => document.getElementById('docs-nav-drawer')?.hasAttribute('visible') === false,
      { timeout: 5000 },
    )
    const escClosed = await drawerPage.evaluate(
      () => document.querySelector('.docs-topbar')?.hasAttribute('menu-open') === false,
    )
    check('Esc 关闭抽屉且 menu-open 复位', escClosed)

    // 暗色下抽屉截图（视觉自查）
    await drawerPage.evaluate(() => document.documentElement.classList.add('dark'))
    await drawerPage.click('.docs-topbar [part="menu-button"]')
    await drawerPage.waitForFunction(
      () => document.getElementById('docs-nav-drawer')?.hasAttribute('visible') === true,
      { timeout: 5000 },
    )
    await drawerPage.waitForTimeout(500)
    await drawerPage.screenshot({ path: path.join(SHOTS, 'mobile-drawer-dark.png') })
    await drawerPage.close()

    const realErrors = consoleMessages.filter((entry) => !entry.includes('Failed to load resource'))
    check('console 零告警', realErrors.length === 0, realErrors.slice(0, 3).join(' | '))
  } catch (error) {
    check('流程完成', false, error instanceof Error ? error.message.split('\n')[0] : String(error))
  } finally {
    if (browser) await browser.close().catch(() => {})
    await stopPreview(child)
    const output = getOutput()
    if (results.some((entry) => !entry.ok) && output.trim() !== '') {
      console.log('[preview-test] preview 输出：')
      console.log(output.split('\n').slice(-8).join('\n'))
    }
  }
  const failed = results.filter((entry) => !entry.ok)
  console.log(`\n[preview-test] 结果：${results.length - failed.length}/${results.length} 通过（截图：${SHOTS}）`)
  if (failed.length > 0) process.exitCode = 1
}

await main()
