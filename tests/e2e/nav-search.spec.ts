import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from '@playwright/test'
import type { Page, Request } from '@playwright/test'
import { check } from './helpers'

/**
 * preview 实测（导航 / 搜索 / 侧栏交互域，Playwright Test 迁移版：preview 服务器由
 * playwright.config 的 webServer 共享托管，用例内不再自起/自停进程；断言逐段迁移、
 * check 调用点逐字搬运、语义不变）：
 *  - 段 1：导航分组下拉（鼠标开合、气泡箭头指向触发按钮中心、GitHub 链接与版本徽标、
 *    键盘开合、Esc / 点击外部关闭、SPA 换页 aria-current 同步、语言切换分组同步、移动端隐藏）；
 *  - 段 5：搜索高亮 mark（build 产物）+ XSS 安全；
 *  - 段 6：侧栏 <oas-sidenav>（组件驱动，SSR 直出 + 原位接管）：宿主升级 / 初始展开与
 *    aria-current 唯一、分组按钮点击 / 键盘开合、叶子链接鼠标 / 键盘 SPA 换页、预取与点击
 *    并发去重、分组独立开合与列宽恒定、语言切换侧栏同步、/ar RTL、移动抽屉、原始 HTTP
 *    HTML 即 SSR 输出、无 JS SSR 完整可用；
 *  - 段 9：顶栏切换控件外观（langSwitch / themeSwitch：icon 真鼠标三态闭环 / 刷新回填 /
 *    语言键盘可达 / 跨语言切换；dropdown 侧文字下拉存在且无图标下拉）；
 *  - 段 11：图标下拉箭头指向（arrow-point-at-center ≤2px，浅 / 暗 × 语言 / 主题留截图）
 *    与展开方式（switchTrigger 悬停展开 / 点击回声吸收 / 移出延时关闭 / 纯 click 分支）；
 *  - 段 12：图标下拉触屏 tap 降级（pointer: coarse 390×844 仿真；纯 click 配置不适用跳过）；
 *  - 末尾：本套件全程 console 零告警。
 * 环境变量：
 *  - OASPRESS_EXPECT_LAYOUT：期望的 body[data-shell-layout]（默认 sidebar-first），防止跑错配置假绿。
 * 截图输出到 tests/tmp-preview-shots/nav-search/。
 * 对账口径：check 调用点全清单见本文件（含 if/else 未命中分支与兜底「流程完成」）；
 * 实际执行条数随示例站配置（langSwitch/themeSwitch=icon、switchTrigger=hover）
 * 与分支命中情况浮动，不以固定数字对账。
 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const SHOTS = path.join(ROOT, 'tests', 'tmp-preview-shots', 'nav-search')
const EXPECT_LAYOUT = process.env.OASPRESS_EXPECT_LAYOUT ?? 'sidebar-first'
const SIDEBAR_FIRST = EXPECT_LAYOUT === 'sidebar-first'

/** 语言显示名称（与示例站 locales[].label 一致；icon 外观菜单点击按此文本定位）。 */
const LANG_LABELS: Record<string, string> = { root: '简体中文', en: 'English', ar: 'العربية' }

declare global {
  interface Window {
    /** 侧栏 SPA 标记（验证非整页刷新）。 */
    __m?: number
    /** 侧栏链接节点引用（验证 SPA 换页后 DOM 节点原地保留）。 */
    __sideLinkRef?: Element | null
    /** waitIconMenuSettled 的连续采样状态。 */
    __docsArrowSettle?: { sel: string; left: number; top: number; count: number } | null
  }
}

/** 量测已展开图标下拉的返回形状（箭头未找到时仅含 open/found/reason 与触发器基础量测）。 */
interface IconArrowInfo {
  found: boolean
  open: boolean
  reason?: string
  arrowPointAtCenter: boolean
  triggerAttr: string
  triggerCenterX: number
  arrowPart: string
  hasPopperArrow: boolean
  arrowWidth: number
  arrowCenterX: number
  diff: number
}

/**
 * 语言切换（按 body[data-lang-switch] 外观分支）：
 * - dropdown：程序化写 value 并派发 oas-change（原方式）；
 * - icon：真鼠标点语言图标触发器打开菜单 → 点菜单里目标语言文本项。
 * 返回实际走的外观模式（找不到控件返回 ''）。
 */
async function switchLang(page: Page, targetKey: string): Promise<string> {
  const mode = await page.evaluate(() => document.body.dataset.langSwitch ?? 'dropdown')
  if (mode === 'icon') {
    const trigger = page.locator('.docs-lang-icon-trigger')
    if ((await trigger.count()) === 0) return ''
    await trigger.click()
    await page.waitForFunction(
      () => document.querySelector('.docs-lang-icon-dropdown')?.hasAttribute('open') === true,
      { timeout: 5000 },
    )
    await page.getByText(LANG_LABELS[targetKey] ?? targetKey, { exact: true }).last().click()
    return 'icon'
  }
  const done = await page.evaluate((key) => {
    const select = document.getElementById('docs-lang-switch')
    if (select === null) return false
    select.setAttribute('value', key)
    select.dispatchEvent(new CustomEvent('oas-change', { bubbles: true, composed: true, detail: { value: key } }))
    return true
  }, targetKey)
  return done ? 'dropdown' : ''
}

/** 读主题图标菜单里的菜单项（文本 / aria-checked；无菜单返回 null）。 */
async function readThemeIconMenu(page: Page) {
  return page.evaluate(() => {
    const hosts = document.querySelectorAll('[data-oas-dropdown-portal]')
    const host = hosts[hosts.length - 1] ?? document.querySelector('.docs-theme-icon-dropdown')?.shadowRoot
    const menu = host?.shadowRoot?.querySelector('oas-menu') ?? host?.querySelector?.('oas-menu')
    if (!menu || !menu.shadowRoot) return null
    const items = [...menu.shadowRoot.querySelectorAll('[role="menuitemradio"]')]
    return items.map((el) => ({
      label: el.querySelector('.label')?.textContent?.trim() ?? el.textContent?.trim() ?? '',
      checked: el.getAttribute('aria-checked') === 'true',
    }))
  })
}

/**
 * 等图标下拉的菜单面板可见且位置落定：连续 3 次条件轮询（50ms 间隔）面板矩形
 * left/top 完全一致（开合动画只动内层 oas-menu 的 transform，面板定位壳不参与动画）。
 */
async function waitIconMenuSettled(page: Page, dropdownSel: string): Promise<void> {
  await page.waitForFunction(
    (sel) => {
      const dd = document.querySelector(sel)
      const anchor =
        [...document.querySelectorAll('[data-oas-dropdown-portal]')]
          .map((host) => host.shadowRoot?.querySelector('.menu-anchor') ?? null)
          .find((el) => el !== null && !el.hasAttribute('hidden') && el.getBoundingClientRect().width > 0) ??
        dd?.shadowRoot?.querySelector('.menu-anchor') ??
        null
      const arrow = anchor?.querySelector('.arrow') ?? null
      if (!dd?.hasAttribute('open') || !anchor || anchor.hasAttribute('hidden') || !arrow) {
        window.__docsArrowSettle = null
        return false
      }
      const pr = anchor.getBoundingClientRect()
      const ar = arrow.getBoundingClientRect()
      if (pr.width <= 0 || pr.height <= 0 || ar.width <= 0) {
        window.__docsArrowSettle = null
        return false
      }
      const left = Math.round(pr.left * 10) / 10
      const top = Math.round(pr.top * 10) / 10
      const prev = window.__docsArrowSettle
      if (prev && prev.sel === sel && prev.left === left && prev.top === top) {
        prev.count += 1
        return prev.count >= 2
      }
      window.__docsArrowSettle = { sel, left, top, count: 1 }
      return false
    },
    dropdownSel,
    { polling: 50, timeout: 5000 },
  )
}

/**
 * 量测已展开图标下拉：箭头元素与触发图标（button）的 getBoundingClientRect 中心 X
 * 及差值；箭头带 part="arrow" / data-popper-arrow 佐证命中的是气泡小三角。
 */
async function measureIconArrow(page: Page, dropdownSel: string, triggerSel: string): Promise<IconArrowInfo> {
  return (await page.evaluate(
    ({ ddSel, triggerSel }) => {
      const dd = document.querySelector(ddSel)
      const btn = document.querySelector(triggerSel)
      if (!dd || !btn) return { found: false, open: false, reason: 'missing-host-or-trigger' }
      const visible = (el: Element | null): boolean => {
        if (!el || el.hasAttribute('hidden')) return false
        const r = el.getBoundingClientRect()
        return r.width > 0 && r.height > 0
      }
      let arrow = dd.shadowRoot?.querySelector('.arrow') ?? null
      if (!visible(arrow)) {
        const portalArrow = [...document.querySelectorAll('[data-oas-dropdown-portal]')]
          .map((host) => host.shadowRoot?.querySelector('.arrow') ?? null)
          .find((el) => visible(el))
        arrow = portalArrow ?? (dd.shadowRoot?.querySelector('[part="arrow"]') ?? null)
      }
      const triggerRect = btn.getBoundingClientRect()
      const triggerCenterX = triggerRect.left + triggerRect.width / 2
      const base = {
        open: dd.hasAttribute('open'),
        arrowPointAtCenter: dd.hasAttribute('arrow-point-at-center'),
        triggerAttr: dd.getAttribute('trigger') ?? '',
        triggerCenterX,
      }
      if (!visible(arrow)) return { ...base, found: false }
      const arrowRect = arrow.getBoundingClientRect()
      const arrowCenterX = arrowRect.left + arrowRect.width / 2
      return {
        ...base,
        found: true,
        arrowPart: arrow.getAttribute('part') ?? '',
        hasPopperArrow: arrow.hasAttribute('data-popper-arrow'),
        arrowWidth: arrowRect.width,
        arrowCenterX,
        diff: Math.abs(arrowCenterX - triggerCenterX),
      }
    },
    { ddSel: dropdownSel, triggerSel },
  )) as IconArrowInfo
}

/** 图标菜单展开态高清局部截图：裁剪含触发按钮与整个弹层区域（含 14px 留白）。 */
async function captureIconMenuShot(page: Page, dropdownSel: string, triggerSel: string, fileName: string): Promise<string | null> {
  const clip = await page.evaluate(
    ({ ddSel, triggerSel }) => {
      const btn = document.querySelector(triggerSel)
      const dd = document.querySelector(ddSel)
      const anchor =
        [...document.querySelectorAll('[data-oas-dropdown-portal]')]
          .map((host) => host.shadowRoot?.querySelector('.menu-anchor') ?? null)
          .find((el) => el !== null && !el.hasAttribute('hidden') && el.getBoundingClientRect().width > 0) ??
        dd?.shadowRoot?.querySelector('.menu-anchor') ??
        null
      if (!btn || !anchor) return null
      const a = btn.getBoundingClientRect()
      const b = anchor.getBoundingClientRect()
      if (b.width <= 0 || b.height <= 0) return null
      const pad = 14
      const x = Math.max(0, Math.min(a.left, b.left) - pad)
      const y = Math.max(0, Math.min(a.top, b.top) - pad)
      const right = Math.min(window.innerWidth, Math.max(a.right, b.right) + pad)
      const bottom = Math.min(window.innerHeight, Math.max(a.bottom, b.bottom) + pad)
      return { x: Math.round(x), y: Math.round(y), width: Math.round(right - x), height: Math.round(bottom - y) }
    },
    { ddSel: dropdownSel, triggerSel },
  )
  if (!clip) return null
  const file = path.join(SHOTS, fileName)
  await page.screenshot({ path: file, clip })
  return file
}

test.use({ viewport: { width: 1280, height: 900 } })

test.describe('导航 / 搜索 / 侧栏交互域', () => {
  test('导航分组下拉 + 搜索高亮 + 侧栏 SSR/SPA/抽屉 + 顶栏外观 + 图标下拉 + 触屏降级', async ({ page, browser, baseURL }) => {
    fs.rmSync(SHOTS, { recursive: true, force: true })
    fs.mkdirSync(SHOTS, { recursive: true })
    const consoleMessages: string[] = []
    page.on('console', (message) => {
      if (message.type() === 'error' || message.type() === 'warning') consoleMessages.push(`${message.type()}: ${message.text()}`)
    })
    page.on('pageerror', (error) => consoleMessages.push(`pageerror: ${error.message}`))
    // ≥400 资源响应追踪：console 门禁过滤 `Failed to load resource`（浏览器网络错误
    // 噪声），懒 chunk 404 等加载失败的唯一线索恰在这条被过滤的消息里——用响应状态
    // 追踪补偿（≥400 记入失败清单，口径与 base-path 套件一致），过滤不构成静默放行
    const badResponses: string[] = []
    const trackBadResponses = (pg: Page, sink: string[] = badResponses): void => {
      pg.on('response', (r) => {
        // 只跟踪站点自身资源响应；浏览器自身 favicon 请求（resourceType=other）不算
        const type = r.request().resourceType()
        if (['document', 'script', 'stylesheet', 'fetch', 'xhr', 'image'].includes(type) && r.status() >= 400) {
          sink.push(`${r.status()} ${r.url()}`)
        }
      })
    }
    trackBadResponses(page)

    try {
      /* ── 1. 导航分组下拉 ─────────────────────────────── */
      await page.goto('/', { waitUntil: 'load', timeout: 20_000 })
      await page.waitForTimeout(900)
      const actualLayout = await page.evaluate(() => document.body.dataset.shellLayout ?? '')
      check(
        `页面骨架与预期一致（body[data-shell-layout="${EXPECT_LAYOUT}"]）`,
        actualLayout === EXPECT_LAYOUT,
        `actual="${actualLayout}" expect="${EXPECT_LAYOUT}"`,
      )
      check(
        `期望骨架名合法（topbar / sidebar-first）`,
        EXPECT_LAYOUT === 'topbar' || EXPECT_LAYOUT === 'sidebar-first',
        EXPECT_LAYOUT,
      )

      // 导航分组下拉与语言 / 主题图标下拉共用 switchTrigger（示例站 hover）：
      // 悬停即展开、移出自动关闭；点击开合与键盘可达由下方用例继续覆盖
      const navDropdownTrigger = await page.getAttribute('.docs-nav-dropdown', 'trigger')
      check(
        '导航分组下拉 trigger 跟随 switchTrigger（hover → "click hover"）',
        navDropdownTrigger === 'click hover',
        String(navDropdownTrigger),
      )
      const navBox = await page.locator('.docs-nav-dropdown button.docs-nav-trigger').boundingBox()
      if (navBox) {
        await page.mouse.move(navBox.x + navBox.width / 2, navBox.y + navBox.height / 2, { steps: 4 })
        const navHoverOpened = await page
          .waitForFunction(() => document.querySelector('.docs-nav-dropdown')?.hasAttribute('open') === true, null, { polling: 50, timeout: 3000 })
          .then(() => true)
          .catch(() => false)
        check('悬停导航分组触发器（未点击）→ 自动展开子菜单', navHoverOpened)
        await page.mouse.move(10, 400, { steps: 4 })
        const navHoverClosed = await page
          .waitForFunction(
            () =>
              document.querySelector('.docs-nav-dropdown')?.hasAttribute('open') === false &&
              document.querySelectorAll('[data-oas-dropdown-portal]').length === 0,
            null,
            { polling: 50, timeout: 3000 },
          )
          .then(() => true)
          .catch(() => false)
        check('移出导航分组触发器与面板 → 自动关闭且 portal 无残留', navHoverClosed)
      } else {
        check('导航分组触发器可见', false)
      }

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

      // 气泡箭头指向分组触发器中心（bottom-end 右对齐时弹层中心比按钮中心偏左，须 arrow-point-at-center）
      await waitIconMenuSettled(page, '.docs-nav-dropdown')
      const navArrow = await measureIconArrow(page, '.docs-nav-dropdown', '.docs-nav-dropdown button.docs-nav-trigger')
      await captureIconMenuShot(page, '.docs-nav-dropdown', '.docs-nav-dropdown button.docs-nav-trigger', 'nav-dropdown-arrow-light.png')
      check(
        '导航分组下拉气泡箭头指向触发按钮中心（arrow-point-at-center，偏差 ≤2px）',
        navArrow.open === true &&
          navArrow.found === true &&
          navArrow.arrowPointAtCenter === true &&
          (navArrow.hasPopperArrow === true || navArrow.arrowPart.includes('arrow')) &&
          typeof navArrow.diff === 'number' &&
          navArrow.diff <= 2,
        JSON.stringify(navArrow),
      )

      // 顶栏 GitHub 导航链接与版本徽标必须指向本仓库 openappsys/oaspress（不得残留旧仓库地址）
      const repoLinks = await page.evaluate(() => ({
        navGithub: [...document.querySelectorAll('a.docs-nav-link')]
          .filter((a) => a.textContent?.trim() === 'GitHub')
          .map((a) => a.getAttribute('href')),
        versionHref: document.querySelector('a.docs-version')?.getAttribute('href') ?? null,
      }))
      check(
        '顶栏 GitHub 链接与版本徽标指向 openappsys/oaspress',
        repoLinks.navGithub.length === 1 &&
          repoLinks.navGithub[0] === 'https://github.com/openappsys/oaspress' &&
          repoLinks.versionHref === 'https://github.com/openappsys/oaspress/releases',
        JSON.stringify(repoLinks),
      )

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
      check('键盘 Enter→↓→Enter 选中子项 SPA 跳转', afterKeyboard === '/custom-page', afterKeyboard)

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
        anchorCurrent === '/custom-page=page',
        anchorCurrent,
      )

      // 点击外部关闭
      await page.mouse.click(400, 500)
      await page.waitForFunction(() => document.querySelector('.docs-nav-dropdown')?.hasAttribute('open') === false, { timeout: 5000 })
      check('点击外部关闭下拉', true)

      // 语言切换（SPA 换页）：en 顶栏出现英文分组 Examples
      // 外观按 body[data-lang-switch] 分支：dropdown 程序化派发 oas-change；icon 真鼠标点图标菜单
      const langSwitchModeFirst = await switchLang(page, 'en')
      await page.waitForTimeout(1200)
      const enTriggerText = await page.evaluate(() => document.querySelector('.docs-nav-dropdown button.docs-nav-trigger')?.textContent?.trim() ?? '')
      const langMenuClosedAfterSwitch = langSwitchModeFirst !== 'icon' ||
        await page.evaluate(() =>
          document.querySelector('.docs-lang-icon-dropdown')?.hasAttribute('open') === false &&
          document.querySelectorAll('[data-oas-dropdown-portal]').length === 0,
        )
      check(
        '语言切换后顶栏分组同步（英文文案）',
        langSwitchModeFirst !== '' && enTriggerText === 'Examples' && langMenuClosedAfterSwitch,
        `mode="${langSwitchModeFirst}" trigger="${enTriggerText}" menuClosed=${langMenuClosedAfterSwitch}`,
      )

      // 移动端隐藏（≤768px）
      const mobilePage = await browser.newPage({ viewport: { width: 390, height: 844 } })
      await mobilePage.goto('/', { waitUntil: 'load', timeout: 20_000 })
      await mobilePage.waitForTimeout(800)
      const mobileHidden = await mobilePage.evaluate(() => {
        const dropdown = document.querySelector('.docs-nav-dropdown')
        return dropdown !== null && getComputedStyle(dropdown).display === 'none'
      })
      check('移动端（≤768px）分组下拉隐藏', mobileHidden)
      await mobilePage.close()

      /* ── 5. 搜索高亮（build 产物）+ XSS 安全 ─────────── */
      // 搜索高亮在中文文档页验证：前序段可能停在语言切换后的页面，先整页回到 /guide/authoring
      await page.goto('/guide/authoring', { waitUntil: 'load', timeout: 20_000 })
      await page.waitForTimeout(900)
      await page.click('#docs-search-trigger')
      await page.waitForFunction(() => document.getElementById('docs-search-command')?.hasAttribute('open') === true, { timeout: 5000 })
      await page.waitForTimeout(500)
      const fillSearch = async (text: string) => {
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

      /* ── 6. 侧栏 `<oas-sidenav>`：组件驱动 / SSR 直出 / 原位接管 / 抽屉 / 多语言 ── */
      await page.goto('/custom-page', { waitUntil: 'load', timeout: 20_000 })
      await page.waitForTimeout(900)

      // 6.1 桌面初始态：宿主即 <oas-sidenav>、已升级、无 shadow、每页恰一份样式；
      //     无菜单角色、当前页唯一高亮、初始只展开当前组
      await page.evaluate(() => { window.__m = 1 })
      const navInit = await page.evaluate(() => {
        const nav = document.getElementById('docs-nav-desktop')
        const groups = [...(nav?.querySelectorAll('button.oas-sidenav-group-btn') ?? [])]
        const panelInert = (index: number) => {
          const btn = groups[index]
          const panel = btn ? document.getElementById(btn.getAttribute('aria-controls') ?? '') : null
          return panel === null ? null : panel.hasAttribute('inert')
        }
        const currentLinks = [...(nav?.querySelectorAll('a.oas-sidenav-link[aria-current="page"]') ?? [])]
        const col = document.querySelector('aside.docs-sidebar-col')
        return {
          tag: nav?.tagName.toLowerCase() ?? '',
          enhanced: nav?.classList.contains('is-enhanced') ?? false,
          noShadow: nav !== null && nav.shadowRoot === null,
          menuRoles: nav?.querySelectorAll('[role="menu"],[role^="menuitem"]').length ?? -1,
          groupCount: groups.length,
          currentCount: currentLinks.length,
          currentText: currentLinks[0]?.querySelector('.oas-sidenav-link-label')?.textContent?.trim() ?? '',
          g0Expanded: groups[0]?.getAttribute('aria-expanded') ?? '',
          g1Expanded: groups[1]?.getAttribute('aria-expanded') ?? '',
          g0Inert: panelInert(0),
          g1Inert: panelInert(1),
          styleTags: document.querySelectorAll('style[data-oas-sidenav-style]').length,
          asideChildren: col === null ? -1 : col.childElementCount,
        }
      })
      check(
        '桌面侧栏：宿主为 oas-sidenav 且已升级（.is-enhanced / 无 shadow）、无菜单角色、当前页唯一 aria-current（自定义页面）、初始只展开当前组',
        navInit.tag === 'oas-sidenav' && navInit.enhanced && navInit.noShadow &&
          navInit.menuRoles === 0 && navInit.groupCount === 2 &&
          navInit.currentCount === 1 && navInit.currentText === '自定义页面' &&
          navInit.g0Expanded === 'false' && navInit.g0Inert === true &&
          navInit.g1Expanded === 'true' && navInit.g1Inert === false,
        JSON.stringify(navInit),
      )
      check(
        `侧栏无总开关：aside 子元素符合骨架（${EXPECT_LAYOUT}，无总开关按钮）、全文档组件样式恰 1 份`,
        navInit.asideChildren === (SIDEBAR_FIRST ? 2 : 1) && navInit.styleTags === 1,
        `asideChildren=${navInit.asideChildren} styleTags=${navInit.styleTags}`,
      )

      // 6.2 分组开合：点开 → aria-expanded=true、panel 无 inert、面板展开；再点收回
      // （收拢断言量测面板高度：overflow:hidden 裁剪不改变子元素自身 rect，
      //   面板 grid 0fr 收拢后高度为 0 才是真实视觉收起；面板 id 由按钮 aria-controls 查）
      const readGroup = (key: string) => page.evaluate((groupKey) => {
        const nav = document.getElementById('docs-nav-desktop')
        const btn = nav?.querySelector(`button.oas-sidenav-group-btn[data-group-key="${groupKey}"]`)
        const panel = btn ? document.getElementById(btn.getAttribute('aria-controls') ?? '') : null
        const link = panel?.querySelector('a.oas-sidenav-link')
        return {
          expanded: btn?.getAttribute('aria-expanded') ?? '',
          inert: panel === null ? null : panel.hasAttribute('inert'),
          panelH: panel?.getBoundingClientRect().height ?? -1,
          linkH: link?.getBoundingClientRect().height ?? 0,
          chevron: btn === null ? '' : getComputedStyle(btn.querySelector('.oas-sidenav-chevron') ?? btn).transform,
        }
      }, key)
      await page.click('#docs-nav-desktop button.oas-sidenav-group-btn[data-group-key="__g_0"]')
      await page.waitForTimeout(400)
      const opened = await readGroup('__g_0')
      check(
        '点分组展开：aria-expanded=true、panel 无 inert、面板展开、chevron 转正',
        opened.expanded === 'true' && opened.inert === false && opened.panelH > 0 && opened.linkH > 0 &&
          (opened.chevron === 'none' || opened.chevron === 'matrix(1, 0, 0, 1, 0, 0)'),
        JSON.stringify(opened),
      )
      await page.click('#docs-nav-desktop button.oas-sidenav-group-btn[data-group-key="__g_0"]')
      await page.waitForTimeout(400)
      const closed = await readGroup('__g_0')
      check(
        '再点收起：aria-expanded=false、panel 恢复 inert、面板收拢为 0（链接被裁剪不可见）、chevron 转向 inline-end',
        closed.expanded === 'false' && closed.inert === true && closed.panelH === 0 &&
          closed.chevron === 'matrix(0, -1, 1, 0, 0, 0)',
        JSON.stringify(closed),
      )

      // 6.3 键盘可达：focus 分组按钮 Enter 展开；focus 叶子链接 Enter 走原生锚点 SPA
      await page.focus('#docs-nav-desktop button.oas-sidenav-group-btn[data-group-key="__g_0"]')
      await page.keyboard.press('Enter')
      await page.waitForTimeout(400)
      const kbOpen = await page.evaluate(
        () => document.querySelector('#docs-nav-desktop button.oas-sidenav-group-btn[data-group-key="__g_0"]')?.getAttribute('aria-expanded'),
      )
      check('键盘 Enter 切换分组展开', kbOpen === 'true', String(kbOpen))
      await page.focus('#docs-nav-desktop a.oas-sidenav-link[href="/guide/introduction"]')
      await page.keyboard.press('Enter')
      await page.waitForFunction(() => location.pathname === '/guide/introduction', { timeout: 10_000 })
      await page.waitForTimeout(400)
      const kbNav = await page.evaluate(() => ({ markerKept: window.__m === 1 }))
      check('键盘 Enter 点叶子链接走 SPA（marker 保留，非整页刷新）', kbNav.markerKept)

      // 6.4 真实鼠标点击叶子链接：SPA 换页、侧栏节点原地保留、高亮迁移、手动展开组保留、组名可见
      await page.goto('/guide/introduction', { waitUntil: 'load', timeout: 20_000 })
      await page.waitForTimeout(900)
      await page.evaluate(() => { window.__m = 1 })
      // 手动确保指南组展开（模拟用户操作，幂等保证后续断言的展开态为用户手动保留）
      const g0BtnSel = '#docs-nav-desktop button.oas-sidenav-group-btn[data-group-key="__g_0"]'
      if ((await page.getAttribute(g0BtnSel, 'aria-expanded')) !== 'true') {
        await page.click(g0BtnSel)
        await page.waitForTimeout(400)
      }
      // 目标链接在组 1（当前页在指南组时组 1 初始收起）：确保目标组也已展开、链接可见可悬停
      const g1BtnSel = '#docs-nav-desktop button.oas-sidenav-group-btn[data-group-key="__g_1"]'
      if ((await page.getAttribute(g1BtnSel, 'aria-expanded')) !== 'true') {
        await page.click(g1BtnSel)
        await page.waitForTimeout(400)
      }
      // 记录侧栏链接节点引用：SPA 换页后同 locale 的 items 未变，组件不重建 DOM，
      // 新文档里对应 <a> 应与该引用 ===（节点身份原地保留）
      await page.evaluate(() => {
        window.__sideLinkRef = document.querySelector('#docs-nav-desktop a.oas-sidenav-link[href="/custom-page"]')
      })
      // 预取与点击并发去重回归：人为把目标 HTML 响应延迟 150ms，确保悬停预取还在途时
      // 就紧接着点下去——预取与导航共享在途请求，只发 1 次 HTML 请求
      await page.route('**/custom-page', async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 150))
        await route.continue()
      })
      let targetHtmlRequests = 0
      const onTargetRequest = (request: Request) => {
        const url = new URL(request.url())
        if (url.pathname === '/custom-page' &&
            (request.resourceType() === 'fetch' || request.resourceType() === 'document')) {
          targetHtmlRequests += 1
        }
      }
      page.on('request', onTargetRequest)
      try {
        await page.hover('#docs-nav-desktop a.oas-sidenav-link[href="/custom-page"]')
        await page.click('#docs-nav-desktop a.oas-sidenav-link[href="/custom-page"]')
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
        const currentLinks = [...(nav?.querySelectorAll('a.oas-sidenav-link[aria-current="page"]') ?? [])]
        const guideBtn = nav?.querySelector('button.oas-sidenav-group-btn[data-group-key="__g_0"]')
        const groupTexts = [...(nav?.querySelectorAll('.oas-sidenav-group-label') ?? [])]
        const sideLinkNow = nav?.querySelector('a.oas-sidenav-link[href="/custom-page"]')
        return {
          markerKept: window.__m === 1,
          currentCount: currentLinks.length,
          currentHref: currentLinks[0]?.getAttribute('href') ?? '',
          currentText: currentLinks[0]?.querySelector('.oas-sidenav-link-label')?.textContent?.trim() ?? '',
          guideExpanded: guideBtn?.getAttribute('aria-expanded') ?? '',
          guidePanelInert: (() => {
            const panel = guideBtn ? document.getElementById(guideBtn.getAttribute('aria-controls') ?? '') : null
            return panel === null ? null : panel.hasAttribute('inert')
          })(),
          groupTextsVisible: groupTexts.length > 0 && groupTexts.every((el) => el.getBoundingClientRect().height > 0),
          sameLinkNode: sideLinkNow !== null && sideLinkNow === window.__sideLinkRef,
        }
      })
      check(
        '叶子链接 SPA：pathname 更新、marker 保留、侧栏链接节点原地保留（同一 DOM 引用）、aria-current 唯一指向 /custom-page、手动展开组保留、组名可见',
        afterSpa.markerKept && afterSpa.sameLinkNode && afterSpa.currentCount === 1 &&
          afterSpa.currentHref === '/custom-page' &&
          afterSpa.currentText === '自定义页面' && afterSpa.guideExpanded === 'true' &&
          afterSpa.guidePanelInert === false && afterSpa.groupTextsVisible,
        JSON.stringify(afterSpa),
      )

      // 6.5 无全收起总开关；分组独立开合互不干扰（收一组不动另一组与当前页高亮），列宽恒定
      const widthAt = () => page.evaluate(() => Math.round(document.querySelector('.docs-sidebar-col')?.getBoundingClientRect().width ?? 0))
      const widths: number[] = [await widthAt()]
      const groupBtnSel = (key: string) => `#docs-nav-desktop button.oas-sidenav-group-btn[data-group-key="${key}"]`
      const groupState = (key: string) => page.evaluate((groupKey) => {
        const nav = document.getElementById('docs-nav-desktop')
        const btn = nav?.querySelector(`button.oas-sidenav-group-btn[data-group-key="${groupKey}"]`)
        const panel = btn ? document.getElementById(btn.getAttribute('aria-controls') ?? '') : null
        return {
          expanded: btn?.getAttribute('aria-expanded') ?? '',
          panelH: Math.round(panel?.getBoundingClientRect().height ?? -1),
          inert: panel === null ? null : panel.hasAttribute('inert'),
        }
      }, key)
      // 先归一到两组均展开（若未开则点开）
      const ensureOpen = async (key: string) => {
        const state = await groupState(key)
        if (state.expanded !== 'true') { await page.click(groupBtnSel(key)); await page.waitForTimeout(350) }
      }
      await ensureOpen('__g_0')
      await ensureOpen('__g_1')
      // 收起组 0（含当前页的组），断言组 1 保持展开且高亮由 aria-current 元素自身属性保留（当前页链接随组收起在 inert 内，组 1 不受影响）
      await page.click(groupBtnSel('__g_0'))
      await page.waitForTimeout(350)
      widths.push(await widthAt())
      const onlyG1Open = {
        g0: (await groupState('__g_0')),
        g1: (await groupState('__g_1')),
      }
      // 再收起组 1 → 两组独立全由用户各自控制
      await page.click(groupBtnSel('__g_1'))
      await page.waitForTimeout(350)
      widths.push(await widthAt())
      const bothClosed = await page.evaluate(() => {
        const nav = document.getElementById('docs-nav-desktop')
        const state = (key: string) => {
          const btn = nav?.querySelector(`button.oas-sidenav-group-btn[data-group-key="${key}"]`)
          return btn?.getAttribute('aria-expanded') ?? ''
        }
        const col = document.querySelector('.docs-sidebar-col')
        return {
          g0: state('__g_0'),
          g1: state('__g_1'),
          labelsVisible: [...(nav?.querySelectorAll('.oas-sidenav-group-label') ?? [])].every((el) => el.getBoundingClientRect().height > 0),
          masterButtonExists: document.getElementById('docs-sidebar-collapse') !== null,
          asideOnlyNav: col !== null && col.childElementCount === 1 &&
            col.firstElementChild?.matches('oas-sidenav.docs-sidenav') === true,
          asideBrandPlusNav: col !== null && col.childElementCount === 2 &&
            col.children[0]?.matches('a.docs-brand') === true &&
            col.children[1]?.matches('oas-sidenav.docs-sidenav') === true,
        }
      })
      // 恢复组 1 展开（后续用例走 /custom-page 链接需组 1 内链接可见）
      await ensureOpen('__g_1')
      check(
        `无全收起总开关按钮，侧栏列内子元素符合骨架（${EXPECT_LAYOUT}）`,
        bothClosed.masterButtonExists === false &&
          (SIDEBAR_FIRST ? bothClosed.asideBrandPlusNav === true && bothClosed.asideOnlyNav === false
            : bothClosed.asideOnlyNav === true),
        JSON.stringify(bothClosed),
      )
      check(
        '分组独立开合：收起组 0 不影响组 1 展开，组状态与面板高度/inert 成对同步，组名恒显',
        onlyG1Open.g0.expanded === 'false' && onlyG1Open.g1.expanded === 'true' &&
          onlyG1Open.g0.panelH === 0 && onlyG1Open.g1.panelH > 0 &&
          onlyG1Open.g0.inert === true && onlyG1Open.g1.inert === false &&
          bothClosed.g0 === 'false' && bothClosed.g1 === 'false' && bothClosed.labelsVisible,
        JSON.stringify({ onlyG1Open, bothClosed }),
      )
      const sidebarWidthVar = await page.evaluate(() =>
        parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--docs-sidebar-width')),
      )
      check(
        '分组独立开合中侧栏列宽恒定（等于 --docs-sidebar-width ±1）',
        sidebarWidthVar > 0 && widths.every((width) => Math.abs(width - sidebarWidthVar) <= 1),
        `var=${sidebarWidthVar} widths=${widths.join(',')}`,
      )

      // 6.6 语言切换 zh → en：侧栏分组英文、aria-current 指向 en 路由、可读名称英文
      await page.click('#docs-nav-desktop a.oas-sidenav-link[href="/custom-page"]')
      await page.waitForFunction(() => location.pathname === '/custom-page', { timeout: 10_000 })
      await switchLang(page, 'en')
      await page.waitForFunction(() => location.pathname === '/en/custom-page', { timeout: 10_000 })
      await page.waitForTimeout(600)
      const enSidebar = await page.evaluate(() => {
        const nav = document.getElementById('docs-nav-desktop')
        const texts = [...(nav?.querySelectorAll('.oas-sidenav-group-label') ?? [])].map((el) => el.textContent?.trim())
        const current = nav?.querySelector('a.oas-sidenav-link[aria-current="page"]')
        const groups = [...(nav?.querySelectorAll('button.oas-sidenav-group-btn') ?? [])]
        const ariaLabel = nav?.querySelector('nav.oas-sidenav-nav')?.getAttribute('aria-label') ?? ''
        return {
          texts,
          currentHref: current?.getAttribute('href') ?? '',
          groupCount: groups.length,
          allHaveExpanded: groups.every((btn) => btn.getAttribute('aria-expanded') !== null),
          hostLabel: nav?.getAttribute('label') ?? '',
          ariaLabel,
        }
      })
      check(
        '语言切换后侧栏英文（Guide/Examples）、aria-current 指向 /en/custom-page、可读名称为英文「Site navigation」、分组按钮状态属性齐全',
        enSidebar.texts.includes('Guide') && enSidebar.texts.includes('Examples') &&
          enSidebar.currentHref === '/en/custom-page' &&
          enSidebar.groupCount === 2 && enSidebar.allHaveExpanded &&
          enSidebar.hostLabel === 'Site navigation' && enSidebar.ariaLabel === 'Site navigation',
        JSON.stringify(enSidebar),
      )
      if (SIDEBAR_FIRST) {
        const enBrand = await page.evaluate(() => {
          const brand = document.querySelector('.docs-brand')
          return {
            href: brand?.getAttribute('href') ?? '',
            text: brand?.textContent?.trim() ?? '',
          }
        })
        check(
          'sidebar-first 语言切换后品牌链接同步（href 指向 /en 首页、文案保留）',
          enBrand.href === '/en' && enBrand.text === 'OASPress',
          JSON.stringify(enBrand),
        )
      } else {
        check('topbar 骨架无品牌链接（顶栏标题承担站点名）', (await page.locator('.docs-brand').count()) === 0)
      }

      // 6.7 /ar RTL：dir=rtl、无横向溢出、分组名阿语文案、当前页高亮唯一
      await page.goto('/ar', { waitUntil: 'load', timeout: 20_000 })
      await page.waitForTimeout(900)
      const arNav = await page.evaluate(() => {
        const nav = document.getElementById('docs-nav-desktop')
        return {
          dir: document.documentElement.getAttribute('dir'),
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          currentCount: nav?.querySelectorAll('a.oas-sidenav-link[aria-current="page"]').length ?? -1,
          groupLabel: nav?.querySelector('.oas-sidenav-group-label')?.textContent?.trim() ?? '',
          groupLabels: [...(nav?.querySelectorAll('.oas-sidenav-group-label') ?? [])].map((el) => el.textContent?.trim()),
          exampleLinks: [...(nav?.querySelectorAll('a.oas-sidenav-link') ?? [])]
            .map((a) => new URL(a.getAttribute('href') ?? '', location.origin).pathname),
        }
      })
      check(
        '/ar：dir=rtl、无横向溢出、侧栏 aria-current 至多一项（ar 侧栏与 zh/en 同构不列首页，/ar 无当前项属正常）、分组名为阿语文案（الدليل + أمثلة）、示例组含 /ar/custom-page 且全部侧栏链接带 /ar 前缀',
        arNav.dir === 'rtl' && arNav.overflow === 0 && arNav.currentCount <= 1 &&
          arNav.groupLabel === 'الدليل' &&
          arNav.groupLabels.includes('أمثلة') &&
          arNav.exampleLinks.includes('/ar/custom-page') &&
          arNav.exampleLinks.every((h) => h.startsWith('/ar/')),
        JSON.stringify(arNav),
      )

      // 6.8 移动抽屉（390×844）：汉堡开合 / menu-open 同步 / 分组开合 / 链接点击关闭 / Esc
      const drawerPage = await browser.newPage({ viewport: { width: 390, height: 844 } })
      drawerPage.on('console', (message) => {
        if (message.type() === 'error' || message.type() === 'warning') consoleMessages.push(`drawer ${message.type()}: ${message.text()}`)
      })
      drawerPage.on('pageerror', (error) => consoleMessages.push(`pageerror: ${error.message}`))
      trackBadResponses(drawerPage)
      await drawerPage.goto('/', { waitUntil: 'load', timeout: 20_000 })
      await drawerPage.waitForTimeout(800)
      await drawerPage.click('.docs-topbar [part="menu-button"]')
      await drawerPage.waitForFunction(
        () => document.getElementById('docs-nav-drawer')?.hasAttribute('visible') === true,
        { timeout: 5000 },
      )
      const drawerOpenState = await drawerPage.evaluate(() => {
        const drawerNav = document.querySelector('oas-sidenav[data-docs-nav="drawer"]')
        return {
          menuOpen: document.querySelector('.docs-topbar')?.hasAttribute('menu-open') === true,
          placement: document.getElementById('docs-nav-drawer')?.getAttribute('placement'),
          drawerNavEnhanced: drawerNav?.classList.contains('is-enhanced') ?? false,
          drawerNavGroups: drawerNav?.querySelectorAll('button.oas-sidenav-group-btn').length ?? -1,
        }
      })
      check(
        '移动抽屉打开且顶栏 menu-open 同步，抽屉内 <oas-sidenav> 已升级',
        drawerOpenState.menuOpen && drawerOpenState.placement === 'left' &&
          drawerOpenState.drawerNavEnhanced && drawerOpenState.drawerNavGroups === 2,
        JSON.stringify(drawerOpenState),
      )

      // 抽屉内分组开合（document 范围选择器定位 body 级抽屉里的 oas-sidenav 宿主）
      await drawerPage.click('oas-sidenav[data-docs-nav="drawer"] button.oas-sidenav-group-btn[data-group-key="__g_1"]')
      await drawerPage.waitForTimeout(400)
      const drawerGroup = await drawerPage.evaluate(() => {
        const host = document.querySelector('oas-sidenav[data-docs-nav="drawer"]')
        const btn = host?.querySelector('button.oas-sidenav-group-btn[data-group-key="__g_1"]')
        const panel = btn ? document.getElementById(btn.getAttribute('aria-controls') ?? '') : null
        return {
          expanded: btn?.getAttribute('aria-expanded') ?? '',
          inert: panel === null ? null : panel.hasAttribute('inert'),
        }
      })
      check('抽屉内分组开合', drawerGroup.expanded === 'true' && drawerGroup.inert === false, JSON.stringify(drawerGroup))

      // 真实鼠标点击抽屉内链接 → SPA 换页且抽屉自动关闭、menu-open 移除
      await drawerPage.click('oas-sidenav[data-docs-nav="drawer"] a.oas-sidenav-link[href="/custom-page"]')
      await drawerPage.waitForFunction(
        () => document.getElementById('docs-nav-drawer')?.hasAttribute('visible') === false,
        { timeout: 10_000 },
      )
      await drawerPage.waitForFunction(() => location.pathname === '/custom-page', { timeout: 10_000 })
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

      // 6.9 原始 HTTP HTML 即组件 SSR 输出（不是旧的手写树）
      const rawHtml = await (await fetch(`${baseURL}/guide/authoring`)).text()
      check(
        '原始 HTTP HTML 即 oas-sidenav SSR 输出（含 nav/data-items-sig/data-id-prefix，无 docs-side-* 旧类名）',
        rawHtml.includes('<oas-sidenav') &&
          rawHtml.includes('<nav class="oas-sidenav-nav"') &&
          rawHtml.includes('data-items-sig=') &&
          rawHtml.includes('data-id-prefix="docs-nav-desktop"') &&
          !rawHtml.includes('docs-side-link') &&
          !rawHtml.includes('docs-side-group-btn'),
        `len=${rawHtml.length}`,
      )

      // 6.10 无 JS SSR 完整可用：样式恰 1 份、链接全部可见、字号 14px、无 inert / 无升级类；
      //      真实点击链接走浏览器整页 MPA（独立 context，不污染主 page 的 console 统计）
      const noJsContext = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1280, height: 800 } })
      const noJsErrors: string[] = []
      try {
        const noJsPage = await noJsContext.newPage()
        noJsPage.on('pageerror', (error) => noJsErrors.push(`pageerror: ${error.message}`))
        await noJsPage.goto('/guide/authoring', { waitUntil: 'load', timeout: 20_000 })
        const noJs = await noJsPage.evaluate(() => {
          const nav = document.getElementById('docs-nav-desktop')
          const links = [...(nav?.querySelectorAll('a.oas-sidenav-link') ?? [])]
          return {
            styleTags: document.querySelectorAll('style[data-oas-sidenav-style]').length,
            linkCount: links.length,
            allVisible: links.length > 0 && links.every((el) => el.getBoundingClientRect().height > 0),
            fontSize: links[0] === undefined ? '' : getComputedStyle(links[0]).fontSize,
            inertCount: nav?.querySelectorAll('[inert]').length ?? -1,
            enhanced: nav?.classList.contains('is-enhanced') ?? true,
          }
        })
        check(
          '无 JS SSR：样式恰 1 份、侧栏链接全部可见、字号 14px、无 inert、未升级（无 .is-enhanced）',
          noJs.styleTags === 1 && noJs.linkCount > 0 && noJs.allVisible &&
            noJs.fontSize === '14px' && noJs.inertCount === 0 && noJs.enhanced === false,
          JSON.stringify(noJs),
        )
        await noJsPage.click('#docs-nav-desktop a.oas-sidenav-link[href="/custom-page"]')
        await noJsPage.waitForURL('**/custom-page', { timeout: 15_000 })
        const noJsPath = await noJsPage.evaluate(() => location.pathname)
        check('无 JS 点击侧栏链接走整页 MPA 到 /custom-page', noJsPath === '/custom-page', noJsPath)
        check('无 JS 页无 pageerror', noJsErrors.length === 0, noJsErrors.slice(0, 3).join(' | '))
      } finally {
        await noJsContext.close().catch(() => {})
      }

      /* ── 9. 顶栏切换控件外观（langSwitch / themeSwitch：dropdown / icon）───
         按当前配置的 body[data-lang-switch] / body[data-theme-switch] 分支：
         icon 侧跑真鼠标三态闭环、刷新回填、语言键盘可达与真鼠标跨语言切换；
         dropdown 侧断言文字下拉存在且无图标下拉。 */
      {
        const appearanceCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } })
        try {
          const ap = await appearanceCtx.newPage()
          const apConsole: string[] = []
          const apBadResponses: string[] = []
          ap.on('console', (message) => {
            if (message.type() === 'error' || message.type() === 'warning') apConsole.push(`${message.type()}: ${message.text()}`)
          })
          ap.on('pageerror', (error) => apConsole.push(`pageerror: ${error.message}`))
          trackBadResponses(ap, apBadResponses)
          await ap.goto('/guide/authoring', { waitUntil: 'load', timeout: 20_000 })
          await ap.waitForTimeout(900)
          const modes = await ap.evaluate(() => ({
            lang: document.body.dataset.langSwitch ?? '',
            theme: document.body.dataset.themeSwitch ?? '',
          }))
          check(
            '外观模式标记：body[data-lang-switch] / body[data-theme-switch] 为 dropdown 或 icon',
            (modes.lang === 'dropdown' || modes.lang === 'icon') &&
              (modes.theme === 'dropdown' || modes.theme === 'icon'),
            JSON.stringify(modes),
          )

          const themeState = () =>
            ap.evaluate(() => {
              const dd = document.querySelector('.docs-theme-icon-dropdown')
              const btn = document.querySelector('.docs-theme-icon-trigger')
              // 只判用户实际看见的那个 SVG（声明式双图标方案下按钮内有两个、CSS 控制显隐）
              const visibleSvgs = [...(btn?.querySelectorAll('svg') ?? [])].filter(
                (s) => getComputedStyle(s).display !== 'none' && s.getBoundingClientRect().width > 0,
              )
              const icon = visibleSvgs[0]
              return {
                dark: document.documentElement.classList.contains('dark'),
                value: dd?.getAttribute('value') ?? '',
                stored: localStorage.getItem('oaspress:theme') ?? '',
                icon: btn?.dataset.themeIcon ?? '',
                // 太阳 = 中心圆 r=2.8；月亮 = 实心弯月路径（fill=currentColor stroke=none）
                iconKind: icon?.querySelector('circle[r="2.8"]')
                  ? 'sun'
                  : icon?.querySelector('path[fill="currentColor"]')
                    ? 'moon'
                    : '',
                visibleSvgCount: visibleSvgs.length,
                title: btn?.getAttribute('title') ?? '',
                ariaLabel: btn?.getAttribute('aria-label') ?? '',
              }
            })

          /** 图标外观主题切换：真鼠标打开菜单 → 断言当前勾选项 → 点目标项 → 等菜单关闭。 */
          const pickThemeIcon = async (label: string, expectedCheckedBefore: string) => {
            await ap.click('.docs-theme-icon-trigger')
            await ap.waitForFunction(
              () => document.querySelector('.docs-theme-icon-dropdown')?.hasAttribute('open') === true,
              { timeout: 5000 },
            )
            await ap.waitForTimeout(350)
            const menu = await readThemeIconMenu(ap)
            const checkedLabels = menu ? menu.filter((item) => item.checked).map((item) => item.label) : []
            const checkOk =
              Array.isArray(menu) && menu.length === 3 && checkedLabels.length === 1 &&
              checkedLabels[0] === expectedCheckedBefore
            await ap.getByText(label, { exact: true }).last().click()
            await ap.waitForFunction(
              () => document.querySelector('.docs-theme-icon-dropdown')?.hasAttribute('open') === false,
              { timeout: 5000 },
            )
            await ap.waitForTimeout(300)
            return { checkOk, menu, checkedLabels }
          }

          if (modes.theme === 'icon') {
            const initial = await themeState()
            check(
              'icon 主题外观初始态：value=auto、太阳图标、title=主题模式（跟随系统）、aria-label=主题模式',
              initial.value === 'auto' && initial.icon === 'light' && initial.iconKind === 'sun' &&
                initial.visibleSvgCount === 1 && initial.title === '主题模式 · 跟随系统' &&
                initial.ariaLabel === '主题模式' && initial.stored === '',
              JSON.stringify(initial),
            )

            const stepDark = await pickThemeIcon('深色', '跟随系统')
            const afterDark = await themeState()
            check(
              'icon 主题三态 · 深色：菜单勾选在当前项（跟随系统）；点深色后 html.dark、value、localStorage、月亮图标、title 同步',
              stepDark.checkOk && afterDark.dark === true && afterDark.value === 'dark' &&
                afterDark.stored === 'dark' && afterDark.icon === 'dark' && afterDark.iconKind === 'moon' &&
                afterDark.title === '主题模式 · 深色' && afterDark.ariaLabel === '主题模式' &&
                afterDark.visibleSvgCount === 1,
              JSON.stringify({ stepDark, afterDark }),
            )

            const stepLight = await pickThemeIcon('浅色', '深色')
            const afterLight = await themeState()
            check(
              'icon 主题三态 · 浅色：菜单勾选在深色；点浅色后 html 去 dark、value=light、localStorage=light、太阳图标、title 同步',
              stepLight.checkOk && afterLight.dark === false && afterLight.value === 'light' &&
                afterLight.stored === 'light' && afterLight.icon === 'light' && afterLight.iconKind === 'sun' &&
                afterLight.title === '主题模式 · 浅色',
              JSON.stringify({ stepLight, afterLight }),
            )

            const stepAuto = await pickThemeIcon('跟随系统', '浅色')
            const afterAuto = await themeState()
            check(
              'icon 主题三态 · 跟随系统：菜单勾选在浅色；点跟随系统后保留 auto 入口、value=auto、localStorage=auto、title 同步',
              stepAuto.checkOk && afterAuto.value === 'auto' && afterAuto.stored === 'auto' &&
                afterAuto.dark === false && afterAuto.iconKind === 'sun' &&
                afterAuto.title === '主题模式 · 跟随系统',
              JSON.stringify({ stepAuto, afterAuto }),
            )

            // 再次选深色后整页 reload：客户端启动同步应保持月亮图标 / value=dark / 菜单勾选深色
            await pickThemeIcon('深色', '跟随系统')
            await ap.reload({ waitUntil: 'load' })
            await ap.waitForTimeout(900)
            const reloaded = await themeState()
            await ap.click('.docs-theme-icon-trigger')
            await ap.waitForFunction(
              () => document.querySelector('.docs-theme-icon-dropdown')?.hasAttribute('open') === true,
              { timeout: 5000 },
            )
            await ap.waitForTimeout(350)
            const reloadMenu = await readThemeIconMenu(ap)
            const reloadChecked = reloadMenu ? reloadMenu.filter((item) => item.checked).map((item) => item.label) : []
            await ap.keyboard.press('Escape')
            await ap.waitForFunction(
              () => document.querySelector('.docs-theme-icon-dropdown')?.hasAttribute('open') === false,
              { timeout: 5000 },
            )
            check(
              'icon 主题外观刷新后回填：html.dark、value=dark、月亮图标、菜单勾选深色（构建期缺省 auto 被客户端校正）',
              reloaded.dark === true && reloaded.value === 'dark' && reloaded.stored === 'dark' &&
                reloaded.iconKind === 'moon' && reloaded.visibleSvgCount === 1 &&
                reloadMenu !== null && reloadMenu.length === 3 &&
                reloadChecked.length === 1 && reloadChecked[0] === '深色',
              JSON.stringify({ reloaded, reloadMenu }),
            )
            // 复位为浅色，避免影响后续语言用例的观感
            await pickThemeIcon('浅色', '深色')
          } else {
            const dropdownTheme = await ap.evaluate(() => {
              const select = document.getElementById('docs-theme-select')
              const trigger = select?.shadowRoot?.querySelector('[part="trigger"]')
              return {
                exists: select !== null,
                variant: select?.getAttribute('variant') ?? '',
                options: select?.getAttribute('options') ?? '',
                iconHost: document.querySelector('.docs-theme-icon-dropdown') !== null,
                triggerBg: trigger ? getComputedStyle(trigger).backgroundColor : '',
              }
            })
            check(
              'dropdown 主题外观：存在 #docs-theme-select（variant=borderless、三态选项 auto/light/dark）且无图标下拉',
              dropdownTheme.exists && dropdownTheme.variant === 'borderless' &&
                dropdownTheme.options.includes('auto') && dropdownTheme.options.includes('light') &&
                dropdownTheme.options.includes('dark') && dropdownTheme.iconHost === false,
              JSON.stringify(dropdownTheme),
            )
          }

          if (modes.lang === 'icon') {
            const langState = () =>
              ap.evaluate(() => {
                const dd = document.querySelector('.docs-lang-icon-dropdown')
                const btn = document.querySelector('.docs-lang-icon-trigger')
                return {
                  path: location.pathname,
                  value: dd?.getAttribute('value') ?? '',
                  open: dd?.hasAttribute('open') ?? null,
                  portalCount: document.querySelectorAll('[data-oas-dropdown-portal]').length,
                  svgCount: btn?.querySelectorAll('svg').length ?? 0,
                  label: btn?.getAttribute('aria-label') ?? '',
                  title: btn?.getAttribute('title') ?? '',
                  iconKind: (btn?.querySelectorAll('svg path').length ?? 0) >= 4 ? 'translate' : '',
                }
              })
            const readLangMenu = () =>
              ap.evaluate(() => {
                const hosts = document.querySelectorAll('[data-oas-dropdown-portal]')
                const host = hosts[hosts.length - 1] ?? document.querySelector('.docs-lang-icon-dropdown')?.shadowRoot
                const menu = host?.shadowRoot?.querySelector('oas-menu') ?? host?.querySelector?.('oas-menu')
                if (!menu || !menu.shadowRoot) return null
                return [...menu.shadowRoot.querySelectorAll('[role="menuitemradio"]')].map((el) => ({
                  label: el.querySelector('.label')?.textContent?.trim() ?? el.textContent?.trim() ?? '',
                  checked: el.getAttribute('aria-checked') === 'true',
                }))
              })
            const before = await langState()
            check(
              'icon 语言外观初始态：文A 翻译字形图标、value=root、中文可访问名称（切换语言）、菜单未打开无 portal 残留',
              before.path === '/guide/authoring' && before.value === 'root' && before.open === false &&
                before.svgCount === 1 && before.iconKind === 'translate' &&
                before.label === '切换语言' && before.title === '切换语言' && before.portalCount === 0,
              JSON.stringify(before),
            )

            // 键盘可达：focus 触发器 → Enter 打开菜单（可见菜单项出现）→ Escape 关闭。
            // 先把鼠标移到正文空白处：上一步主题菜单点击后指针停在弹出面板原坐标附近，
            // hover 触发模式下 Escape 收起时面板判入宿主会使静止指针收到 mouseenter，
            // 150ms 后按悬停重新展开；鼠标离开后本用例只验证键盘通道（断言强度不变）。
            await ap.mouse.move(600, 500)
            await ap.focus('.docs-lang-icon-trigger')
            await ap.keyboard.press('Enter')
            await ap.waitForFunction(
              () => document.querySelector('.docs-lang-icon-dropdown')?.hasAttribute('open') === true,
              { timeout: 5000 },
            )
            await ap.waitForTimeout(350)
            const keyboardMenu = await readLangMenu()
            const menuVisible = await ap.evaluate(() => {
              const hosts = document.querySelectorAll('[data-oas-dropdown-portal]')
              const host = hosts[hosts.length - 1]
              const menu = host?.shadowRoot?.querySelector('oas-menu')
              const ul = menu?.shadowRoot?.querySelector('[part="menu"]')
              if (!ul) return null
              const rect = ul.getBoundingClientRect()
              return {
                width: Math.round(rect.width),
                height: Math.round(rect.height),
                visible: getComputedStyle(menu).visibility !== 'hidden',
              }
            })
            await ap.keyboard.press('Escape')
            await ap.waitForFunction(
              () => document.querySelector('.docs-lang-icon-dropdown')?.hasAttribute('open') === false,
              { timeout: 5000 },
            )
            await ap.waitForTimeout(300)
            const afterEsc = await langState()
            check(
              'icon 语言菜单键盘可达：focus + Enter 打开（3 个语言项、当前勾选简体中文、面板可见）→ Escape 关闭、无 portal 残留',
              keyboardMenu !== null && keyboardMenu.length === 3 &&
                keyboardMenu.filter((item) => item.checked).length === 1 &&
                keyboardMenu.find((item) => item.checked)?.label === '简体中文' &&
                menuVisible !== null && menuVisible.visible && menuVisible.width > 0 && menuVisible.height > 0 &&
                afterEsc.open === false && afterEsc.portalCount === 0,
              JSON.stringify({ keyboardMenu, menuVisible, afterEsc }),
            )

            // 真鼠标：点图标 → 点 English → SPA 换到 /en/guide/authoring、弹层关闭、新控件 value=en / 菜单英文
            await ap.click('.docs-lang-icon-trigger')
            await ap.waitForFunction(
              () => document.querySelector('.docs-lang-icon-dropdown')?.hasAttribute('open') === true,
              { timeout: 5000 },
            )
            await ap.getByText('English', { exact: true }).last().click()
            await ap.waitForFunction(() => location.pathname === '/en/guide/authoring', { timeout: 10_000 })
            await ap.waitForTimeout(700)
            const afterEn = await langState()
            await ap.click('.docs-lang-icon-trigger')
            await ap.waitForFunction(
              () => document.querySelector('.docs-lang-icon-dropdown')?.hasAttribute('open') === true,
              { timeout: 5000 },
            )
            await ap.waitForTimeout(350)
            const enMenu = await readLangMenu()
            await ap.keyboard.press('Escape')
            await ap.waitForFunction(
              () => document.querySelector('.docs-lang-icon-dropdown')?.hasAttribute('open') === false,
              { timeout: 5000 },
            )
            check(
              'icon 语言切换（真鼠标 zh → en）：SPA 换页到 /en/guide/authoring、弹层关闭无残留、新控件 value=en、菜单勾选 English、可访问名称英文 Switch language',
              afterEn.path === '/en/guide/authoring' && afterEn.value === 'en' &&
                afterEn.open === false && afterEn.portalCount === 0 && afterEn.svgCount === 1 &&
                afterEn.label === 'Switch language' &&
                enMenu !== null && enMenu.length === 3 &&
                enMenu.filter((item) => item.checked).length === 1 &&
                enMenu.find((item) => item.checked)?.label === 'English',
              JSON.stringify({ afterEn, enMenu }),
            )

            // 再切回中文（同样真鼠标）：菜单英文文案 → 点 简体中文 回 /guide/authoring
            await ap.click('.docs-lang-icon-trigger')
            await ap.waitForFunction(
              () => document.querySelector('.docs-lang-icon-dropdown')?.hasAttribute('open') === true,
              { timeout: 5000 },
            )
            await ap.getByText('简体中文', { exact: true }).last().click()
            await ap.waitForFunction(() => location.pathname === '/guide/authoring', { timeout: 10_000 })
            await ap.waitForTimeout(600)
            const afterZh = await langState()
            check(
              'icon 语言切换（真鼠标 en → zh）：回到 /guide/authoring、新控件 value=root、弹层关闭无残留',
              afterZh.path === '/guide/authoring' && afterZh.value === 'root' &&
                afterZh.open === false && afterZh.portalCount === 0 && afterZh.label === '切换语言',
              JSON.stringify(afterZh),
            )
          } else {
            const dropdownLang = await ap.evaluate(() => {
              const select = document.getElementById('docs-lang-switch')
              const trigger = select?.shadowRoot?.querySelector('[part="trigger"]')
              return {
                exists: select !== null,
                variant: select?.getAttribute('variant') ?? '',
                hasSwitcher: select?.hasAttribute('data-lang-switcher') ?? false,
                hasRoutes: (select?.getAttribute('data-routes') ?? '') !== '',
                iconHost: document.querySelector('.docs-lang-icon-dropdown') !== null,
                triggerVariant: trigger?.getAttribute('variant') ?? '',
              }
            })
            check(
              'dropdown 语言外观：存在 #docs-lang-switch（variant=borderless、带 data-lang-switcher + data-routes）且无图标下拉',
              dropdownLang.exists && dropdownLang.variant === 'borderless' &&
                dropdownLang.hasSwitcher === true && dropdownLang.hasRoutes === true &&
                dropdownLang.iconHost === false,
              JSON.stringify(dropdownLang),
            )
          }

          const apErrors = apConsole.filter((entry) => !entry.includes('Failed to load resource'))
          check('外观专项 console 零告警', apErrors.length === 0, apErrors.slice(0, 3).join(' | '))
          check('外观专项无 >=400 资源响应（Failed to load resource 过滤的补偿追踪）', apBadResponses.length === 0, apBadResponses.slice(0, 3).join(' | '))
        } finally {
          await appearanceCtx.close()
        }
      }

      /* ── 11. 图标下拉箭头指向（arrow-point-at-center）与展开方式（switchTrigger） ───
         icon 外观的 oas-dropdown 恒带 arrow-point-at-center：气泡箭头中心精确指向触发图标
         中心（容差 ≤2px；旧模板默认居中时偏约 69px → 本断言必红）。展开方式按宿主实际
         trigger 属性自适应（不依赖额外环境变量）：'click hover' 走悬停展开 + 点击回声
         吸收 + 移出延时关闭；纯 click 走悬停不展开、点击开合。浅 / 暗各验语言与主题
         两个图标菜单并留高清局部截图。 */
      let iconSwitchHybrid = false
      {
        const trigCtx = await browser.newContext({
          viewport: { width: 1280, height: 900 },
          deviceScaleFactor: 2,
        })
        try {
          const tg = await trigCtx.newPage()
          tg.on('console', (message) => {
            if (message.type() === 'error' || message.type() === 'warning') consoleMessages.push(`trigger ${message.type()}: ${message.text()}`)
          })
          tg.on('pageerror', (error) => consoleMessages.push(`trigger pageerror: ${error.message}`))
          trackBadResponses(tg)
          await tg.goto('/guide/authoring', { waitUntil: 'load', timeout: 20_000 })
          const trigReady = await tg
            .waitForFunction(
              () => {
                const lang = document.querySelector('.docs-lang-icon-dropdown')
                const theme = document.querySelector('.docs-theme-icon-dropdown')
                return (
                  lang !== null && theme !== null &&
                  lang.shadowRoot?.querySelector('.menu-anchor') != null &&
                  theme.shadowRoot?.querySelector('.menu-anchor') != null &&
                  document.querySelector('.docs-lang-icon-trigger') !== null &&
                  document.querySelector('.docs-theme-icon-trigger') !== null
                )
              },
              null,
              { polling: 50, timeout: 10_000 },
            )
            .then(() => true)
            .catch(() => false)
          check('图标下拉专项前置：语言与主题 oas-dropdown 均已升级可交互', trigReady)

          const iconMeta = await tg.evaluate(() => {
            const lang = document.querySelector('.docs-lang-icon-dropdown')
            const theme = document.querySelector('.docs-theme-icon-dropdown')
            return {
              langSwitchMode: document.body.dataset.langSwitch ?? '',
              themeSwitchMode: document.body.dataset.themeSwitch ?? '',
              langTrigger: lang?.getAttribute('trigger') ?? '',
              themeTrigger: theme?.getAttribute('trigger') ?? '',
              langArrowPointAtCenter: lang?.hasAttribute('arrow-point-at-center') ?? false,
              themeArrowPointAtCenter: theme?.hasAttribute('arrow-point-at-center') ?? false,
            }
          })
          iconSwitchHybrid = iconMeta.langTrigger === 'click hover'
          check(
            '图标下拉属性约定：语言与主题下拉恒带 arrow-point-at-center；trigger 属性两侧一致（"click hover" 混合或未设置纯点击）',
            iconMeta.langArrowPointAtCenter === true &&
              iconMeta.themeArrowPointAtCenter === true &&
              iconMeta.langTrigger === iconMeta.themeTrigger &&
              (iconMeta.langTrigger === 'click hover' || iconMeta.langTrigger === ''),
            JSON.stringify(iconMeta),
          )

          const arrowCond = (info: IconArrowInfo) =>
            info.open === true &&
            info.found === true &&
            info.arrowPointAtCenter === true &&
            (info.hasPopperArrow === true || info.arrowPart.includes('arrow')) &&
            typeof info.diff === 'number' &&
            info.diff <= 2

          // —— 浅色 · 语言图标菜单（点击展开）——
          await tg.click('.docs-lang-icon-trigger')
          await waitIconMenuSettled(tg, '.docs-lang-icon-dropdown')
          const langLight = await measureIconArrow(tg, '.docs-lang-icon-dropdown', '.docs-lang-icon-trigger')
          const langLightShot = await captureIconMenuShot(tg, '.docs-lang-icon-dropdown', '.docs-lang-icon-trigger', 'icon-arrow-light-lang.png')
          await tg.keyboard.press('Escape')
          await tg.waitForFunction(
            () =>
              document.querySelector('.docs-lang-icon-dropdown')?.hasAttribute('open') === false &&
              document.querySelectorAll('[data-oas-dropdown-portal]').length === 0,
            null,
            { polling: 50, timeout: 5000 },
          )
          check(
            '图标下拉箭头指向（浅色 · 语言「文A」）：箭头中心与触发图标中心差 ≤2px、弹层已打开',
            arrowCond(langLight),
            JSON.stringify({ measured: langLight, shot: langLightShot }),
          )

          // —— 浅色 · 主题图标菜单（点击展开）——
          await tg.click('.docs-theme-icon-trigger')
          await waitIconMenuSettled(tg, '.docs-theme-icon-dropdown')
          const themeLight = await measureIconArrow(tg, '.docs-theme-icon-dropdown', '.docs-theme-icon-trigger')
          const themeLightShot = await captureIconMenuShot(tg, '.docs-theme-icon-dropdown', '.docs-theme-icon-trigger', 'icon-arrow-light-theme.png')
          await tg.keyboard.press('Escape')
          await tg.waitForFunction(
            () =>
              document.querySelector('.docs-theme-icon-dropdown')?.hasAttribute('open') === false &&
              document.querySelectorAll('[data-oas-dropdown-portal]').length === 0,
            null,
            { polling: 50, timeout: 5000 },
          )
          check(
            '图标下拉箭头指向（浅色 · 主题太阳图标）：箭头中心与触发图标中心差 ≤2px、弹层已打开',
            arrowCond(themeLight),
            JSON.stringify({ measured: themeLight, shot: themeLightShot }),
          )

          // —— 展开方式：按实际 trigger 属性分支 ——
          const langBox = (await tg.locator('.docs-lang-icon-trigger').boundingBox())!
          const tx = langBox.x + langBox.width / 2
          const ty = langBox.y + langBox.height / 2
          await tg.mouse.move(900, 500)
          await tg.waitForFunction(
            () =>
              document.querySelector('.docs-lang-icon-dropdown')?.hasAttribute('open') === false &&
              document.querySelectorAll('[data-oas-dropdown-portal]').length === 0,
            null,
            { polling: 50, timeout: 3000 },
          )

          const langOpenState = () => {
            const dd = document.querySelector('.docs-lang-icon-dropdown')
            return {
              open: dd?.hasAttribute('open') === true,
              portals: document.querySelectorAll('[data-oas-dropdown-portal]').length,
            }
          }

          if (iconSwitchHybrid) {
            // 悬停展开（不点击）
            await tg.mouse.move(tx, ty, { steps: 6 })
            const hoverOpened = await tg
              .waitForFunction(() => document.querySelector('.docs-lang-icon-dropdown')?.hasAttribute('open') === true, null, { polling: 50, timeout: 3000 })
              .then(() => true)
              .catch(() => false)
            check(
              'switchTrigger=hover：鼠标仅悬停触发图标（未点击）→ 内置 hover-delay 后自动展开',
              hoverOpened,
              JSON.stringify({ tx, ty, hoverOpened }),
            )

            // 悬停展开后原地点击：组件吸收点击回声，不反手关闭
            if (hoverOpened) await tg.mouse.click(tx, ty)
            const echoSamples = hoverOpened
              ? await tg.evaluate(async () => {
                  const isOpen = () => document.querySelector('.docs-lang-icon-dropdown')?.hasAttribute('open') === true
                  const samples: boolean[] = []
                  for (let i = 0; i < 3; i += 1) {
                    await new Promise((resolve) => setTimeout(resolve, 50))
                    samples.push(isOpen())
                  }
                  return { samples, stable: samples.length === 3 && samples.every(Boolean) }
                })
              : { samples: [], stable: false }
            check(
              'switchTrigger=hover：悬停展开后原地点击吸收回声，连续 3 次采样（50ms 间隔）保持打开',
              echoSamples.stable === true,
              JSON.stringify(echoSamples),
            )

            // 鼠标移入弹层面板：悬停区域 = 触发区 + 面板，跨 8px 间隙不闪关（等过 hover-hide-delay 仍打开）
            const langMenuBox = await tg.evaluate(() => {
              const menu = [...document.querySelectorAll('[data-oas-dropdown-portal]')]
                .map((host) => host.shadowRoot?.querySelector('oas-menu') ?? null)
                .find((el) => el !== null)
              const ul = menu?.shadowRoot?.querySelector('[part="menu"]')
              if (!ul) return null
              const r = ul.getBoundingClientRect()
              return { x: r.x, y: r.y, width: r.width, height: r.height }
            })
            let panelHoverKept = false
            if (langMenuBox) {
              await tg.mouse.move(langMenuBox.x + langMenuBox.width / 2, langMenuBox.y + Math.min(langMenuBox.height / 2, 24), { steps: 4 })
              panelHoverKept = await tg.evaluate(async () => {
                await new Promise((resolve) => setTimeout(resolve, 260))
                return document.querySelector('.docs-lang-icon-dropdown')?.hasAttribute('open') === true
              })
            }
            check(
              'switchTrigger=hover：鼠标移入弹层面板保持展开（等过 hover-hide-delay 仍打开）',
              panelHoverKept,
              JSON.stringify({ langMenuBox, panelHoverKept }),
            )

            // 鼠标停在面板内按 Escape 关闭：指针保持静止（不移动鼠标）不得被 hover-hide-delay 重新触发打开
            await tg.keyboard.press('Escape')
            const escClosed = await tg
              .waitForFunction(
                () => document.querySelector('.docs-lang-icon-dropdown')?.hasAttribute('open') === false,
                null,
                { polling: 50, timeout: 3000 },
              )
              .then(() => true)
              .catch(() => false)
            const escStillClosed = await tg.evaluate(async () => {
              await new Promise((resolve) => setTimeout(resolve, 200))
              const samples: Array<{ open: boolean; portals: number }> = []
              for (let i = 0; i < 4; i += 1) {
                const dd = document.querySelector('.docs-lang-icon-dropdown')
                samples.push({
                  open: dd?.hasAttribute('open') === true,
                  portals: document.querySelectorAll('[data-oas-dropdown-portal]').length,
                })
                if (i < 3) await new Promise((resolve) => setTimeout(resolve, 100))
              }
              return {
                samples,
                stableClosed: samples.length === 4 && samples.every((s) => s.open === false && s.portals === 0),
              }
            })
            check(
              'switchTrigger=hover：鼠标停在面板内按 Escape 关闭后指针不动，跨 hover-delay 保持关闭不重开',
              escClosed === true && escStillClosed.stableClosed === true,
              JSON.stringify({ escClosed, ...escStillClosed }),
            )

            // 移到远处空白：按 hover-hide-delay 延时自动关闭、portal 无残留
            await tg.mouse.move(900, 500, { steps: 4 })
            const autoClosed = await tg
              .waitForFunction(
                () => {
                  const dd = document.querySelector('.docs-lang-icon-dropdown')
                  return dd?.hasAttribute('open') === false && document.querySelectorAll('[data-oas-dropdown-portal]').length === 0
                },
                null,
                { polling: 50, timeout: 3000 },
              )
              .then(() => true)
              .catch(() => false)
            check(
              'switchTrigger=hover：鼠标移出触发区与面板到远处空白 → 按延时自动关闭、portal 无残留',
              autoClosed,
              JSON.stringify({ autoClosed }),
            )

            // 再悬停一次验证可重复展开，随后移出自动关闭（不点语言菜单项，避免跳转干扰后续）
            await tg.mouse.move(tx, ty, { steps: 6 })
            const reopen = await tg
              .waitForFunction(() => document.querySelector('.docs-lang-icon-dropdown')?.hasAttribute('open') === true, null, { polling: 50, timeout: 3000 })
              .then(() => true)
              .catch(() => false)
            let reclose = false
            if (reopen) {
              await tg.mouse.move(900, 500, { steps: 4 })
              reclose = await tg
                .waitForFunction(
                  () => {
                    const dd = document.querySelector('.docs-lang-icon-dropdown')
                    return dd?.hasAttribute('open') === false && document.querySelectorAll('[data-oas-dropdown-portal]').length === 0
                  },
                  null,
                  { polling: 50, timeout: 3000 },
                )
                .then(() => true)
                .catch(() => false)
            }
            check(
              'switchTrigger=hover：再次悬停可重复展开，移出后自动关闭',
              reopen && reclose,
              JSON.stringify({ reopen, reclose }),
            )
            const finalState = await tg.evaluate(langOpenState)
            check('switchTrigger=hover：专项收尾状态干净（菜单关闭无 portal 残留）', finalState.open === false && finalState.portals === 0, JSON.stringify(finalState))
          } else {
            // 纯 click：悬停不展开（两次采样间隔 220ms 均 closed，总停留远超 hover-delay）
            await tg.mouse.move(tx, ty, { steps: 6 })
            const hoverStay = await tg.evaluate(async () => {
              const isOpen = () => document.querySelector('.docs-lang-icon-dropdown')?.hasAttribute('open') === true
              await new Promise((resolve) => setTimeout(resolve, 220))
              const first = isOpen()
              await new Promise((resolve) => setTimeout(resolve, 220))
              const second = isOpen()
              return { first, second, stayedClosed: !first && !second }
            })
            check(
              'switchTrigger=click：鼠标悬停触发图标超过 hover-delay（两次采样间隔 220ms）不展开',
              hoverStay.stayedClosed === true && iconMeta.langTrigger === '',
              JSON.stringify({ hoverStay, triggerAttr: iconMeta.langTrigger }),
            )
            // 点击展开 → 再点击一次关闭
            await tg.mouse.click(tx, ty)
            const clickOpened = await tg
              .waitForFunction(() => document.querySelector('.docs-lang-icon-dropdown')?.hasAttribute('open') === true, null, { polling: 50, timeout: 3000 })
              .then(() => true)
              .catch(() => false)
            await tg.mouse.click(tx, ty)
            const clickClosed = clickOpened
              ? await tg
                  .waitForFunction(
                    () => {
                      const dd = document.querySelector('.docs-lang-icon-dropdown')
                      return dd?.hasAttribute('open') === false && document.querySelectorAll('[data-oas-dropdown-portal]').length === 0
                    },
                    null,
                    { polling: 50, timeout: 3000 },
                  )
                  .then(() => true)
                  .catch(() => false)
              : false
            check(
              'switchTrigger=click：点击图标展开，再点击一次关闭（纯点击开合）',
              clickOpened && clickClosed,
              JSON.stringify({ clickOpened, clickClosed }),
            )
          }

          // —— 暗色复测：重新加载后 html.dark 生效，语言 / 主题图标菜单箭头同样指向触发图标中心 ——
          await tg.mouse.move(900, 500)
          await tg.evaluate(() => localStorage.setItem('oaspress:theme', 'dark'))
          await tg.reload({ waitUntil: 'load', timeout: 20_000 })
          const darkReady = await tg
            .waitForFunction(
              () =>
                document.documentElement.classList.contains('dark') &&
                document.querySelector('.docs-lang-icon-dropdown')?.shadowRoot?.querySelector('.menu-anchor') != null &&
                document.querySelector('.docs-lang-icon-dropdown')?.hasAttribute('open') === false,
              null,
              { polling: 50, timeout: 10_000 },
            )
            .then(() => true)
            .catch(() => false)
          check('图标下拉暗色复测前置：html.dark 生效、下拉已升级且初始关闭', darkReady, JSON.stringify({ darkReady }))
          if (darkReady) {
            await tg.click('.docs-lang-icon-trigger')
            await waitIconMenuSettled(tg, '.docs-lang-icon-dropdown')
            const langDark = await measureIconArrow(tg, '.docs-lang-icon-dropdown', '.docs-lang-icon-trigger')
            const langDarkShot = await captureIconMenuShot(tg, '.docs-lang-icon-dropdown', '.docs-lang-icon-trigger', 'icon-arrow-dark-lang.png')
            await tg.keyboard.press('Escape')
            await tg.waitForFunction(
              () =>
                document.querySelector('.docs-lang-icon-dropdown')?.hasAttribute('open') === false &&
                document.querySelectorAll('[data-oas-dropdown-portal]').length === 0,
              null,
              { polling: 50, timeout: 5000 },
            )
            check(
              '图标下拉箭头指向（暗色 · 语言「文A」）：箭头中心与触发图标中心差 ≤2px、弹层已打开',
              arrowCond(langDark),
              JSON.stringify({ measured: langDark, shot: langDarkShot }),
            )

            await tg.click('.docs-theme-icon-trigger')
            await waitIconMenuSettled(tg, '.docs-theme-icon-dropdown')
            const themeDark = await measureIconArrow(tg, '.docs-theme-icon-dropdown', '.docs-theme-icon-trigger')
            const themeDarkShot = await captureIconMenuShot(tg, '.docs-theme-icon-dropdown', '.docs-theme-icon-trigger', 'icon-arrow-dark-theme.png')
            await tg.keyboard.press('Escape')
            await tg.waitForFunction(
              () =>
                document.querySelector('.docs-theme-icon-dropdown')?.hasAttribute('open') === false &&
                document.querySelectorAll('[data-oas-dropdown-portal]').length === 0,
              null,
              { polling: 50, timeout: 5000 },
            )
            check(
              '图标下拉箭头指向（暗色 · 主题月亮图标）：箭头中心与触发图标中心差 ≤2px、弹层已打开',
              arrowCond(themeDark),
              JSON.stringify({ measured: themeDark, shot: themeDarkShot }),
            )
          }
        } finally {
          await trigCtx.close()
        }
      }

      /* ── 12. 图标下拉触屏 tap 降级（pointer: coarse，390×844 移动仿真） ──────────
         switchTrigger: 'hover' 在触屏（pointer: coarse）下组件自动停用悬停通道、改 tap
         切换开合：tap 一次打开，再 tap 一次关闭（不因 tap 合成 mouseenter/click 双事件
         反手关死）。配置为纯 click 时无悬停通道，本项不适用，按跳过记录。 */
      if (!iconSwitchHybrid) {
        check('触屏 tap 降级：当前配置 switchTrigger=click（无悬停通道），本项不适用（跳过）', true, 'switchTrigger=click 跳过')
      } else {
        const touchCtx = await browser.newContext({
          viewport: { width: 390, height: 844 },
          hasTouch: true,
          isMobile: true,
        })
        try {
          const tpTouch = await touchCtx.newPage()
          tpTouch.on('console', (message) => {
            if (message.type() === 'error' || message.type() === 'warning') consoleMessages.push(`touch ${message.type()}: ${message.text()}`)
          })
          tpTouch.on('pageerror', (error) => consoleMessages.push(`touch pageerror: ${error.message}`))
          trackBadResponses(tpTouch)
          await tpTouch.goto('/guide/authoring', { waitUntil: 'load', timeout: 20_000 })
          const touchReady = await tpTouch
            .waitForFunction(
              () =>
                document.querySelector('.docs-lang-icon-dropdown')?.shadowRoot?.querySelector('.menu-anchor') != null &&
                document.querySelector('.docs-lang-icon-trigger') !== null,
              null,
              { polling: 50, timeout: 10_000 },
            )
            .then(() => true)
            .catch(() => false)
          const coarse = await tpTouch.evaluate(() => matchMedia('(pointer: coarse)').matches)
          check(
            '触屏仿真有效：matchMedia(pointer: coarse) === true（防仿真失效假绿）',
            touchReady && coarse === true,
            JSON.stringify({ touchReady, coarse }),
          )
          const touchBox = await tpTouch.evaluate(() => {
            const btn = document.querySelector('.docs-lang-icon-trigger')
            if (!btn) return null
            const r = btn.getBoundingClientRect()
            const cx = r.left + r.width / 2
            const cy = r.top + r.height / 2
            const hit = document.elementFromPoint(cx, cy)
            return {
              cx,
              cy,
              width: r.width,
              height: r.height,
              visible: r.width > 0 && r.height > 0,
              hitSelf: hit === btn || (hit !== null && btn.contains(hit)),
            }
          })
          check(
            '移动端 390px 视口：语言图标触发器可见且可点中（顶栏未隐藏图标切换器）',
            touchBox !== null && touchBox.visible && touchBox.hitSelf,
            JSON.stringify(touchBox),
          )
          if (touchBox && touchBox.visible && touchBox.hitSelf) {
            await tpTouch.touchscreen.tap(touchBox.cx, touchBox.cy)
            const openAfterTap = await tpTouch
              .waitForFunction(() => document.querySelector('.docs-lang-icon-dropdown')?.hasAttribute('open') === true, null, { polling: 50, timeout: 3000 })
              .then(() => true)
              .catch(() => false)
            await tpTouch.touchscreen.tap(touchBox.cx, touchBox.cy)
            const closedAfterTap = openAfterTap
              ? await tpTouch
                  .waitForFunction(
                    () => {
                      const dd = document.querySelector('.docs-lang-icon-dropdown')
                      return dd?.hasAttribute('open') === false && document.querySelectorAll('[data-oas-dropdown-portal]').length === 0
                    },
                    null,
                    { polling: 50, timeout: 3000 },
                  )
                  .then(() => true)
                  .catch(() => false)
              : false
            check(
              '触屏 tap 降级：tap 一次打开菜单（悬停通道停用），再 tap 一次关闭（不反手关死）',
              openAfterTap && closedAfterTap,
              JSON.stringify({ openAfterTap, closedAfterTap }),
            )
          } else {
            check('触屏 tap 降级：语言图标在 390px 视口不可点，未能执行', false, JSON.stringify(touchBox))
          }
        } finally {
          await touchCtx.close()
        }
      }

      const realErrors = consoleMessages.filter((entry) => !entry.includes('Failed to load resource'))
      check('console 零告警', realErrors.length === 0, realErrors.slice(0, 3).join(' | '))
      check('全程无 >=400 资源响应（Failed to load resource 过滤的补偿追踪，懒 chunk 404 不静默）', badResponses.length === 0, badResponses.slice(0, 3).join(' | '))
    } catch (error) {
      check('流程完成', false, error instanceof Error ? error.message.split('\n')[0] : String(error))
    }
  })
})
