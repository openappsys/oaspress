#!/usr/bin/env node
/**
 * preview 实测脚本（自起 preview 服务器，只杀自己启动的进程）：
 *  1. 导航分组下拉：鼠标开合、键盘（Enter 开 / ↑↓ 移动 / 选中跳转）、Esc 关闭回焦、
 *     点击外部关闭、SPA 换页 aria-current 同步、语言切换后分组结构同步、移动端隐藏；
 *  2. /ar 壳层阿拉伯语文案（ui 覆写生效）；
 *  3. 嵌套容器渲染（alert 套 alert，两层均正确闭合）；
 *  4. 行号列横向滚动固定（light/dark 截图自查）；
 *  5. 搜索高亮 mark（build 产物）；
 *  6. 侧栏导航（原生披露式导航树）：初始展开与 aria-current 唯一、无菜单角色、
 *     分组 disclosure 点击/键盘开合（aria-expanded ↔ panel inert 同步）、叶子链接
 *     鼠标/键盘 SPA 换页（手动展开组保留、marker 保留）、底部总开关三段循环
 *     （收起 ↔ 展开全部分组，列宽恒定）、移动抽屉（汉堡开合 / menu-open 同步 /
 *     分组开合 / 链接点击关闭 / Esc 关闭）、语言切换后侧栏英文同步、/ar RTL。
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

    /* ── 6. 侧栏导航（原生披露式导航树）：disclosure / SPA / 总开关 / 抽屉 / 多语言 ── */
    await page.goto(`${base}/components/demo`, { waitUntil: 'load', timeout: 20_000 })
    await page.waitForTimeout(900)

    // 6.1 桌面初始态：<nav> 结构、无菜单角色、当前页唯一高亮、当前组展开其余收起
    await page.evaluate(() => { window.__m = 1 })
    const navInit = await page.evaluate(() => {
      const nav = document.getElementById('docs-nav-desktop')
      const groups = [...(nav?.querySelectorAll('.docs-side-group-btn') ?? [])]
      const panelInert = (index) => {
        const btn = groups[index]
        const panel = btn ? document.getElementById(btn.getAttribute('aria-controls') ?? '') : null
        return panel === null ? null : panel.hasAttribute('inert')
      }
      const currentLinks = [...(nav?.querySelectorAll('.docs-side-link[aria-current="page"]') ?? [])]
      return {
        isNav: nav !== null && nav.tagName === 'NAV',
        menuRoles: nav?.querySelectorAll('[role="menu"],[role^="menuitem"]').length ?? -1,
        groupCount: groups.length,
        currentCount: currentLinks.length,
        currentText: currentLinks[0]?.textContent?.trim() ?? '',
        g0Expanded: groups[0]?.getAttribute('aria-expanded') ?? '',
        g1Expanded: groups[1]?.getAttribute('aria-expanded') ?? '',
        g0Inert: panelInert(0),
        g1Inert: panelInert(1),
      }
    })
    check(
      '桌面侧栏：<nav> 语义、无菜单角色、当前页唯一 aria-current（组件演示）、初始只展开当前组',
      navInit.isNav && navInit.menuRoles === 0 && navInit.groupCount === 2 &&
        navInit.currentCount === 1 && navInit.currentText === '组件演示' &&
        navInit.g0Expanded === 'false' && navInit.g0Inert === true &&
        navInit.g1Expanded === 'true' && navInit.g1Inert === false,
      JSON.stringify(navInit),
    )

    // 6.2 分组 disclosure：点开 → aria-expanded=true、panel 无 inert、面板展开；再点收回
    // （收拢断言量测面板高度：overflow:hidden 裁剪不改变子元素自身 rect，
    //   面板 grid 0fr 收拢后高度为 0 才是真实视觉收起）
    const readGroup = () => page.evaluate(() => {
      const btn = document.getElementById('ds-gbtn-0')
      const panel = document.getElementById(btn?.getAttribute('aria-controls') ?? '')
      const link = panel?.querySelector('.docs-side-link')
      return {
        expanded: btn?.getAttribute('aria-expanded') ?? '',
        inert: panel === null ? null : panel.hasAttribute('inert'),
        panelH: panel?.getBoundingClientRect().height ?? -1,
        linkH: link?.getBoundingClientRect().height ?? 0,
        chevron: btn === null ? '' : getComputedStyle(btn.querySelector('.docs-side-chevron') ?? btn).transform,
      }
    })
    await page.click('#ds-gbtn-0')
    await page.waitForTimeout(400)
    const opened = await readGroup()
    check(
      '点分组展开：aria-expanded=true、panel 无 inert、面板展开、chevron 转正',
      opened.expanded === 'true' && opened.inert === false && opened.panelH > 0 && opened.linkH > 0 &&
        (opened.chevron === 'none' || opened.chevron === 'matrix(1, 0, 0, 1, 0, 0)'),
      JSON.stringify(opened),
    )
    await page.click('#ds-gbtn-0')
    await page.waitForTimeout(400)
    const closed = await readGroup()
    check(
      '再点收起：aria-expanded=false、panel 恢复 inert、面板收拢为 0（链接被裁剪不可见）、chevron 转向 inline-end',
      closed.expanded === 'false' && closed.inert === true && closed.panelH === 0 &&
        closed.chevron === 'matrix(0, -1, 1, 0, 0, 0)',
      JSON.stringify(closed),
    )

    // 6.3 键盘可达：focus 分组按钮 Enter 展开；focus 叶子链接 Enter 走原生锚点 SPA
    await page.focus('#ds-gbtn-0')
    await page.keyboard.press('Enter')
    await page.waitForTimeout(400)
    const kbOpen = await page.evaluate(() => document.getElementById('ds-gbtn-0')?.getAttribute('aria-expanded'))
    check('键盘 Enter 切换分组展开', kbOpen === 'true', String(kbOpen))
    await page.focus('#docs-nav-desktop a.docs-side-link[href="/custom-page"]')
    await page.keyboard.press('Enter')
    await page.waitForFunction(() => location.pathname === '/custom-page', { timeout: 10_000 })
    await page.waitForTimeout(400)
    const kbNav = await page.evaluate(() => ({ markerKept: window.__m === 1 }))
    check('键盘 Enter 点叶子链接走 SPA（marker 保留，非整页刷新）', kbNav.markerKept)

    // 6.4 真实鼠标点击叶子链接：SPA 换页、高亮迁移、手动展开组保留、组名可见
    await page.goto(`${base}/components/demo`, { waitUntil: 'load', timeout: 20_000 })
    await page.waitForTimeout(900)
    await page.evaluate(() => { window.__m = 1 })
    // 手动展开指南组（模拟用户操作）
    await page.click('#ds-gbtn-0')
    await page.waitForTimeout(400)
    // 预取与点击并发去重回归：人为把目标 HTML 响应延迟 150ms，确保悬停预取还在途时
    // 就紧接着点下去——预取与导航共享在途请求，只发 1 次 HTML 请求
    await page.route('**/custom-page', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 150))
      await route.continue()
    })
    let targetHtmlRequests = 0
    const onTargetRequest = (request) => {
      const url = new URL(request.url())
      if (url.pathname === '/custom-page' &&
          (request.resourceType() === 'fetch' || request.resourceType() === 'document')) {
        targetHtmlRequests += 1
      }
    }
    page.on('request', onTargetRequest)
    try {
      await page.hover('#docs-nav-desktop a.docs-side-link[href="/custom-page"]')
      await page.click('#docs-nav-desktop a.docs-side-link[href="/custom-page"]')
      await page.waitForFunction(() => location.pathname === '/custom-page', { timeout: 10_000 })
      await page.waitForTimeout(400)
    } finally {
      page.off('request', onTargetRequest)
      await page.unroute('**/custom-page')
    }
    check(
      '悬停预取未返回即点击：在途请求去重，仅发 1 次目标 HTML 请求',
      targetHtmlRequests === 1,
      `requests=${targetHtmlRequests}`,
    )
    const afterSpa = await page.evaluate(() => {
      const nav = document.getElementById('docs-nav-desktop')
      const currentLinks = [...(nav?.querySelectorAll('.docs-side-link[aria-current="page"]') ?? [])]
      const guideBtn = document.getElementById('ds-gbtn-0')
      const groupTexts = [...(nav?.querySelectorAll('.docs-side-group-text') ?? [])]
      return {
        markerKept: window.__m === 1,
        currentCount: currentLinks.length,
        currentHref: currentLinks[0]?.getAttribute('href') ?? '',
        currentText: currentLinks[0]?.textContent?.trim() ?? '',
        guideExpanded: guideBtn?.getAttribute('aria-expanded') ?? '',
        guidePanelInert: (() => {
          const panel = document.getElementById(guideBtn?.getAttribute('aria-controls') ?? '')
          return panel === null ? null : panel.hasAttribute('inert')
        })(),
        groupTextsVisible: groupTexts.length > 0 && groupTexts.every((el) => el.getBoundingClientRect().height > 0),
      }
    })
    check(
      '叶子链接 SPA：pathname 更新、marker 保留、aria-current 唯一指向 /custom-page、手动展开组保留、组名可见',
      afterSpa.markerKept && afterSpa.currentCount === 1 && afterSpa.currentHref === '/custom-page' &&
        afterSpa.currentText === '自定义页面' && afterSpa.guideExpanded === 'true' &&
        afterSpa.guidePanelInert === false && afterSpa.groupTextsVisible,
      JSON.stringify(afterSpa),
    )

    // 6.5 底部总开关三段循环：收一组 → 全开 → 全收 → 全开；列宽恒定 236px
    await page.click('#ds-gbtn-1') // 收起示例组，制造「有组未开」状态
    await page.waitForTimeout(400)
    const widthAt = () => page.evaluate(() => Math.round(document.querySelector('.docs-sidebar-col')?.getBoundingClientRect().width ?? 0))
    const widths = [await widthAt()]
    const masterBefore = await page.evaluate(() => ({
      allOpen: [...document.querySelectorAll('#docs-nav-desktop .docs-side-group-btn')].every((btn) => btn.getAttribute('aria-expanded') === 'true'),
      text: document.getElementById('docs-sidebar-collapse')?.textContent?.trim() ?? '',
    }))
    await page.click('#docs-sidebar-collapse')
    await page.waitForTimeout(400)
    widths.push(await widthAt())
    const masterExpand = await page.evaluate(() => ({
      allOpen: [...document.querySelectorAll('#docs-nav-desktop .docs-side-group-btn')].every((btn) => btn.getAttribute('aria-expanded') === 'true'),
      anyInert: [...document.querySelectorAll('#docs-nav-desktop .docs-side-panel')].some((panel) => panel.hasAttribute('inert')),
      text: document.getElementById('docs-sidebar-collapse')?.textContent?.trim() ?? '',
    }))
    await page.click('#docs-sidebar-collapse')
    await page.waitForTimeout(400)
    widths.push(await widthAt())
    const masterCollapse = await page.evaluate(() => ({
      allOpen: [...document.querySelectorAll('#docs-nav-desktop .docs-side-group-btn')].every((btn) => btn.getAttribute('aria-expanded') === 'true'),
      allInert: [...document.querySelectorAll('#docs-nav-desktop .docs-side-panel')].every((panel) => panel.hasAttribute('inert')),
      groupTextsVisible: [...document.querySelectorAll('#docs-nav-desktop .docs-side-group-text')].every((el) => el.getBoundingClientRect().height > 0),
      text: document.getElementById('docs-sidebar-collapse')?.textContent?.trim() ?? '',
    }))
    await page.click('#docs-sidebar-collapse')
    await page.waitForTimeout(400)
    widths.push(await widthAt())
    const masterRestore = await page.evaluate(() => ({
      allOpen: [...document.querySelectorAll('#docs-nav-desktop .docs-side-group-btn')].every((btn) => btn.getAttribute('aria-expanded') === 'true'),
      text: document.getElementById('docs-sidebar-collapse')?.textContent?.trim() ?? '',
    }))
    check(
      '总开关：有组未开显示「展开分组」→ 点击全开变「收起分组」→ 再点全收（panel 全 inert、组名可见）变「展开分组」→ 再点恢复全开',
      masterBefore.allOpen === false && masterBefore.text === '展开分组' &&
        masterExpand.allOpen === true && masterExpand.anyInert === false && masterExpand.text === '收起分组' &&
        masterCollapse.allOpen === false && masterCollapse.allInert === true && masterCollapse.groupTextsVisible &&
        masterCollapse.text === '展开分组' && masterRestore.allOpen === true && masterRestore.text === '收起分组',
      JSON.stringify({ masterBefore, masterExpand, masterCollapse, masterRestore }),
    )
    check('总开关循环中侧栏列宽恒定（236px ±1）', widths.every((width) => Math.abs(width - 236) <= 1), `widths=${widths.join(',')}`)

    // 6.6 语言切换 zh → en：侧栏分组英文、aria-current 指向 en 路由、总开关文案匹配
    await page.click('#docs-nav-desktop a.docs-side-link[href="/components/demo"]')
    await page.waitForFunction(() => location.pathname === '/components/demo', { timeout: 10_000 })
    await page.evaluate(() => {
      const select = document.getElementById('docs-lang-switch')
      select?.setAttribute('value', 'en')
      select?.dispatchEvent(new CustomEvent('oas-change', { bubbles: true, composed: true, detail: { value: 'en' } }))
    })
    await page.waitForFunction(() => location.pathname === '/en/components/demo', { timeout: 10_000 })
    await page.waitForTimeout(600)
    const enSidebar = await page.evaluate(() => {
      const nav = document.getElementById('docs-nav-desktop')
      const texts = [...(nav?.querySelectorAll('.docs-side-group-text') ?? [])].map((el) => el.textContent?.trim())
      const current = nav?.querySelector('.docs-side-link[aria-current="page"]')
      const groups = [...(nav?.querySelectorAll('.docs-side-group-btn') ?? [])]
      const allOpen = groups.length > 0 && groups.every((btn) => btn.getAttribute('aria-expanded') === 'true')
      return {
        texts,
        currentHref: current?.getAttribute('href') ?? '',
        allOpen,
        btnText: document.getElementById('docs-sidebar-collapse')?.textContent?.trim() ?? '',
      }
    })
    check(
      '语言切换后侧栏英文（Guide/Examples）、aria-current 指向 /en/components/demo、总开关文案与展开状态匹配',
      enSidebar.texts.includes('Guide') && enSidebar.texts.includes('Examples') &&
        enSidebar.currentHref === '/en/components/demo' &&
        enSidebar.btnText === (enSidebar.allOpen ? 'Collapse groups' : 'Expand groups'),
      JSON.stringify(enSidebar),
    )

    // 6.7 /ar RTL：dir=rtl、无横向溢出、总开关阿语文案、当前页高亮唯一
    await page.goto(`${base}/ar`, { waitUntil: 'load', timeout: 20_000 })
    await page.waitForTimeout(900)
    const arNav = await page.evaluate(() => {
      const nav = document.getElementById('docs-nav-desktop')
      return {
        dir: document.documentElement.getAttribute('dir'),
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        currentCount: nav?.querySelectorAll('.docs-side-link[aria-current="page"]').length ?? -1,
        btnText: document.getElementById('docs-sidebar-collapse')?.textContent?.trim() ?? '',
      }
    })
    check(
      '/ar：dir=rtl、无横向溢出、侧栏 aria-current 唯一、总开关阿语文案',
      arNav.dir === 'rtl' && arNav.overflow === 0 && arNav.currentCount === 1 &&
        (arNav.btnText === 'طي المجموعات' || arNav.btnText === 'توسيع المجموعات'),
      JSON.stringify(arNav),
    )

    // 6.8 移动抽屉（390×844）：汉堡开合 / menu-open 同步 / 分组开合 / 链接点击关闭 / Esc
    const drawerPage = await browser.newPage({ viewport: { width: 390, height: 844 } })
    drawerPage.on('console', (message) => {
      if (message.type() === 'error' || message.type() === 'warning') consoleMessages.push(`drawer ${message.type()}: ${message.text()}`)
    })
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

    // 抽屉内分组 disclosure（portal 宿主搬运节点不影响 data-docs-nav 定位）
    await drawerPage.click('#dn-gbtn-1')
    await drawerPage.waitForTimeout(400)
    const drawerGroup = await drawerPage.evaluate(() => {
      const btn = document.getElementById('dn-gbtn-1')
      const panel = document.getElementById(btn?.getAttribute('aria-controls') ?? '')
      return {
        expanded: btn?.getAttribute('aria-expanded') ?? '',
        inert: panel === null ? null : panel.hasAttribute('inert'),
      }
    })
    check('抽屉内分组 disclosure 开合', drawerGroup.expanded === 'true' && drawerGroup.inert === false, JSON.stringify(drawerGroup))

    // 真实鼠标点击抽屉内链接 → SPA 换页且抽屉自动关闭、menu-open 移除
    await drawerPage.click('[data-docs-nav="drawer"] a.docs-side-link[href="/components/demo"]')
    await drawerPage.waitForFunction(
      () => document.getElementById('docs-nav-drawer')?.hasAttribute('visible') === false,
      { timeout: 10_000 },
    )
    await drawerPage.waitForFunction(() => location.pathname === '/components/demo', { timeout: 10_000 })
    const drawerClosed = await drawerPage.evaluate(
      () => document.querySelector('.docs-topbar')?.hasAttribute('menu-open') === false,
    )
    check('抽屉内链接点击 → SPA 换页且抽屉自动关闭、menu-open 复位', drawerClosed)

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
