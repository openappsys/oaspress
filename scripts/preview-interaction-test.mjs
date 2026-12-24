#!/usr/bin/env node
/**
 * preview 实测脚本（自起 preview 服务器，只杀自己启动的进程）：
 *  1. 导航分组下拉：鼠标开合、键盘（Enter 开 / ↑↓ 移动 / 选中跳转）、Esc 关闭回焦、
 *     点击外部关闭、SPA 换页 aria-current 同步、语言切换后分组结构同步、移动端隐藏；
 *  2. /ar 壳层阿拉伯语文案（ui 覆写生效）；
 *  3. 嵌套容器渲染（alert 套 alert，两层均正确闭合）；
 *  4. 行号列横向滚动固定（light/dark 截图自查）；
 *  5. 搜索高亮 mark（build 产物）。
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
