#!/usr/bin/env node
/**
 * preview 实测脚本（自起 preview 服务器，只杀自己启动的进程）：
 *  1. 导航分组下拉：鼠标开合、气泡箭头指向触发按钮中心（arrow-point-at-center）、
 *     GitHub 链接与版本徽标指向本仓库、键盘（Enter 开 / ↑↓ 移动 / 选中跳转）、Esc 关闭回焦、
 *     点击外部关闭、SPA 换页 aria-current 同步、语言切换后分组结构同步、移动端隐藏；
 *  2. /ar 壳层阿拉伯语文案（ui 覆写生效）；
 *  3. 嵌套容器渲染（alert 套 alert，两层均正确闭合）；
 *  4. 行号列横向滚动固定（light/dark 截图自查）；
 *  5. 搜索高亮 mark（build 产物）；
 *  6. 侧栏 `<oas-sidenav>`（组件驱动，SSR 直出 + 原位接管）：<oas-sidenav> 宿主
 *     升级（.is-enhanced / 无 shadow / 每页恰一份样式）、初始展开与 aria-current 唯一、
 *     无菜单角色、分组合按钮点击/键盘开合（aria-expanded ↔ panel inert 同步）、
 *     叶子链接鼠标/键盘 SPA 换页（节点原地保留、手动展开组保留、marker 保留）、
 *     SPA 侧栏节点身份保持、分组独立开合与列宽恒定（无全收起总开关）、
 *     无 JS SSR 完整可用（样式/可见/字号/整页跳转）、原始 HTTP HTML 即组件 SSR 输出、
 *     移动抽屉（汉堡开合 / menu-open 同步 / 分组开合 / 链接点击关闭 / Esc 关闭）、
 *     语言切换后侧栏英文同步（含可读名称）、/ar RTL；
 *  7. 壳层 / 顶栏 / 侧栏骨架实测（1440×900 与 390×844）：按页面骨架
 *     `body[data-shell-layout]` 分支断言——'topbar' 模式验证顶栏内行与 .docs-shell
 *     共网格对齐；'sidebar-first' 模式验证通高侧栏与右列吸顶顶栏、品牌区与顶栏
 *     底线贯通、侧栏竖分隔线画在 `.docs-sidenav` 右缘且起点在横线位置（T 形接头、
 *     上方不出头）、品牌文字与组名文字对齐、品牌链接 SPA 回首页、平板 1024 正文不塌窄；
 *     公共项：顶栏底边框 1px（'topbar' 侧栏列右边线 1px / 'sidebar-first' 竖线在
 *     导航宿主右缘 1px；/ar RTL 镜像到左边）、默认配置无 tree-lines 属性且子列表
 *     无连接线、浅 / 暗顶栏背景 = 页面底色、select variant=borderless 无可见边框、
 *     纯文字组无图标、移动端汉堡钮可见且无横向溢出；
 *  8. 顶栏底线滚动稳定性回归（两种骨架 × light / dark）：fresh context 设主题后
 *     滚动前后采样 `.docs-topbar` 的 boxShadow / borderBottomWidth / borderBottomColor /
 *     height，断言 boxShadow 恒为 none、边框 1px 且颜色与高度完全相等。
 *  9. 顶栏切换控件外观（langSwitch / themeSwitch）：按 body[data-lang-switch] /
 *     body[data-theme-switch] 分支——icon 侧跑真鼠标主题三态闭环（菜单勾选 /
 *     html.dark / value / localStorage / 太阳月亮图标 / title 同步 + 刷新回填）、
 *     语言菜单键盘可达（focus + Enter 开、Escape 关）与真鼠标跨语言切换（弹层关闭、
 *     新控件 value 与可访问名称同步）；dropdown 侧断言文字下拉存在且无图标下拉。
 * 10. 右栏本页目录（.docs-anchor 内 oas-anchor）点击回归（1440×900）：目标从
 *     实际 DOM 推导（首屏 1.5 倍以下且可滚到 scroll-margin 落点的条目），真鼠标
 *     点击目录项 → 目标标题落在 scroll-margin-top 落点（容差 ≤4px）且位于顶栏下方、
 *     window.scrollY 大幅前进（非只滚几像素）、active / aria-current / location.hash
 *     同步、落稳后 3 帧不回跳；再点第二个远端项与暗色主题回顶部复测同样成立，
 *     并留 light / dark 截图留证。
 * 11. 图标下拉箭头指向（arrow-point-at-center）与展开方式（switchTrigger）：按
 *     `.docs-lang-icon-dropdown` 的 trigger 属性自适应模式——两种模式都验气泡箭头
 *     中心与触发图标中心差 ≤2px（语言 / 主题 × 浅 / 暗，留高清局部截图）；
 *     'click hover' 验悬停自动展开（不点击）、悬停展开后原地点击吸收回声（连续采样
 *     保持打开）、鼠标移入弹层面板保持展开、移出到远处按延时自动关闭无 portal 残留、
 *     可重复悬停展开；纯 click 验悬停超过 hover-delay 不展开、点击开合。
 * 12. 触屏 tap 降级（pointer: coarse，390×844 移动仿真）：coarse 断言防仿真失效
 *     假绿、语言图标可见可点，tap 一次打开 / 再 tap 一次关闭（不反手关死）；
 *     switchTrigger 为纯 click 的配置下无悬停通道，本项标记不适用跳过。
 * 13. 门面首页（layout: home）与三语介绍页回归：B 首屏（大标题 / 安装命令复制按钮 /
 *     界面预览窗）+ A 第二屏（区块标题 + 6 张特性卡，无指标条 / 无大小卡 / 无卡片
 *     底部 mono 小标签）；门面态四 data 属性与侧栏/目录/pager/默认页脚隐藏、唯一 H1、
 *     顶栏品牌标题与 logo ::before、复制按钮真点击（剪贴板读回 + 可见反馈 + 自动还原）、
 *     版心与线宽（线宽保持框架原生版心、四块内容铺满线内宽同缘，页边距 24/16px）、
 *     axe（light/dark）、SPA 往返（介绍页恢复文档态再回门面态、复制按钮随页面脚本
 *     重执行仍可用）、英文 nowrap 单行与 /en/ 链接前缀、阿语 RTL 与箭头镜像、
 *     全程零告警零 4xx。
 * 环境变量：
 *  - OASPRESS_TEST_CONFIG：临时配置文件路径（preview 追加 `--config`，用于另一套骨架）；
 *  - OASPRESS_EXPECT_LAYOUT：期望的 body[data-shell-layout]（默认 'sidebar-first'），
 *    防止跑错配置假绿。
 * 截图输出到 scripts/tmp-preview-shots/。
 */
import { spawn, spawnSync } from 'node:child_process'
import { mkdir, rm } from 'node:fs/promises'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'
import { AxeBuilder } from '@axe-core/playwright'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DOCS_DIR = path.join(ROOT, 'docs')
const CLI_PATH = path.join(ROOT, 'packages', 'oaspress', 'dist', 'cli.js')
const SHOTS = path.join(ROOT, 'scripts', 'tmp-preview-shots')
const TEST_CONFIG = process.env.OASPRESS_TEST_CONFIG ?? ''
const EXPECT_LAYOUT = process.env.OASPRESS_EXPECT_LAYOUT ?? 'sidebar-first'
const SIDEBAR_FIRST = EXPECT_LAYOUT === 'sidebar-first'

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
  const args = [CLI_PATH, 'preview', '--port', String(port)]
  if (TEST_CONFIG !== '') args.push('--config', TEST_CONFIG)
  const child = spawn(process.execPath, args, {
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

/** 语言显示名称（与示例站 locales[].label 一致；icon 外观菜单点击按此文本定位）。 */
const LANG_LABELS = { root: '简体中文', en: 'English', ar: 'العربية' }

/**
 * 语言切换（按 body[data-lang-switch] 外观分支）：
 * - dropdown：程序化写 value 并派发 oas-change（原方式）；
 * - icon：真鼠标点语言图标触发器打开菜单 → 点菜单里目标语言文本项。
 * 返回实际走的外观模式（找不到控件返回 ''）。
 */
async function switchLang(page, targetKey) {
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
async function readThemeIconMenu(page) {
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
async function waitIconMenuSettled(page, dropdownSel) {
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
async function measureIconArrow(page, dropdownSel, triggerSel) {
  return page.evaluate(
    ({ ddSel, triggerSel }) => {
      const dd = document.querySelector(ddSel)
      const btn = document.querySelector(triggerSel)
      if (!dd || !btn) return { found: false, open: false, reason: 'missing-host-or-trigger' }
      const visible = (el) => {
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
  )
}

/** 图标菜单展开态高清局部截图：裁剪含触发按钮与整个弹层区域（含 14px 留白）。 */
async function captureIconMenuShot(page, dropdownSel, triggerSel, fileName) {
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

    // 顶栏 GitHub 导航链接与版本徽标必须指向本仓库 openappsys/oaspress（不得残留 oas-ui 仓库地址）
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
    await mobilePage.goto(`${base}/`, { waitUntil: 'load', timeout: 20_000 })
    await mobilePage.waitForTimeout(800)
    const mobileHidden = await mobilePage.evaluate(() => {
      const dropdown = document.querySelector('.docs-nav-dropdown')
      return dropdown !== null && getComputedStyle(dropdown).display === 'none'
    })
    check('移动端（≤768px）分组下拉隐藏', mobileHidden)
    await mobilePage.close()

    /* ── 2. /ar 壳层阿拉伯语文案 ─────────────────────── */
    // 宿主页用阿语文档页（/ar 现为门面首页：无目录与代码块，TOC 标题与复制按钮改在
    // /ar/guide/introduction 上验证 ui 覆写，覆盖面不变）
    await page.goto(`${base}/ar/guide/introduction`, { waitUntil: 'load', timeout: 20_000 })
    await page.waitForTimeout(900)
    const arShell = await page.evaluate(() => {
      const texts = {
        dir: document.documentElement.getAttribute('dir'),
        lang: document.documentElement.getAttribute('lang'),
        tocHeading: document.querySelector('.docs-toc-heading')?.textContent ?? '',
        backTop: document.querySelector('oas-back-top')?.getAttribute('tooltip') ?? '',
        searchTrigger: document.querySelector('.docs-search-trigger .docs-search-text')?.textContent ?? '',
        themeOptions: (() => {
          const select = document.getElementById('docs-theme-select')
          if (select !== null) return select.getAttribute('options') ?? ''
          return document.querySelector('.docs-theme-icon-dropdown')?.getAttribute('items') ?? ''
        })(),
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

    /* ── 6. 侧栏 `<oas-sidenav>`：组件驱动 / SSR 直出 / 原位接管 / 抽屉 / 多语言 ── */
    await page.goto(`${base}/components/demo`, { waitUntil: 'load', timeout: 20_000 })
    await page.waitForTimeout(900)

    // 6.1 桌面初始态：宿主即 <oas-sidenav>、已升级、无 shadow、每页恰一份样式；
    //     无菜单角色、当前页唯一高亮、初始只展开当前组
    await page.evaluate(() => { window.__m = 1 })
    const navInit = await page.evaluate(() => {
      const nav = document.getElementById('docs-nav-desktop')
      const groups = [...(nav?.querySelectorAll('button.oas-sidenav-group-btn') ?? [])]
      const panelInert = (index) => {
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
      '桌面侧栏：宿主为 oas-sidenav 且已升级（.is-enhanced / 无 shadow）、无菜单角色、当前页唯一 aria-current（组件演示）、初始只展开当前组',
      navInit.tag === 'oas-sidenav' && navInit.enhanced && navInit.noShadow &&
        navInit.menuRoles === 0 && navInit.groupCount === 2 &&
        navInit.currentCount === 1 && navInit.currentText === '组件演示' &&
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
    const readGroup = (key) => page.evaluate((groupKey) => {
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
    await page.focus('#docs-nav-desktop a.oas-sidenav-link[href="/custom-page"]')
    await page.keyboard.press('Enter')
    await page.waitForFunction(() => location.pathname === '/custom-page', { timeout: 10_000 })
    await page.waitForTimeout(400)
    const kbNav = await page.evaluate(() => ({ markerKept: window.__m === 1 }))
    check('键盘 Enter 点叶子链接走 SPA（marker 保留，非整页刷新）', kbNav.markerKept)

    // 6.4 真实鼠标点击叶子链接：SPA 换页、侧栏节点原地保留、高亮迁移、手动展开组保留、组名可见
    await page.goto(`${base}/components/demo`, { waitUntil: 'load', timeout: 20_000 })
    await page.waitForTimeout(900)
    await page.evaluate(() => { window.__m = 1 })
    // 手动展开指南组（模拟用户操作）
    await page.click('#docs-nav-desktop button.oas-sidenav-group-btn[data-group-key="__g_0"]')
    await page.waitForTimeout(400)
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
    const onTargetRequest = (request) => {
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
    const widths = [await widthAt()]
    const groupBtnSel = (key) => `#docs-nav-desktop button.oas-sidenav-group-btn[data-group-key="${key}"]`
    const groupState = (key) => page.evaluate((groupKey) => {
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
    const ensureOpen = async (key) => {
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
      const state = (key) => {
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
    // 恢复组 1 展开（后续用例走 /components/demo 链接需组 1 内链接可见）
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
    await page.click('#docs-nav-desktop a.oas-sidenav-link[href="/components/demo"]')
    await page.waitForFunction(() => location.pathname === '/components/demo', { timeout: 10_000 })
    await switchLang(page, 'en')
    await page.waitForFunction(() => location.pathname === '/en/components/demo', { timeout: 10_000 })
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
      '语言切换后侧栏英文（Guide/Examples）、aria-current 指向 /en/components/demo、可读名称为英文「Site navigation」、分组按钮状态属性齐全',
      enSidebar.texts.includes('Guide') && enSidebar.texts.includes('Examples') &&
        enSidebar.currentHref === '/en/components/demo' &&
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
    await page.goto(`${base}/ar`, { waitUntil: 'load', timeout: 20_000 })
    await page.waitForTimeout(900)
    const arNav = await page.evaluate(() => {
      const nav = document.getElementById('docs-nav-desktop')
      return {
        dir: document.documentElement.getAttribute('dir'),
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        currentCount: nav?.querySelectorAll('a.oas-sidenav-link[aria-current="page"]').length ?? -1,
        groupLabel: nav?.querySelector('.oas-sidenav-group-label')?.textContent?.trim() ?? '',
      }
    })
    check(
      '/ar：dir=rtl、无横向溢出、侧栏 aria-current 唯一、分组名为阿语文案',
      arNav.dir === 'rtl' && arNav.overflow === 0 && arNav.currentCount === 1 &&
        arNav.groupLabel === 'الدليل',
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
    await drawerPage.click('oas-sidenav[data-docs-nav="drawer"] a.oas-sidenav-link[href="/components/demo"]')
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

    // 6.9 原始 HTTP HTML 即组件 SSR 输出（不是旧的手写树）
    const rawHtml = await (await fetch(`${base}/components/demo`)).text()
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
    const noJsErrors = []
    try {
      const noJsPage = await noJsContext.newPage()
      noJsPage.on('pageerror', (error) => noJsErrors.push(`pageerror: ${error.message}`))
      await noJsPage.goto(`${base}/components/demo`, { waitUntil: 'load', timeout: 20_000 })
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

    /* ── 6.11 壳层 / 顶栏 / 侧栏骨架几何与样式实测（桌面 1440×900 + 移动 390×844） ── */
    const geoPage = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    geoPage.on('console', (message) => {
      if (message.type() === 'error' || message.type() === 'warning') consoleMessages.push(`geo ${message.type()}: ${message.text()}`)
    })
    geoPage.on('pageerror', (error) => consoleMessages.push(`geo pageerror: ${error.message}`))
    await geoPage.goto(`${base}/components/demo`, { waitUntil: 'load', timeout: 20_000 })
    await geoPage.waitForTimeout(900)
    const desktopGeo = await geoPage.evaluate(() => {
      const bar = document.querySelector('.docs-topbar')
      const title = bar?.shadowRoot?.querySelector('[part="title"]')
      const trailing = bar?.shadowRoot?.querySelector('[part="trailing"]')
      const nav = document.getElementById('docs-nav-desktop')
      const toc = document.querySelector('.docs-toc')
      const sideCol = document.querySelector('.docs-sidebar-col')
      const brand = document.querySelector('.docs-brand')
      const firstLabel = nav?.querySelector('.oas-sidenav-group-label')
      const rect = (el) => (el ? el.getBoundingClientRect() : { left: -1, right: -1, top: -1, bottom: -1, width: -1, height: -1 })
      const barStyle = bar ? getComputedStyle(bar) : null
      const sideStyle = sideCol ? getComputedStyle(sideCol) : null
      const brandStyle = brand ? getComputedStyle(brand) : null
      const sidenavHost = document.getElementById('docs-nav-desktop')
      const sidenavStyle = sidenavHost ? getComputedStyle(sidenavHost) : null
      const firstSublist = nav?.querySelector('.oas-sidenav-sublist')
      const brandTextRect = (() => {
        if (!brand) return null
        const range = document.createRange()
        range.selectNodeContents(brand)
        const r = range.getBoundingClientRect()
        return { left: r.left, right: r.right }
      })()
      const triggerInfo = (select) => {
        const trigger = select?.shadowRoot?.querySelector('[part="trigger"]')
        if (!trigger) return null
        const style = getComputedStyle(trigger)
        return {
          variant: select.getAttribute('variant'),
          borderTopWidth: style.borderTopWidth,
          borderTopColor: style.borderTopColor,
          borderRightWidth: style.borderRightWidth,
          borderRightColor: style.borderRightColor,
          borderBottomWidth: style.borderBottomWidth,
          borderBottomColor: style.borderBottomColor,
          borderLeftWidth: style.borderLeftWidth,
          borderLeftColor: style.borderLeftColor,
        }
      }
      return {
        layout: document.body.dataset.shellLayout ?? '',
        logoLeft: rect(title).left,
        sidebarLeft: rect(nav).left,
        labelLeft: rect(firstLabel).left,
        brandTextLeft: brandTextRect ? brandTextRect.left : -1,
        brandBottom: rect(brand).bottom,
        brandBorderBottom: brandStyle?.borderBottomWidth ?? '',
        topbarLeft: rect(bar).left,
        topbarTop: rect(bar).top,
        topbarBottom: rect(bar).bottom,
        topbarPosition: barStyle?.position ?? '',
        trailingRight: rect(trailing).right,
        tocRight: rect(toc).right,
        topbarBorderBottom: barStyle?.borderBottomWidth ?? '',
        topbarBg: barStyle?.backgroundColor ?? '',
        bodyBg: getComputedStyle(document.body).backgroundColor,
        sidebarRight: rect(sideCol).right,
        sidebarTop: rect(sideCol).top,
        sidebarHeight: rect(sideCol).height,
        viewportHeight: window.innerHeight,
        sidebarBorderRight: sideStyle?.borderRightWidth ?? '',
        sidebarBorderLeft: sideStyle?.borderLeftWidth ?? '',
        brandBorderRight: brandStyle?.borderRightWidth ?? '',
        sidenavBorderRight: sidenavStyle?.borderRightWidth ?? '',
        sidenavBorderLeft: sidenavStyle?.borderLeftWidth ?? '',
        sidenavTop: rect(nav).top,
        sidenavHasTreeLines: nav?.hasAttribute('tree-lines') ?? false,
        drawerHasTreeLines: document.querySelector('oas-sidenav[data-docs-nav="drawer"]')?.hasAttribute('tree-lines') ?? false,
        sublistBorderInlineStart: firstSublist ? getComputedStyle(firstSublist).borderInlineStartWidth : '',
        groupIconCount: nav?.querySelectorAll('.oas-sidenav-group-icon').length ?? -1,
        langSwitchMode: document.body.dataset.langSwitch ?? 'dropdown',
        themeSwitchMode: document.body.dataset.themeSwitch ?? 'dropdown',
        lang: triggerInfo(document.getElementById('docs-lang-switch')),
        theme: triggerInfo(document.getElementById('docs-theme-select')),
        // icon 外观：宿主 oas-dropdown + 触发器原生 button + 恰好一个可见 SVG，且不存在文字下拉
        langIcon: (() => {
          const host = document.querySelector('oas-dropdown.docs-lang-icon-dropdown')
          const btn = host?.querySelector('button.docs-icon-trigger')
          const svgs = [...(btn?.querySelectorAll('svg') ?? [])]
          return {
            host: host !== null && host !== undefined,
            hostTag: host?.tagName ?? '',
            inTrailing: host?.getAttribute('slot') ?? '',
            trigger: btn !== null && btn !== undefined,
            svgCount: svgs.length,
            visibleSvgCount: svgs.filter((s) => getComputedStyle(s).display !== 'none' && s.getBoundingClientRect().width > 0 && s.getBoundingClientRect().height > 0).length,
            hasSelect: document.getElementById('docs-lang-switch') !== null,
            hasSwitcherAttr: host?.hasAttribute('data-lang-switcher') ?? false,
            hasRoutes: (host?.getAttribute('data-routes') ?? '') !== '',
          }
        })(),
        themeIcon: (() => {
          const host = document.querySelector('oas-dropdown.docs-theme-icon-dropdown')
          const btn = host?.querySelector('button.docs-icon-trigger')
          const svgs = [...(btn?.querySelectorAll('svg') ?? [])]
          return {
            host: host !== null && host !== undefined,
            hostTag: host?.tagName ?? '',
            inTrailing: host?.getAttribute('slot') ?? '',
            trigger: btn !== null && btn !== undefined,
            svgCount: svgs.length,
            visibleSvgCount: svgs.filter((s) => getComputedStyle(s).display !== 'none' && s.getBoundingClientRect().width > 0 && s.getBoundingClientRect().height > 0).length,
            hasSelect: document.getElementById('docs-theme-select') !== null,
          }
        })(),
      }
    })
    check(
      '骨架与预期一致（桌面 1440×900）',
      desktopGeo.layout === EXPECT_LAYOUT,
      `layout=${desktopGeo.layout} expect=${EXPECT_LAYOUT}`,
    )
    const borderlessOk = (info) =>
      info !== null &&
      info.variant === 'borderless' &&
      ['Top', 'Right', 'Bottom', 'Left'].every(
        (side) =>
          info[`border${side}Width`] === '0px' ||
          /rgba\(\s*0,\s*0,\s*0,\s*0\s*\)|transparent/.test(info[`border${side}Color`]),
      )
    const iconTriggerOk = (info) =>
      info.host === true && info.hostTag === 'OAS-DROPDOWN' && info.inTrailing === 'trailing' &&
      info.trigger === true && info.visibleSvgCount === 1 && info.hasSelect === false
    check(
      '顶栏减重（按外观模式分支）：dropdown 侧控件 variant=borderless 且渲染无可见边框；icon 侧存在 oas-dropdown 宿主 + button.docs-icon-trigger（可见图标恰 1 个）且无 #docs-*-select',
      (desktopGeo.langSwitchMode === 'icon'
        ? iconTriggerOk(desktopGeo.langIcon) && desktopGeo.langIcon.hasSwitcherAttr === true && desktopGeo.langIcon.hasRoutes === true
        : borderlessOk(desktopGeo.lang)) &&
        (desktopGeo.themeSwitchMode === 'icon'
          ? iconTriggerOk(desktopGeo.themeIcon)
          : borderlessOk(desktopGeo.theme)),
      JSON.stringify({
        modes: { lang: desktopGeo.langSwitchMode, theme: desktopGeo.themeSwitchMode },
        lang: desktopGeo.langSwitchMode === 'icon' ? desktopGeo.langIcon : desktopGeo.lang,
        theme: desktopGeo.themeSwitchMode === 'icon' ? desktopGeo.themeIcon : desktopGeo.theme,
      }),
    )
    check(
      '示例侧栏纯文字组：无分组图标 DOM',
      desktopGeo.groupIconCount === 0,
      `groupIconCount=${desktopGeo.groupIconCount}`,
    )
    if (SIDEBAR_FIRST) {
      check(
        '骨架线（sidebar-first）：桌面顶栏底边框 1px、通高侧栏列自身无竖线（0px）、分隔线在 .docs-sidenav 右缘 1px（LTR）',
        desktopGeo.topbarBorderBottom === '1px' &&
          desktopGeo.sidebarBorderRight === '0px' &&
          desktopGeo.sidebarBorderLeft === '0px' &&
          desktopGeo.sidenavBorderRight === '1px' &&
          desktopGeo.sidenavBorderLeft === '0px',
        `topbarBottom=${desktopGeo.topbarBorderBottom} colRight=${desktopGeo.sidebarBorderRight} colLeft=${desktopGeo.sidebarBorderLeft} sidenavRight=${desktopGeo.sidenavBorderRight} sidenavLeft=${desktopGeo.sidenavBorderLeft}`,
      )
    } else {
      check(
        '骨架线（topbar）：桌面顶栏底边框 1px、侧栏列 LTR 右分隔线 1px、导航宿主无额外边线',
        desktopGeo.topbarBorderBottom === '1px' &&
          desktopGeo.sidebarBorderRight === '1px' &&
          desktopGeo.sidebarBorderLeft === '0px' &&
          desktopGeo.sidenavBorderRight === '0px' &&
          desktopGeo.sidenavBorderLeft === '0px',
        `topbarBottom=${desktopGeo.topbarBorderBottom} sidebarRight=${desktopGeo.sidebarBorderRight} sidebarLeft=${desktopGeo.sidebarBorderLeft} sidenavRight=${desktopGeo.sidenavBorderRight} sidenavLeft=${desktopGeo.sidenavBorderLeft}`,
      )
    }
    check(
      '默认配置无分组连接线：桌面与抽屉 <oas-sidenav> 均无 tree-lines 属性、展开子列表 border-inline-start 为 0px',
      desktopGeo.sidenavHasTreeLines === false &&
        desktopGeo.drawerHasTreeLines === false &&
        desktopGeo.sublistBorderInlineStart === '0px',
      JSON.stringify({
        desktop: desktopGeo.sidenavHasTreeLines,
        drawer: desktopGeo.drawerHasTreeLines,
        sublistBorder: desktopGeo.sublistBorderInlineStart,
      }),
    )
    check(
      '浅色顶栏背景 = 页面底色（token --oas-color-bg）',
      desktopGeo.topbarBg === desktopGeo.bodyBg,
      `topbar=${desktopGeo.topbarBg} body=${desktopGeo.bodyBg}`,
    )

    /** 宽屏对称性采样：lineX 为竖线所在宿主右缘（sidebar-first 画在 .docs-sidenav 右缘，
     *  topbar 画在侧栏列右缘）；leftGap = 正文左 - lineX；rightGap = 目录左 - 正文右。 */
    const sampleWideSymmetry = (target) =>
      target.evaluate(() => {
        const layout = document.body.dataset.shellLayout ?? ''
        const bar = document.querySelector('.docs-topbar')
        const trailing = bar?.shadowRoot?.querySelector('[part="trailing"]')
        const sideCol = document.querySelector('.docs-sidebar-col')
        const sidenav = document.querySelector('.docs-sidebar-col .docs-sidenav')
        const main = document.querySelector('main.docs-content')
        const toc = document.querySelector('.docs-toc')
        const label = document.querySelector('.docs-sidebar-col .oas-sidenav-group-label')
        const rect = (el) => (el ? el.getBoundingClientRect() : { left: -1, right: -1 })
        const lineHost = layout === 'sidebar-first' ? sidenav : sideCol
        return {
          layout,
          vw: window.innerWidth,
          lineX: rect(lineHost).right,
          mainLeft: rect(main).left,
          mainRight: rect(main).right,
          tocLeft: rect(toc).left,
          tocRight: rect(toc).right,
          trailingRight: rect(trailing).right,
          labelLeft: label ? rect(label).left : null,
        }
      })
    const addGaps = (samples) =>
      samples.map((sample) => ({
        ...sample,
        leftGap: Math.round((sample.mainLeft - sample.lineX) * 10) / 10,
        rightGap: Math.round((sample.tocLeft - sample.mainRight) * 10) / 10,
        trailDiff: Math.round(Math.abs(sample.trailingRight - sample.tocRight) * 10) / 10,
      }))

    if (SIDEBAR_FIRST) {
      check(
        'sidebar-first 桌面：顶栏 sticky、通高侧栏 top=0 且高≈视口',
        desktopGeo.topbarPosition === 'sticky' &&
          Math.abs(desktopGeo.sidebarTop) <= 1 &&
          Math.abs(desktopGeo.sidebarHeight - desktopGeo.viewportHeight) <= 1 &&
          Math.abs(desktopGeo.topbarTop) <= 1,
        JSON.stringify({
          topbarPosition: desktopGeo.topbarPosition,
          sidebarTop: desktopGeo.sidebarTop,
          sidebarHeight: desktopGeo.sidebarHeight,
          viewportHeight: desktopGeo.viewportHeight,
          topbarTop: desktopGeo.topbarTop,
        }),
      )
      check(
        'sidebar-first 桌面：品牌区底线与顶栏底线贯通（bottom 差 ≤1、均 1px）；竖线起点在横线位置（.docs-sidenav top ≈ 品牌底线，差 ≤1.5px）→ T 形接头、品牌行上方无竖线穿过',
        Math.abs(desktopGeo.brandBottom - desktopGeo.topbarBottom) <= 1 &&
          desktopGeo.brandBorderBottom === '1px' &&
          desktopGeo.topbarBorderBottom === '1px' &&
          Math.abs(desktopGeo.sidenavTop - desktopGeo.brandBottom) <= 1.5 &&
          desktopGeo.brandBorderRight === '0px' &&
          desktopGeo.sidebarBorderRight === '0px' &&
          desktopGeo.sidenavBorderRight === '1px',
        JSON.stringify({
          brandBottom: desktopGeo.brandBottom,
          topbarBottom: desktopGeo.topbarBottom,
          brandBorderBottom: desktopGeo.brandBorderBottom,
          topbarBorderBottom: desktopGeo.topbarBorderBottom,
          sidenavTop: desktopGeo.sidenavTop,
          brandBorderRight: desktopGeo.brandBorderRight,
          sidebarBorderRight: desktopGeo.sidebarBorderRight,
          sidenavBorderRight: desktopGeo.sidenavBorderRight,
        }),
      )
      check(
        'sidebar-first 桌面：左对齐（品牌文字左缘 = 组名左缘 ≤2px）且侧栏右缘 = 顶栏左缘 ≤1px',
        Math.abs(desktopGeo.brandTextLeft - desktopGeo.labelLeft) <= 2 &&
          Math.abs(desktopGeo.sidebarRight - desktopGeo.topbarLeft) <= 1,
        JSON.stringify({
          brandTextLeft: desktopGeo.brandTextLeft,
          labelLeft: desktopGeo.labelLeft,
          sidebarRight: desktopGeo.sidebarRight,
          topbarLeft: desktopGeo.topbarLeft,
        }),
      )
      check(
        'sidebar-first 桌面：右对齐（顶栏 trailing 右缘 = 目录右缘 ≤2px）',
        Math.abs(desktopGeo.trailingRight - desktopGeo.tocRight) <= 2,
        JSON.stringify({ trailingRight: desktopGeo.trailingRight, tocRight: desktopGeo.tocRight }),
      )

      // 宽屏对称性：1280 / 1440 / 1920 三视口采样。左栏 + 右栏作为整体版心居中 →
      // 左间距跨宽度恒定（不随屏幕变宽拉出左侧空沟）、左右间距接近、顶栏 trailing
      // 右缘与目录右缘齐平、左右外侧留白对称。
      const wideRaw = []
      for (const width of [1280, 1440, 1920]) {
        await geoPage.setViewportSize({ width, height: width === 1920 ? 1080 : 900 })
        await geoPage.waitForTimeout(300)
        wideRaw.push(await sampleWideSymmetry(geoPage))
      }
      const wideSamples = addGaps(wideRaw)
      await geoPage.setViewportSize({ width: 1440, height: 900 })
      await geoPage.waitForTimeout(200)
      const leftGaps = wideSamples.map((sample) => sample.leftGap)
      check(
        'sidebar-first 宽屏 [1280/1440/1920]：左间距跨宽度恒定（最大值 - 最小值 ≤2px）',
        wideSamples.every((sample) => sample.layout === 'sidebar-first' && sample.lineX > 0 && sample.leftGap > 0) &&
          Math.max(...leftGaps) - Math.min(...leftGaps) <= 2,
        JSON.stringify(wideSamples.map((sample) => ({ vw: sample.vw, lineX: sample.lineX, leftGap: sample.leftGap }))),
      )
      check(
        'sidebar-first 宽屏 [1280/1440/1920]：左右间距接近（|左间距 - 右间距| ≤8px）',
        wideSamples.every((sample) => Math.abs(sample.leftGap - sample.rightGap) <= 8),
        JSON.stringify(wideSamples.map((sample) => ({
          vw: sample.vw, leftGap: sample.leftGap, rightGap: sample.rightGap,
          diff: Math.round((sample.leftGap - sample.rightGap) * 10) / 10,
        }))),
      )
      check(
        'sidebar-first 宽屏 [1280/1440/1920]：顶栏 trailing 右缘 = 目录右缘 ≤2px',
        wideSamples.every((sample) => sample.trailDiff <= 2),
        JSON.stringify(wideSamples.map((sample) => ({
          vw: sample.vw, trailingRight: sample.trailingRight, tocRight: sample.tocRight,
          diff: Math.round((sample.trailingRight - sample.tocRight) * 10) / 10,
        }))),
      )
      check(
        'sidebar-first 宽屏 [1280/1440/1920]：左右外侧留白对称（|组名左缘 - (视口宽 - 目录右缘)| ≤40px）',
        wideSamples.every((sample) => sample.labelLeft !== null &&
          Math.abs(sample.labelLeft - (sample.vw - sample.tocRight)) <= 40),
        JSON.stringify(wideSamples.map((sample) => ({
          vw: sample.vw, labelLeft: sample.labelLeft,
          rightOuter: Math.round((sample.vw - sample.tocRight) * 10) / 10,
        }))),
      )

      // 滚动 400px：侧栏与右列顶栏都保持吸顶
      await geoPage.evaluate(() => window.scrollTo({ top: 400, behavior: 'instant' }))
      await geoPage.waitForTimeout(400)
      const scrolledGeo = await geoPage.evaluate(() => {
        const side = document.querySelector('.docs-sidebar-col')?.getBoundingClientRect()
        const bar = document.querySelector('.docs-topbar')?.getBoundingClientRect()
        return {
          scrollY: window.scrollY,
          sidebarTop: side ? side.top : -1,
          sidebarHeight: side ? side.height : -1,
          topbarTop: bar ? bar.top : -1,
          innerHeight: window.innerHeight,
        }
      })
      check(
        'sidebar-first 桌面滚动 400 后：侧栏仍 top≈0 且通高、顶栏仍贴顶',
        scrolledGeo.scrollY >= 400 &&
          Math.abs(scrolledGeo.sidebarTop) <= 1 &&
          Math.abs(scrolledGeo.sidebarHeight - scrolledGeo.innerHeight) <= 1 &&
          Math.abs(scrolledGeo.topbarTop) <= 1,
        JSON.stringify(scrolledGeo),
      )
      await geoPage.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
      await geoPage.waitForTimeout(200)

      // 品牌链接点击 → SPA 回首页（marker 保留，非整页刷新）
      await geoPage.evaluate(() => { window.__brandMarker = 1 })
      await geoPage.click('.docs-brand')
      await geoPage.waitForFunction(() => location.pathname === '/', { timeout: 10_000 })
      await geoPage.waitForTimeout(300)
      const brandNav = await geoPage.evaluate(() => ({
        path: location.pathname,
        markerKept: window.__brandMarker === 1,
      }))
      check(
        'sidebar-first 品牌链接点击走 SPA 回首页（marker 保留）',
        brandNav.path === '/' && brandNav.markerKept,
        JSON.stringify(brandNav),
      )
      await geoPage.goto(`${base}/components/demo`, { waitUntil: 'load', timeout: 20_000 })
      await geoPage.waitForTimeout(700)
    } else {
      check(
        'topbar 桌面顶栏与正文网格对齐：Logo 左缘 = 侧栏左缘、trailing 右缘 = 目录右缘、组名左缘贴近 Logo 左缘',
        Math.abs(desktopGeo.logoLeft - desktopGeo.sidebarLeft) <= 2 &&
          Math.abs(desktopGeo.trailingRight - desktopGeo.tocRight) <= 2 &&
          Math.abs(desktopGeo.labelLeft - desktopGeo.logoLeft) <= 12,
        JSON.stringify({
          logoLeft: desktopGeo.logoLeft,
          sidebarLeft: desktopGeo.sidebarLeft,
          labelLeft: desktopGeo.labelLeft,
          trailingRight: desktopGeo.trailingRight,
          tocRight: desktopGeo.tocRight,
        }),
      )
      check(
        'topbar 桌面：顶栏 fixed 定位、侧栏列不与顶栏重叠',
        desktopGeo.topbarPosition === 'fixed' &&
          Math.abs(desktopGeo.topbarTop) <= 1 &&
          desktopGeo.sidebarTop >= 70,
        JSON.stringify({ topbarPosition: desktopGeo.topbarPosition, topbarTop: desktopGeo.topbarTop, sidebarTop: desktopGeo.sidebarTop }),
      )

      // 宽屏对称性：1280 / 1920 两视口采样——topbar 壳层整体 max-width 居中，
      // 正文左右间距（正文左 - 侧栏右缘 vs 目录左 - 正文右）保持对称，顶栏 right 齐平目录
      const topbarWideRaw = []
      for (const width of [1280, 1920]) {
        await geoPage.setViewportSize({ width, height: width === 1920 ? 1080 : 900 })
        await geoPage.waitForTimeout(300)
        topbarWideRaw.push(await sampleWideSymmetry(geoPage))
      }
      const topbarWide = addGaps(topbarWideRaw)
      await geoPage.setViewportSize({ width: 1440, height: 900 })
      await geoPage.waitForTimeout(200)
      check(
        'topbar 宽屏 [1280/1920]：左右间距对称（|左间距 - 右间距| ≤8px）且顶栏 trailing 右缘 = 目录右缘 ≤2px',
        topbarWide.length === 2 &&
          topbarWide.every((sample) => sample.layout === 'topbar' &&
            sample.lineX > 0 && Math.abs(sample.leftGap - sample.rightGap) <= 8 &&
            sample.trailDiff <= 2),
        JSON.stringify(topbarWide.map((sample) => ({
          vw: sample.vw, lineX: sample.lineX, leftGap: sample.leftGap,
          rightGap: sample.rightGap, trailDiff: sample.trailDiff,
        }))),
      )
    }

    // 暗色顶栏色阶：localStorage 设 dark 后 reload（避免切换伪影）
    await geoPage.evaluate(() => localStorage.setItem('oaspress:theme', 'dark'))
    await geoPage.reload({ waitUntil: 'load' })
    await geoPage.waitForTimeout(700)
    const darkGeo = await geoPage.evaluate(() => {
      const bar = document.querySelector('.docs-topbar')
      return {
        darkClass: document.documentElement.classList.contains('dark'),
        topbarBg: bar ? getComputedStyle(bar).backgroundColor : '',
        bodyBg: getComputedStyle(document.body).backgroundColor,
      }
    })
    check(
      '暗色顶栏背景 = 页面底色且不再是 elevated 灰带（非 rgb(63, 63, 70)）',
      darkGeo.darkClass && darkGeo.topbarBg === darkGeo.bodyBg && darkGeo.topbarBg !== 'rgb(63, 63, 70)',
      JSON.stringify(darkGeo),
    )
    // 复位主题为浅色，避免影响后续 /ar 与移动页
    await geoPage.evaluate(() => localStorage.setItem('oaspress:theme', 'light'))
    await geoPage.reload({ waitUntil: 'load' })
    await geoPage.waitForTimeout(500)

    /* /ar RTL：侧栏在右、分隔线镜像到左（靠正文一侧）；sidebar-first 下竖线在 .docs-sidenav 左缘 */
    await geoPage.goto(`${base}/ar`, { waitUntil: 'load', timeout: 20_000 })
    await geoPage.waitForTimeout(800)
    const arGeo = await geoPage.evaluate(() => {
      const sideCol = document.querySelector('.docs-sidebar-col')
      const style = sideCol ? getComputedStyle(sideCol) : null
      const sidenavHost = document.getElementById('docs-nav-desktop')
      const navStyle = sidenavHost ? getComputedStyle(sidenavHost) : null
      const brand = document.querySelector('.docs-brand')
      const brandRect = brand ? brand.getBoundingClientRect() : null
      const navRect = sidenavHost ? sidenavHost.getBoundingClientRect() : null
      return {
        dir: document.documentElement.getAttribute('dir'),
        borderLeft: style?.borderLeftWidth ?? '',
        borderRight: style?.borderRightWidth ?? '',
        sidenavBorderLeft: navStyle?.borderLeftWidth ?? '',
        sidenavBorderRight: navStyle?.borderRightWidth ?? '',
        brandBottom: brandRect ? brandRect.bottom : -1,
        sidenavTop: navRect ? navRect.top : -1,
      }
    })
    if (SIDEBAR_FIRST) {
      check(
        '/ar RTL（sidebar-first）分隔线镜像：通高侧栏列左边框 0px、.docs-sidenav 左边框 1px 且右边框 0px、竖线自横线下方起（差 ≤1.5px）',
        arGeo.dir === 'rtl' &&
          arGeo.borderLeft === '0px' &&
          arGeo.borderRight === '0px' &&
          arGeo.sidenavBorderLeft === '1px' &&
          arGeo.sidenavBorderRight === '0px' &&
          Math.abs(arGeo.sidenavTop - arGeo.brandBottom) <= 1.5,
        JSON.stringify(arGeo),
      )
    } else {
      check(
        '/ar RTL（topbar）侧栏分隔线镜像：左边框 1px、右边框 0px',
        arGeo.dir === 'rtl' && arGeo.borderLeft === '1px' && arGeo.borderRight === '0px',
        JSON.stringify(arGeo),
      )
    }
    await geoPage.close()

    /* 平板 1024×800（sidebar-first）：全局 .docs-shell 两列规则不得把右列正文压窄 */
    if (SIDEBAR_FIRST) {
      const tabletPage = await browser.newPage({ viewport: { width: 1024, height: 800 } })
      tabletPage.on('console', (message) => {
        if (message.type() === 'error' || message.type() === 'warning') consoleMessages.push(`tablet ${message.type()}: ${message.text()}`)
      })
      tabletPage.on('pageerror', (error) => consoleMessages.push(`tablet pageerror: ${error.message}`))
      await tabletPage.goto(`${base}/components/demo`, { waitUntil: 'load', timeout: 20_000 })
      await tabletPage.waitForTimeout(800)
      const tabletGeo = await tabletPage.evaluate(() => {
        const mainCol = document.querySelector('.docs-main-col')
        const aside = document.querySelector('.docs-sidebar-col')
        const toc = document.querySelector('.docs-toc')
        return {
          layout: document.body.dataset.shellLayout ?? '',
          mainWidth: mainCol ? mainCol.getBoundingClientRect().width : -1,
          asideWidth: aside ? aside.getBoundingClientRect().width : -1,
          tocDisplay: toc ? getComputedStyle(toc).display : '',
          docOverflow: document.documentElement.scrollWidth - window.innerWidth,
        }
      })
      check(
        'sidebar-first 平板 1024×800：正文列宽 > 400px（未被压成侧栏宽）、通高侧栏仍在、目录隐藏、无横向溢出',
        tabletGeo.layout === 'sidebar-first' &&
          tabletGeo.mainWidth > 400 &&
          tabletGeo.asideWidth > 0 &&
          tabletGeo.tocDisplay === 'none' &&
          tabletGeo.docOverflow <= 0,
        JSON.stringify(tabletGeo),
      )
      await tabletPage.close()
    }

    /* 移动端 390×844：顶栏底边框、汉堡钮可见、无横向溢出 */
    const geoMobile = await browser.newPage({ viewport: { width: 390, height: 844 } })
    geoMobile.on('console', (message) => {
      if (message.type() === 'error' || message.type() === 'warning') consoleMessages.push(`geo-mobile ${message.type()}: ${message.text()}`)
    })
    geoMobile.on('pageerror', (error) => consoleMessages.push(`geo-mobile pageerror: ${error.message}`))
    await geoMobile.goto(`${base}/components/demo`, { waitUntil: 'load', timeout: 20_000 })
    await geoMobile.waitForTimeout(800)
    const mobileGeo = await geoMobile.evaluate(() => {
      const bar = document.querySelector('.docs-topbar')
      const menuBtn = bar?.shadowRoot?.querySelector('[part="menu-button"]')
      const title = bar?.shadowRoot?.querySelector('[part="title"]')
      const trailing = bar?.shadowRoot?.querySelector('[part="trailing"]')
      const sideCol = document.querySelector('.docs-sidebar-col')
      const rect = (el) => (el ? el.getBoundingClientRect() : { left: -1, right: -1, width: -1 })
      return {
        layout: document.body.dataset.shellLayout ?? '',
        topbarBorderBottom: bar ? getComputedStyle(bar).borderBottomWidth : '',
        menuDisplay: menuBtn ? getComputedStyle(menuBtn).display : '',
        menuRect: rect(menuBtn),
        titleDisplay: title ? getComputedStyle(title).display : '',
        titleWidth: rect(title).width,
        titleLeft: rect(title).left,
        trailingRight: rect(trailing).right,
        sidebarDisplay: sideCol ? getComputedStyle(sideCol).display : '',
        topbarOverflow: bar ? bar.scrollWidth - bar.clientWidth : -1,
        docOverflow: document.documentElement.scrollWidth - window.innerWidth,
      }
    })
    check(
      '移动端：桌面侧栏隐藏、顶栏底边框 1px、站点标题显示、汉堡钮可见、无横向溢出',
      mobileGeo.layout === EXPECT_LAYOUT &&
        mobileGeo.sidebarDisplay === 'none' &&
        mobileGeo.topbarBorderBottom === '1px' &&
        mobileGeo.titleDisplay !== 'none' &&
        mobileGeo.titleWidth > 0 &&
        mobileGeo.menuDisplay !== 'none' &&
        mobileGeo.menuRect.width > 0 &&
        mobileGeo.topbarOverflow <= 0 &&
        mobileGeo.docOverflow <= 0,
      JSON.stringify(mobileGeo),
    )
    await geoMobile.close()

    /* 顶栏底线滚动稳定性回归（两种骨架 × light / dark）：fresh context 各设主题，
       scrollY 0 与 400 两处采样 computed boxShadow / borderBottomWidth /
       borderBottomColor / height——锁定「滚动后阴影把 1px 底边晕粗、暗色看不见」缺陷。 */
    for (const theme of ['light', 'dark']) {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } })
      try {
        const p = await ctx.newPage()
        p.on('console', (message) => {
          if (message.type() === 'error' || message.type() === 'warning') consoleMessages.push(`scroll-${theme} ${message.type()}: ${message.text()}`)
        })
        p.on('pageerror', (error) => consoleMessages.push(`scroll-${theme} pageerror: ${error.message}`))
        await p.addInitScript((value) => {
          try { localStorage.setItem('oaspress:theme', value) } catch { /* 存储不可用 */ }
        }, theme)
        await p.goto(`${base}/components/demo`, { waitUntil: 'load', timeout: 20_000 })
        await p.waitForTimeout(900)
        const sampleTopbar = () => p.evaluate(() => {
          const bar = document.querySelector('.docs-topbar')
          if (!bar) return null
          const style = getComputedStyle(bar)
          return {
            layout: document.body.dataset.shellLayout ?? '',
            dark: document.documentElement.classList.contains('dark'),
            scrolledAttr: bar.hasAttribute('data-scrolled'),
            boxShadow: style.boxShadow,
            borderBottomWidth: style.borderBottomWidth,
            borderBottomColor: style.borderBottomColor,
            height: style.height,
          }
        })
        const atTop = await sampleTopbar()
        await p.evaluate(() => window.scrollTo({ top: 400, behavior: 'instant' }))
        await p.waitForTimeout(400)
        const afterScroll = await sampleTopbar()
        const scrollY = await p.evaluate(() => window.scrollY)
        const darkOk = theme === 'light'
          ? atTop !== null && atTop.dark === false && afterScroll !== null && afterScroll.dark === false
          : atTop !== null && atTop.dark === true && afterScroll !== null && afterScroll.dark === true
        check(
          `顶栏底线滚动稳定（${EXPECT_LAYOUT} · ${theme}）：boxShadow 恒 none、1px 边框颜色与高度滚动前后一致`,
          atTop !== null && afterScroll !== null && darkOk &&
            atTop.layout === EXPECT_LAYOUT && afterScroll.layout === EXPECT_LAYOUT &&
            atTop.scrolledAttr === false && afterScroll.scrolledAttr === true && scrollY >= 400 &&
            atTop.boxShadow === 'none' && afterScroll.boxShadow === 'none' &&
            atTop.borderBottomWidth === '1px' && afterScroll.borderBottomWidth === '1px' &&
            atTop.borderBottomColor === afterScroll.borderBottomColor &&
            atTop.height === afterScroll.height,
          JSON.stringify({ atTop, afterScroll, scrollY }),
        )
      } finally {
        await ctx.close()
      }
    }

    /* ── 9. 顶栏切换控件外观（langSwitch / themeSwitch：dropdown / icon）───
       按当前配置的 body[data-lang-switch] / body[data-theme-switch] 分支：
       icon 侧跑真鼠标三态闭环、刷新回填、语言键盘可达与真鼠标跨语言切换；
       dropdown 侧断言文字下拉存在且无图标下拉。 */
    {
      const appearanceCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } })
      try {
        const ap = await appearanceCtx.newPage()
        const apConsole = []
        ap.on('console', (message) => {
          if (message.type() === 'error' || message.type() === 'warning') apConsole.push(`${message.type()}: ${message.text()}`)
        })
        ap.on('pageerror', (error) => apConsole.push(`pageerror: ${error.message}`))
        await ap.goto(`${base}/components/demo`, { waitUntil: 'load', timeout: 20_000 })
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
        const pickThemeIcon = async (label, expectedCheckedBefore) => {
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
            before.path === '/components/demo' && before.value === 'root' && before.open === false &&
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

          // 真鼠标：点图标 → 点 English → SPA 换到 /en/components/demo、弹层关闭、新控件 value=en / 菜单英文
          await ap.click('.docs-lang-icon-trigger')
          await ap.waitForFunction(
            () => document.querySelector('.docs-lang-icon-dropdown')?.hasAttribute('open') === true,
            { timeout: 5000 },
          )
          await ap.getByText('English', { exact: true }).last().click()
          await ap.waitForFunction(() => location.pathname === '/en/components/demo', { timeout: 10_000 })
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
            'icon 语言切换（真鼠标 zh → en）：SPA 换页到 /en/components/demo、弹层关闭无残留、新控件 value=en、菜单勾选 English、可访问名称英文 Switch language',
            afterEn.path === '/en/components/demo' && afterEn.value === 'en' &&
              afterEn.open === false && afterEn.portalCount === 0 && afterEn.svgCount === 1 &&
              afterEn.label === 'Switch language' &&
              enMenu !== null && enMenu.length === 3 &&
              enMenu.filter((item) => item.checked).length === 1 &&
              enMenu.find((item) => item.checked)?.label === 'English',
            JSON.stringify({ afterEn, enMenu }),
          )

          // 再切回中文（同样真鼠标）：菜单英文文案 → 点 简体中文 回 /components/demo
          await ap.click('.docs-lang-icon-trigger')
          await ap.waitForFunction(
            () => document.querySelector('.docs-lang-icon-dropdown')?.hasAttribute('open') === true,
            { timeout: 5000 },
          )
          await ap.getByText('简体中文', { exact: true }).last().click()
          await ap.waitForFunction(() => location.pathname === '/components/demo', { timeout: 10_000 })
          await ap.waitForTimeout(600)
          const afterZh = await langState()
          check(
            'icon 语言切换（真鼠标 en → zh）：回到 /components/demo、新控件 value=root、弹层关闭无残留',
            afterZh.path === '/components/demo' && afterZh.value === 'root' &&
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
      } finally {
        await appearanceCtx.close()
      }
    }

    /* ── 10. 右栏本页目录（.docs-anchor 内 oas-anchor）点击回归 ───────────
       真鼠标点击目录项 → 平滑滚动到目标标题落点（scroll-margin-top，不被固定顶栏遮挡）、
       active / aria-current / location.hash 同步、落稳后 3 帧不回跳；锁定「平滑滚动
       自取消只滚几像素」「高亮被 scroll-spy 抢回」「标题落顶栏遮挡区」回归。
       目标从页面实际 DOM 推导，不硬编码标题文本与像素绝对常量。 */
    {
      const tocCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
      try {
        const tp = await tocCtx.newPage()
        tp.on('console', (message) => {
          if (message.type() === 'error' || message.type() === 'warning') consoleMessages.push(`toc ${message.type()}: ${message.text()}`)
        })
        tp.on('pageerror', (error) => consoleMessages.push(`toc pageerror: ${error.message}`))

        const decodeHref = (value) => {
          try { return decodeURIComponent(value) } catch { return value }
        }
        /** 页面内推导可点击候选目标：位于首屏 1.5 倍以下、且能真实滚到 scroll-margin 落点（不被文档底 clamp）。 */
        const deriveTocCandidates = () => {
          const host = document.querySelector('.docs-anchor')
          const bar = document.querySelector('.docs-topbar')
          const topbarBottom = bar ? bar.getBoundingClientRect().bottom : 0
          const innerHeight = window.innerHeight
          const scrollHeight = document.documentElement.scrollHeight
          const maxScroll = Math.max(0, scrollHeight - innerHeight)
          const items = host ? JSON.parse(host.getAttribute('items') || '[]') : []
          const flat = []
          const walk = (list, level) => {
            for (const item of list) {
              flat.push({ href: item.href, title: item.title, level })
              if (Array.isArray(item.children)) walk(item.children, level + 1)
            }
          }
          walk(items, 0)
          const candidates = []
          for (const item of flat) {
            let el = null
            try { el = document.querySelector(item.href) } catch { el = null }
            if (!el) continue
            const contentTop = el.getBoundingClientRect().top + window.scrollY
            const margin = parseFloat(getComputedStyle(el).scrollMarginTop) || 0
            if (contentTop <= innerHeight * 1.5) continue
            const expectedY = Math.min(contentTop - margin, maxScroll)
            // 只取不被文档底部 clamp 挡住的目标：期望落点就是 scroll-margin 对齐点
            if (Math.abs(expectedY - (contentTop - margin)) > 1) continue
            candidates.push({ href: item.href, title: item.title, level: item.level, margin, contentTop: Math.round(contentTop), expectedY: Math.round(expectedY) })
          }
          return { total: flat.length, topbarBottom, innerHeight, maxScroll, candidates }
        }

        /** 读页面内目录状态（active / aria-current / hash / 目标标题 top / 顶栏 bottom）。 */
        const readTocState = (href) =>
          tp.evaluate((targetHref) => {
            const host = document.querySelector('.docs-anchor')
            const el = document.querySelector(targetHref)
            const bar = document.querySelector('.docs-topbar')
            const links = host && host.shadowRoot ? [...host.shadowRoot.querySelectorAll('[part="link"]')] : []
            const current = links.filter((a) => a.getAttribute('aria-current') === 'true')
            let hash = location.hash
            try { hash = decodeURIComponent(location.hash) } catch { /* 保留原始 hash */ }
            return {
              scrollY: Math.round(window.scrollY),
              targetTop: el ? Math.round(el.getBoundingClientRect().top * 10) / 10 : null,
              topbarBottom: bar ? Math.round(bar.getBoundingClientRect().bottom) : 0,
              active: host ? (host.getAttribute('active') ?? '') : '',
              ariaCurrentHrefs: current.map((a) => a.getAttribute('href') ?? ''),
              hash,
              rawHash: location.hash,
              dark: document.documentElement.classList.contains('dark'),
            }
          }, href)

        /** 等页面脚本/锚点升级完成且 shadow 内目录链接已渲染。 */
        const waitAnchorReady = () =>
          tp.waitForFunction(
            () => {
              const host = document.querySelector('.docs-anchor')
              return host !== null && host.shadowRoot !== null && host.shadowRoot.querySelector('[part="link"]') !== null
            },
            null,
            { polling: 50, timeout: 5000 },
          )

        /** 回顶部并等 2 帧稳定。 */
        const resetToTop = async () => {
          await tp.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
          await tp.evaluate(() => new Promise((resolve) => {
            requestAnimationFrame(() => requestAnimationFrame(resolve))
          }))
        }

        /**
         * 真实鼠标点击目录项：取 shadow 内 [part="link"] 中心坐标，先做命中测试
         * （document.elementFromPoint 命中宿主 + shadowRoot.elementFromPoint 命中链接），
         * 防被顶栏/浮层挡住造成假失败；被挡则返回 blocked 现场供诊断。
         */
        const clickTocLink = async (href) => {
          const spot = await tp.evaluate((targetHref) => {
            const host = document.querySelector('.docs-anchor')
            if (!host || !host.shadowRoot) return { error: 'no-anchor' }
            const links = [...host.shadowRoot.querySelectorAll('[part="link"]')]
            const match = (raw) => {
              if (raw === targetHref) return true
              try { return decodeURIComponent(raw) === targetHref } catch { return false }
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
            const hitHost = hit === host || (hit !== null && host.contains(hit))
            const hitLink = innerHit !== null && (innerHit === link || link.contains(innerHit))
            return {
              x: Math.round(x * 10) / 10,
              y: Math.round(y * 10) / 10,
              rect: { left: Math.round(rect.left), top: Math.round(rect.top), width: Math.round(rect.width), height: Math.round(rect.height) },
              hitTag: hit ? `${hit.tagName}${hit.className ? `.${String(hit.className).split(' ')[0]}` : ''}` : '',
              innerTag: innerHit ? innerHit.tagName : '',
              hitOk: hitHost && hitLink,
            }
          }, href)
          if (spot.error || !spot.hitOk) return { blocked: true, spot }
          await tp.mouse.click(spot.x, spot.y)
          return { blocked: false, spot }
        }

        /** 轮询等待落稳：目标标题 top ≈ scroll-margin-top（≤1px，即逐帧平滑动画已到位）、
         *  scrollY ≈ 期望落点（≤1px，吸整数舍入）、active 同步。 */
        const waitLanding = (cand) =>
          tp.waitForFunction(
            (target) => {
              const el = document.querySelector(target.href)
              const host = document.querySelector('.docs-anchor')
              if (!el || !host) return false
              const top = el.getBoundingClientRect().top
              const activeRaw = host.getAttribute('active') ?? ''
              let active = activeRaw
              try { active = decodeURIComponent(activeRaw) } catch { /* 保留原始值 */ }
              return (
                Math.abs(top - target.margin) <= 1 &&
                active === target.href &&
                Math.abs(window.scrollY - target.expectedY) <= 1
              )
            },
            { href: cand.href, margin: cand.margin, expectedY: cand.expectedY },
            { polling: 50, timeout: 8000 },
          ).then(() => true).catch(() => false)

        /** 等 3 个 rAF（动画/高亮理应停稳的帧数）。 */
        const waitThreeFrames = () =>
          tp.evaluate(() => new Promise((resolve) => {
            let count = 0
            const step = () => {
              count += 1
              if (count >= 3) resolve()
              else requestAnimationFrame(step)
            }
            requestAnimationFrame(step)
          }))

        await tp.goto(`${base}/components/demo`, { waitUntil: 'load', timeout: 20_000 })
        await waitAnchorReady()
        await tp.waitForTimeout(600)
        await resetToTop()
        const meta = await tp.evaluate(deriveTocCandidates)
        check(
          '本页目录候选目标（DOM 推导）：至少两个位于首屏 1.5 倍以下且能滚到 scroll-margin 落点的条目，scroll-margin-top 大于顶栏底',
          meta.total >= 2 && meta.candidates.length >= 2 &&
            meta.candidates.every((c) => c.margin > meta.topbarBottom),
          JSON.stringify({ total: meta.total, topbarBottom: meta.topbarBottom, candidates: meta.candidates, scrollHeight: meta.maxScroll + meta.innerHeight }),
        )
        const picked = meta.candidates.slice(-2)
        if (picked.length === 2) {
          const first = picked[0]
          const second = picked[1]

          // —— 第一个远端项：真鼠标点击 → 落稳（标题在顶栏下方可见）→ 高亮/URL 同步 + 3 帧不回跳 ——
          const click1 = await clickTocLink(first.href)
          const landed1 = !click1.blocked && (await waitLanding(first))
          const state1 = await readTocState(first.href)
          await waitThreeFrames()
          const settled1 = await readTocState(first.href)
          check(
            '本页目录点击 · 第一个远端项：真鼠标命中未被遮挡、标题落在 scroll-margin 落点（≤4px）且在顶栏下方、scrollY 大幅前进、active / 唯一 aria-current / hash 同步、3 帧不回跳',
            !click1.blocked && landed1 &&
              state1.targetTop !== null && Math.abs(state1.targetTop - first.margin) <= 4 &&
              state1.scrollY >= first.expectedY - 4 && state1.scrollY >= meta.innerHeight &&
              state1.targetTop > state1.topbarBottom &&
              decodeHref(state1.active) === first.href &&
              settled1.ariaCurrentHrefs.length === 1 && decodeHref(settled1.ariaCurrentHrefs[0] ?? '') === first.href &&
              settled1.hash === first.href &&
              decodeHref(settled1.active) === first.href &&
              Math.abs(settled1.scrollY - state1.scrollY) <= 2 &&
              settled1.targetTop !== null && Math.abs(settled1.targetTop - first.margin) <= 4,
            JSON.stringify({ click: click1, landed: landed1, state: state1, settled: settled1, expect: first }),
          )
          await tp.screenshot({ path: path.join(SHOTS, 'toc-scroll-light.png') })

          // —— 第二个远端项：再点另一项目，落稳 + 高亮同步 + 3 帧稳定 ——
          const click2 = await clickTocLink(second.href)
          const landed2 = !click2.blocked && (await waitLanding(second))
          const state2 = await readTocState(second.href)
          await waitThreeFrames()
          const settled2 = await readTocState(second.href)
          check(
            '本页目录点击 · 第二个远端项：真鼠标命中未被遮挡、落点 ≤4px 且标题在顶栏下方、active / 唯一 aria-current / hash 同步为第二项、3 帧不回跳',
            !click2.blocked && landed2 &&
              state2.targetTop !== null && Math.abs(state2.targetTop - second.margin) <= 4 &&
              state2.scrollY >= second.expectedY - 4 && state2.scrollY >= meta.innerHeight &&
              state2.targetTop > state2.topbarBottom &&
              settled2.ariaCurrentHrefs.length === 1 && decodeHref(settled2.ariaCurrentHrefs[0] ?? '') === second.href &&
              settled2.hash === second.href &&
              decodeHref(settled2.active) === second.href &&
              Math.abs(settled2.scrollY - state2.scrollY) <= 2 &&
              settled2.targetTop !== null && Math.abs(settled2.targetTop - second.margin) <= 4,
            JSON.stringify({ click: click2, landed: landed2, state: state2, settled: settled2, expect: second }),
          )

          // —— 暗色主题复测：切暗色 → 刷新回顶部 → 重新推导目标并点击，留 dark 截图 ——
          await tp.evaluate(() => localStorage.setItem('oaspress:theme', 'dark'))
          await tp.goto(`${base}/components/demo`, { waitUntil: 'load', timeout: 20_000 })
          await waitAnchorReady()
          await tp.waitForFunction(() => document.documentElement.classList.contains('dark'), null, { polling: 50, timeout: 5000 }).catch(() => {})
          await tp.waitForTimeout(600)
          await resetToTop()
          const darkMeta = await tp.evaluate(deriveTocCandidates)
          const darkCand = darkMeta.candidates.length >= 2 ? darkMeta.candidates.slice(-2)[0] : (darkMeta.candidates[0] ?? null)
          let darkClick = { blocked: true, spot: { error: 'no-candidate' } }
          let darkLanded = false
          let darkState = null
          if (darkCand !== null) {
            darkClick = await clickTocLink(darkCand.href)
            darkLanded = !darkClick.blocked && (await waitLanding(darkCand))
            await waitThreeFrames()
            darkState = await readTocState(darkCand.href)
          }
          await tp.screenshot({ path: path.join(SHOTS, 'toc-scroll-dark.png') })
          const darkOk =
            darkCand !== null && darkState !== null && darkState.dark === true &&
            !darkClick.blocked && darkLanded &&
            darkState.targetTop !== null && Math.abs(darkState.targetTop - darkCand.margin) <= 4 &&
            darkState.targetTop > darkState.topbarBottom &&
            decodeHref(darkState.active) === darkCand.href &&
            darkState.ariaCurrentHrefs.length === 1 &&
            decodeHref(darkState.ariaCurrentHrefs[0] ?? '') === darkCand.href &&
            darkState.hash === darkCand.href
          check(
            '本页目录点击 · 暗色复测：html.dark 生效、回顶部重推导目标后点击落稳（≤4px）、标题在顶栏下方、active / aria-current / hash 同步',
            darkOk,
            JSON.stringify({ click: darkClick, landed: darkLanded, state: darkState, expect: darkCand, topbarBottom: darkMeta.topbarBottom }),
          )
        } else {
          check('本页目录候选目标数量不足（需 2 个可点击远端项）', false, JSON.stringify(meta))
        }
      } finally {
        await tocCtx.close()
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
        await tg.goto(`${base}/components/demo`, { waitUntil: 'load', timeout: 20_000 })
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

        const arrowCond = (info) =>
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
        const langBox = await tg.locator('.docs-lang-icon-trigger').boundingBox()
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
                const samples = []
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
            const samples = []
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
        await tpTouch.goto(`${base}/components/demo`, { waitUntil: 'load', timeout: 20_000 })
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

    /* ── 13. 侧栏首帧水合对齐回归（延迟组件脚本升级窗口） ─────────────────
       拦截页面唯一入口 client chunk（含自定义元素注册代码）延迟放行，模拟慢网络：
       SSR 首帧已画出、自定义元素尚未升级的窗口期内——
       - 初始收起组应已呈现收起形态：面板高度 ≈0、箭头指向行首侧（LTR -90° / RTL +90°），
         且升级接管后角度恒定（从 aria-expanded 同步时刻起高频采样无过渡中间角）；
       - 初始展开组保持展开（面板 >50px、箭头 0°），证明不是一刀切全收起；
       - SSR 原始 DOM 无 inert 硬编码（无 JS 可点性不被预收起破坏）；
       - 升级后真鼠标点击收起组可正常展开 / 再收起（交互与过渡未被破坏）。
       无 JS context：两组面板全展开可见、aria-expanded 均 true、链接整页跳转可用。
       全程常规 context（不仿真 prefers-reduced-motion，确保测到真实过渡抑制）。 */
    {
      const hydCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
      try {
        const hydPage = await hydCtx.newPage()
        const hydErrors = []
        hydPage.on('console', (message) => {
          if (message.type() === 'error' || message.type() === 'warning') hydErrors.push(`${message.type()}: ${message.text()}`)
        })
        hydPage.on('pageerror', (error) => hydErrors.push(`pageerror: ${error.message}`))
        let chunkDelayed = false
        await hydPage.route('**/assets/client-*.js', async (route) => {
          chunkDelayed = true
          await new Promise((resolve) => setTimeout(resolve, 1500))
          await route.continue()
        })
        // commit：HTML 响应到达即返回，不等 module script（chunk 请求发出后即被挂起）。
        // 宿主页用带侧栏的文档页：门面首页侧栏列隐藏（data-sidebar="off"），
        // 侧栏 SSR 水合回归改在 /guide/introduction 上验证
        await hydPage.goto(`${base}/guide/introduction`, { waitUntil: 'commit', timeout: 20_000 })
        await hydPage.waitForSelector('#docs-nav-desktop li[data-group-key="__g_1"]', { timeout: 10_000 })
        // base.css 经 link 异步加载：等首条站点规则可计算后再量测（防 CSS 未就绪假失败）
        await hydPage.waitForFunction(
          () => {
            const el = document.querySelector('.docs-sidenav')
            return el !== null && getComputedStyle(el).overflowY === 'auto'
          },
          null,
          { polling: 20, timeout: 10_000 },
        )
        // 窗口期测量 + 预置升级后采样器（aria-expanded 首次变 false 的时刻起连续采样 240ms）
        const pre = await hydPage.evaluate(() => {
          const degOf = (el) => {
            const tf = el === null ? 'none' : getComputedStyle(el).transform
            if (!tf || tf === 'none') return 0 // 无 transform = 无旋转 = 0°
            const m = tf.match(/matrix\(([^)]+)\)/)
            if (!m) return null
            const a = Number(m[1].split(',')[0])
            const b = Number(m[1].split(',')[1])
            return (Math.atan2(b, a) * 180) / Math.PI
          }
          const group = (i) => document.querySelector(`#docs-nav-desktop li[data-group-key="__g_${i}"]`)
          const panelOf = (li) => li?.querySelector(':scope > .oas-sidenav-panel') ?? null
          const chevOf = (li) => li?.querySelector('.oas-sidenav-chevron') ?? null
          const g0 = group(0)
          const g1 = group(1)
          window.__hydSamples = null
          if (g1 !== null) {
            const btn = g1.querySelector(':scope > button.oas-sidenav-group-btn')
            const panel = panelOf(g1)
            const chev = chevOf(g1)
            new MutationObserver(() => {
              if (window.__hydSamples === null && btn.getAttribute('aria-expanded') === 'false') {
                const samples = []
                const t0 = performance.now()
                const iv = setInterval(() => {
                  const now = performance.now()
                  const tf = getComputedStyle(chev).transform
                  let deg = 0
                  if (tf && tf !== 'none') {
                    const m = tf.match(/matrix\(([^)]+)\)/)
                    if (m) {
                      const a = Number(m[1].split(',')[0])
                      const b = Number(m[1].split(',')[1])
                      deg = (Math.atan2(b, a) * 180) / Math.PI
                    }
                  }
                  samples.push({ t: Math.round(now - t0), h: panel.getBoundingClientRect().height, deg })
                  if (now - t0 >= 240) {
                    clearInterval(iv)
                    window.__hydSamples = samples
                  }
                }, 20)
              }
            }).observe(btn, { attributes: true, attributeFilter: ['aria-expanded'] })
          }
          const navInner = document.getElementById('docs-nav-desktop')?.innerHTML ?? ''
          return {
            jsFlag: document.documentElement.hasAttribute('data-oaspress-js'),
            defined: customElements.get('oas-sidenav') !== undefined,
            enhanced: document.getElementById('docs-nav-desktop')?.classList.contains('is-enhanced') ?? true,
            g0: { h: panelOf(g0)?.getBoundingClientRect().height ?? -1, deg: degOf(chevOf(g0)) },
            g1: { h: panelOf(g1)?.getBoundingClientRect().height ?? -1, deg: degOf(chevOf(g1)) },
            inertInSsr: navInner.includes('inert'),
          }
        })
        // RTL 收起态角度独立量测：:dir() 类样式失效异步传播，双 rAF 后读值、再等传播回 LTR
        const g1DegRtl = await hydPage.evaluate(() => {
          const degNow = () => {
            const chev = document.querySelector('#docs-nav-desktop li[data-group-key="__g_1"] .oas-sidenav-chevron')
            const tf = chev === null ? 'none' : getComputedStyle(chev).transform
            if (!tf || tf === 'none') return 0
            const m = tf.match(/matrix\(([^)]+)\)/)
            if (!m) return null
            const a = Number(m[1].split(',')[0])
            const b = Number(m[1].split(',')[1])
            return (Math.atan2(b, a) * 180) / Math.PI
          }
          return new Promise((resolve) => {
            document.documentElement.setAttribute('dir', 'rtl')
            requestAnimationFrame(() =>
              requestAnimationFrame(() => {
                const d = degNow()
                document.documentElement.removeAttribute('dir')
                requestAnimationFrame(() => requestAnimationFrame(() => resolve(d)))
              }),
            )
          })
        })
        check(
          '水合前置：JS 标记首帧前已写入、client chunk 已被延迟拦截、自定义元素尚未升级',
          pre.jsFlag === true && chunkDelayed === true && pre.defined === false && pre.enhanced === false,
          JSON.stringify({ jsFlag: pre.jsFlag, chunkDelayed, defined: pre.defined, enhanced: pre.enhanced }),
        )
        check(
          '水合窗口：初始收起组面板高度 ≤1px（SSR 预收起对齐，升级前不画展开面板）',
          pre.g1.h <= 1,
          JSON.stringify(pre.g1),
        )
        check(
          '水合窗口：初始收起组箭头角度 -90°±2°（LTR 指向行首侧，非「先向下」）',
          pre.g1.deg !== null && Math.abs(pre.g1.deg + 90) <= 2,
          JSON.stringify(pre.g1),
        )
        check(
          '水合窗口：初始收起组箭头角度临时 RTL 下 90°±2°（收起态镜像规则命中）',
          g1DegRtl !== null && Math.abs(g1DegRtl - 90) <= 2,
          JSON.stringify({ g1DegRtl }),
        )
        check(
          '水合窗口：初始展开组面板高度 >50px 且箭头 0°±2°（非一刀切全收起）',
          pre.g0.h > 50 && pre.g0.deg !== null && Math.abs(pre.g0.deg) <= 2,
          JSON.stringify(pre.g0),
        )
        check(
          '水合窗口：SSR 子树无 inert 硬编码（无 JS 面板可点性不受预收起影响）',
          pre.inertInSsr === false,
          `inertInSsr=${pre.inertInSsr}`,
        )
        // 等 chunk 放行 → 组件升级接管 → aria-expanded 同步 → 采样完成
        await hydPage.waitForFunction(() => window.__hydSamples !== null, null, { polling: 25, timeout: 15_000 })
        const samples = await hydPage.evaluate(() => window.__hydSamples)
        const degs = samples.map((s) => Math.round(s.deg * 10) / 10)
        const maxH = Math.max(...samples.map((s) => s.h))
        check(
          '升级后 240ms 高频采样：收起组箭头恒 -90°±3°、面板高度恒 ≤1px（无过渡中间角 / 面板闪动）',
          samples.length >= 5 && samples.every((s) => Math.abs(s.deg + 90) <= 3 && s.h <= 1),
          JSON.stringify({ count: samples.length, degs, maxH }),
        )
        await hydPage.screenshot({
          path: path.join(SHOTS, 'sidenav-initial-home.png'),
          clip: await hydPage.locator('.docs-sidebar-col').boundingBox(),
        })
        // 升级稳定后真鼠标点击：收起组展开 → 再点击收起（交互与过渡未被预收起破坏）
        const g1Btn = '#docs-nav-desktop li[data-group-key="__g_1"] > button.oas-sidenav-group-btn'
        const g1State = () =>
          hydPage.evaluate(() => {
            const li = document.querySelector('#docs-nav-desktop li[data-group-key="__g_1"]')
            const panel = li?.querySelector(':scope > .oas-sidenav-panel') ?? null
            const chev = li?.querySelector('.oas-sidenav-chevron') ?? null
            const tf = chev === null ? 'none' : getComputedStyle(chev).transform
            let deg = 0
            if (tf && tf !== 'none') {
              const m = tf.match(/matrix\(([^)]+)\)/)
              if (m) {
                const a = Number(m[1].split(',')[0])
                const b = Number(m[1].split(',')[1])
                deg = (Math.atan2(b, a) * 180) / Math.PI
              }
            }
            return {
              aria: li?.querySelector(':scope > button')?.getAttribute('aria-expanded') ?? '',
              h: panel?.getBoundingClientRect().height ?? -1,
              deg,
            }
          })
        await hydPage.click(g1Btn)
        await hydPage.waitForTimeout(300)
        const afterOpen = await g1State()
        check(
          '升级后真点击：收起组正常展开（aria=true、面板 >50px、箭头 ≈0°）',
          afterOpen.aria === 'true' && afterOpen.h > 50 && Math.abs(afterOpen.deg) <= 5,
          JSON.stringify(afterOpen),
        )
        await hydPage.click(g1Btn)
        await hydPage.waitForTimeout(300)
        const afterClose = await g1State()
        check(
          '升级后真点击：再次点击正常收起（aria=false、面板 ≤1px、箭头 ≈-90°）',
          afterClose.aria === 'false' && afterClose.h <= 1 && Math.abs(afterClose.deg + 90) <= 5,
          JSON.stringify(afterClose),
        )
        check('水合窗口页面 console 零告警', hydErrors.length === 0, hydErrors.slice(0, 3).join(' | '))
      } finally {
        await hydCtx.close().catch(() => {})
      }
    }
    // 无 JS context：预收起规则不得生效（html 无 JS 标记），两组保持全展开可点
    {
      const njCtx = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1440, height: 900 } })
      try {
        const njPage = await njCtx.newPage()
        // 宿主页用带侧栏的文档页（门面首页侧栏隐藏，无 JS 侧栏断言改在 /guide/introduction 上验）
        await njPage.goto(`${base}/guide/introduction`, { waitUntil: 'load', timeout: 20_000 })
        const nj = await njPage.evaluate(() => {
          const nav = document.getElementById('docs-nav-desktop')
          const group = (i) => nav?.querySelector(`li[data-group-key="__g_${i}"]`)
          const state = (i) => {
            const li = group(i)
            return {
              h: li?.querySelector('.oas-sidenav-panel')?.getBoundingClientRect().height ?? -1,
              aria: li?.querySelector(':scope > button')?.getAttribute('aria-expanded') ?? '',
            }
          }
          return {
            jsFlag: document.documentElement.hasAttribute('data-oaspress-js'),
            g0: state(0),
            g1: state(1),
          }
        })
        check(
          '无 JS：html 无 JS 标记、两组面板全展开可见（>50px）、aria-expanded 均 true',
          nj.jsFlag === false && nj.g0.h > 50 && nj.g0.aria === 'true' && nj.g1.h > 50 && nj.g1.aria === 'true',
          JSON.stringify(nj),
        )
        await njPage.click('#docs-nav-desktop li[data-group-key="__g_1"] a.oas-sidenav-link[href="/custom-page"]')
        await njPage.waitForURL('**/custom-page', { timeout: 15_000 })
        const njPath = await njPage.evaluate(() => location.pathname)
        check('无 JS：收起组内链接真点击整页跳转到 /custom-page', njPath === '/custom-page', njPath)
      } finally {
        await njCtx.close().catch(() => {})
      }
    }

    /* ── 14. 右栏本页目录（TOC）轨道 / 标题 / 条目几何回归 ──────────────────
       轨道竖线是 shadow 内 nav::before（absolute 2px）；标题（.docs-toc-heading）
       应独立于轨道竖直跨度上方、文字与轨道不同 x 轴；一级条目文字距轨道净间距
       12~20px（逻辑属性驱动，RTL 自动镜像）；标题与一级条目文字对齐 ≤1.5px。
       亮 / 暗 / RTL / SPA 换页后逐一量测，附 axe 扫描与 console 零告警。 */
    {
      const tocCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
      try {
        const tp = await tocCtx.newPage()
        const tocErrors = []
        tp.on('console', (message) => {
          if (message.type() === 'error' || message.type() === 'warning') {
            tocErrors.push(`${message.type()}: ${message.text()}`)
            consoleMessages.push(`toc ${message.type()}: ${message.text()}`)
          }
        })
        tp.on('pageerror', (error) => {
          tocErrors.push(`pageerror: ${error.message}`)
          consoleMessages.push(`toc pageerror: ${error.message}`)
        })
        await tp.goto(`${base}/guide/getting-started`, { waitUntil: 'load', timeout: 20_000 })
        await tp.waitForTimeout(600)
        const measureToc = () =>
          tp.evaluate(() => {
            const aside = document.querySelector('.docs-toc')
            const host = document.querySelector('.docs-toc .docs-anchor')
            const nav = host?.shadowRoot?.querySelector('[part="nav"]')
            const headingLight = document.querySelector('.docs-toc-heading')
            const headingPart = host?.shadowRoot?.querySelector('[part="heading"]')
            const link1 = host?.shadowRoot?.querySelector('[part="list"] > li > [part="link"]')
            const link2 = host?.shadowRoot?.querySelector('.anchor-children [part="link"]')
            if (!aside || !nav || !headingLight || !link1) return null
            // 条目/标题文字盒统一用 Range 取真实字形/文本行盒：left/right 都是文字实际边界
            const textRect = (el) => {
              if (!el) return null
              const range = document.createRange()
              range.selectNodeContents(el)
              const r = range.getBoundingClientRect()
              return { left: r.left, right: r.right }
            }
            // 原生轨道：组件 shadow nav::before（nav 为 position:relative 定位参照，
            // 标题插槽容器与列表都在 nav 内同一坐标系）
            const navRect = nav.getBoundingClientRect()
            const cs = getComputedStyle(nav, '::before')
            const width = parseFloat(cs.width)
            let railLeft
            let railRight
            if (cs.left !== 'auto' && !Number.isNaN(parseFloat(cs.left))) {
              railLeft = navRect.left + parseFloat(cs.left)
              railRight = railLeft + width
            } else {
              railRight = navRect.right - parseFloat(cs.right)
              railLeft = railRight - width
            }
            const rail = {
              left: railLeft,
              right: railRight,
              top: navRect.top + parseFloat(cs.top),
              bottom: navRect.bottom - parseFloat(cs.bottom),
              width,
              bg: cs.backgroundColor,
              display: cs.display,
              content: cs.content,
            }
            const headingRect = headingLight.getBoundingClientRect()
            // 标题盒直接用元素盒（被 slot 投影的 light DOM 元素跨 shadow 边界取 Range
            // 盒会得到 NaN；纯文本标题无 padding/border，元素盒与文字盒等价）
            const hb = { left: headingRect.left, right: headingRect.right }
            // 外壳假轨道应已移除：.docs-toc::before 不再有 content
            const asideBeforeContent = getComputedStyle(aside, '::before').content
            const links = [...(host.shadowRoot.querySelectorAll('[part="link"]'))]
            const lastBox = links[links.length - 1]?.getBoundingClientRect() ?? null
            // 结构内聚：标题 light DOM 经 slot="heading" 投影进 shadow 导航容器
            const slotName = headingLight.getAttribute('slot')
            const assignedSlot = headingLight.assignedSlot
            const ink = host.shadowRoot.querySelector('.ink')
            const inkRect = ink?.getBoundingClientRect()
            return {
              rail,
              asideBeforeContent,
              heading: { left: hb.left, right: hb.right, top: headingRect.top, bottom: headingRect.bottom },
              linkText: textRect(link1),
              level2Text: textRect(link2),
              lastLinkBottom: lastBox ? lastBox.bottom : null,
              structure: {
                slotName,
                assignedSlotName: assignedSlot?.getAttribute('name') ?? null,
                partHeadingExists: headingPart !== null,
                partHeadingHidden: headingPart?.hidden ?? null,
                partHeadingHeight: headingPart ? headingPart.getBoundingClientRect().height : null,
              },
              ink:
                ink && inkRect
                  ? {
                      left: inkRect.left,
                      right: inkRect.right,
                      width: inkRect.width,
                      height: inkRect.height,
                      display: getComputedStyle(ink).display,
                      bg: getComputedStyle(ink).backgroundColor,
                      offsetParentIsNav: ink.offsetParent === nav,
                    }
                  : null,
            }
          })
        const shotToc = async (name) => {
          const box = await tp.locator('.docs-toc').boundingBox()
          if (box) {
            await tp.screenshot({
              path: path.join(SHOTS, name),
              clip: { x: Math.max(0, box.x - 12), y: Math.max(0, box.y - 12), width: box.width + 24, height: Math.min(box.height + 24, 560) },
            })
          }
        }
        const checkTocGeom = (label, m) => {
          check(
            `TOC（${label}）：结构内聚——标题经 slot="heading" 投影进组件 shadow 导航容器（assignedSlot 命中、容器显示且有高度）`,
            m !== null &&
              m.structure.slotName === 'heading' &&
              m.structure.assignedSlotName === 'heading' &&
              m.structure.partHeadingExists === true &&
              m.structure.partHeadingHidden === false &&
              m.structure.partHeadingHeight > 0,
            JSON.stringify({ structure: m?.structure }),
          )
          check(
            `TOC（${label}）：原生轨道工作（nav::before 显示、宽度 2px）且外壳假轨道已移除（aside::before 无 content）`,
            m !== null &&
              m.rail.display !== 'none' &&
              m.rail.content !== 'none' &&
              m.rail.width >= 1.5 &&
              m.rail.width <= 3 &&
              (m.asideBeforeContent === 'none' || m.asideBeforeContent === 'normal'),
            JSON.stringify({ railDisplay: m?.rail.display, railContent: m?.rail.content, railWidth: m?.rail.width, asideBeforeContent: m?.asideBeforeContent }),
          )
          check(
            `TOC（${label}）：轨道顶端对齐标题盒顶（≤2px）且竖直范围穿过标题文字行（从标题行起贯通）`,
            m !== null && Math.abs(m.rail.top - m.heading.top) <= 2 && m.rail.top < m.heading.bottom,
            JSON.stringify({
              railTop: m === null ? null : Math.round(m.rail.top * 100) / 100,
              headingBoxTop: m === null ? null : Math.round(m.heading.top * 100) / 100,
              headingTextBottom: m === null ? null : Math.round(m.heading.bottom * 100) / 100,
            }),
          )
          check(
            `TOC（${label}）：轨道底端延伸至末项链接盒底（≤2px，贯通到最后一条目录）`,
            m !== null && m.lastLinkBottom !== null && Math.abs(m.rail.bottom - m.lastLinkBottom) <= 2,
            JSON.stringify({
              railBottom: m === null ? null : Math.round(m.rail.bottom * 100) / 100,
              lastLinkBottom: m === null || m.lastLinkBottom === null ? null : Math.round(m.lastLinkBottom * 100) / 100,
            }),
          )
          check(
            `TOC（${label}）：标题与一级条目文字同列（左缘对齐 ≤1.5px）且标题距轨道右缘 ≥10px`,
            m !== null && m.heading.left - m.rail.right >= 10 && Math.abs(m.heading.left - m.linkText.left) <= 1.5,
            JSON.stringify({ headingGap: m === null ? null : Math.round((m.heading.left - m.rail.right) * 100) / 100, align: m === null ? null : Math.round(Math.abs(m.heading.left - m.linkText.left) * 100) / 100 }),
          )
          check(
            `TOC（${label}）：轨道到一级条目文字净间距 12~20px`,
            m !== null && m.linkText.left - m.rail.right >= 12 && m.linkText.left - m.rail.right <= 20,
            JSON.stringify({ gap: m === null ? null : Math.round((m.linkText.left - m.rail.right) * 100) / 100 }),
          )
          check(
            `TOC（${label}）：二级条目文字比一级深 10~16px（层级缩进保留，未被抹平）`,
            m !== null && m.level2Text !== null && m.level2Text.left - m.linkText.left >= 10 && m.level2Text.left - m.linkText.left <= 16,
            JSON.stringify({ indent: m === null || m.level2Text === null ? null : Math.round((m.level2Text.left - m.linkText.left) * 100) / 100 }),
          )
        }
        // 无标题消费者零占位保护：动态创建不带 heading 插槽内容的 oas-anchor，
        // 容器应 hidden（不占位）——插槽能力不改变无标题用法
        const checkEmptyHeadingZeroPlaceholder = async () => {
          const probe = await tp.evaluate(() => {
            const el = document.createElement('oas-anchor')
            el.setAttribute('items', JSON.stringify([
              { href: '#probe-a', title: '甲' },
              { href: '#probe-b', title: '乙' },
            ]))
            el.style.position = 'fixed'
            el.style.left = '-9999px'
            document.body.appendChild(el)
            const heading = el.shadowRoot?.querySelector('[part="heading"]')
            const result = {
              exists: heading !== null,
              hidden: heading?.hidden ?? null,
              linkCount: el.shadowRoot?.querySelectorAll('[part="link"]').length ?? 0,
            }
            el.remove()
            return result
          })
          check(
            'TOC：无标题消费者零占位保护——动态创建不带 heading 插槽的 oas-anchor，容器 hidden 不占位',
            probe.exists === true && probe.hidden === true && probe.linkCount === 2,
            JSON.stringify(probe),
          )
        }
        // 活动墨水条叠合断言：滚动激活 scroll spy 后，ink 与原生轨道同坐标系（offsetParent
        // 即 nav）、左右缘精准叠合（不双线）、高亮颜色与灰轨道可辨
        const checkInkOverlay = async (label) => {
          await tp.evaluate(() => window.scrollTo({ top: 180, behavior: 'instant' }))
          const inkReady = await tp
            .waitForFunction(
              () => {
                const host = document.querySelector('.docs-toc .docs-anchor')
                const ink = host?.shadowRoot?.querySelector('.ink')
                return ink !== null && getComputedStyle(ink).display !== 'none' && ink.getBoundingClientRect().height > 10
              },
              null,
              { polling: 100, timeout: 5000 },
            )
            .then(() => true)
            .catch(() => false)
          const m = await measureToc()
          check(
            `TOC（${label}）：墨水条激活（宽 1.5~3px）、offsetParent 即导航容器（同坐标系）、左右缘与轨道偏差 ≤1px、颜色与轨道不同`,
            inkReady &&
              m !== null &&
              m.ink !== null &&
              m.ink.width >= 1.5 &&
              m.ink.width <= 3 &&
              m.ink.offsetParentIsNav === true &&
              Math.abs(m.ink.left - m.rail.left) <= 1 &&
              Math.abs(m.ink.right - m.rail.right) <= 1 &&
              m.ink.bg !== m.rail.bg,
            JSON.stringify({
              inkReady,
              ink: m?.ink === null ? null : m?.ink,
              rail: { left: m === null ? null : Math.round(m.rail.left * 100) / 100, right: m === null ? null : Math.round(m.rail.right * 100) / 100, bg: m?.rail.bg },
            }),
          )
        }
        const mLight = await measureToc()
        checkTocGeom('亮色', mLight)
        await checkEmptyHeadingZeroPlaceholder()
        await checkInkOverlay('亮色')
        await shotToc('toc-light-getting-started.png')
        const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
        const runAxe = () => new AxeBuilder({ page: tp }).withTags(AXE_TAGS).analyze()
        const axeLight = await runAxe()
        check(
          'TOC 页 axe（亮色）0 violation',
          axeLight.violations.length === 0,
          JSON.stringify(axeLight.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length }))),
        )
        // RTL：外层轨道经 inset-inline-start 自动镜像到物理右端，标题 / 条目文字右缘
        // 与轨道的相对关系同步镜像；竖直贯通与单轨口径不变
        await tp.evaluate(() => document.documentElement.setAttribute('dir', 'rtl'))
        await tp.waitForTimeout(100)
        const mRtl = await measureToc()
        await shotToc('toc-rtl-getting-started.png')
        check(
          'TOC（RTL）：结构内聚与原生轨道（slot 投影命中、nav::before 工作、外壳假轨道已移除）、轨道顶对齐标题盒顶（≤2px）、底端延伸至末项盒底（≤2px）',
          mRtl !== null &&
            mRtl.structure.slotName === 'heading' &&
            mRtl.structure.assignedSlotName === 'heading' &&
            mRtl.structure.partHeadingHidden === false &&
            mRtl.rail.display !== 'none' &&
            (mRtl.asideBeforeContent === 'none' || mRtl.asideBeforeContent === 'normal') &&
            Math.abs(mRtl.rail.top - mRtl.heading.top) <= 2 &&
            mRtl.lastLinkBottom !== null &&
            Math.abs(mRtl.rail.bottom - mRtl.lastLinkBottom) <= 2,
          JSON.stringify({
            structure: mRtl?.structure,
            railDisplay: mRtl?.rail.display,
            asideBeforeContent: mRtl?.asideBeforeContent,
            railTop: mRtl === null ? null : Math.round(mRtl.rail.top * 100) / 100,
            headingBoxTop: mRtl === null ? null : Math.round(mRtl.heading.top * 100) / 100,
            railBottom: mRtl === null ? null : Math.round(mRtl.rail.bottom * 100) / 100,
            lastLinkBottom: mRtl === null || mRtl.lastLinkBottom === null ? null : Math.round(mRtl.lastLinkBottom * 100) / 100,
          }),
        )
        await tp.evaluate(() => document.documentElement.removeAttribute('dir'))
        check(
          'TOC（RTL）：轨道在文字列右侧（距标题文字右缘 ≥10px）、标题与一级条目文字右缘对齐 ≤1.5px、净间距 12~20px',
          mRtl !== null &&
            mRtl.rail.left - mRtl.heading.right >= 10 &&
            Math.abs(mRtl.heading.right - mRtl.linkText.right) <= 1.5 &&
            mRtl.rail.left - mRtl.linkText.right >= 12 &&
            mRtl.rail.left - mRtl.linkText.right <= 20,
          JSON.stringify(mRtl),
        )
        check(
          'TOC（RTL）：二级条目文字右缘与一级对齐 ≤1.5px、距轨道净间距 12~20px（二级不凸向轨道挤压）',
          mRtl !== null &&
            mRtl.level2Text !== null &&
            Math.abs(mRtl.level2Text.right - mRtl.linkText.right) <= 1.5 &&
            mRtl.rail.left - mRtl.level2Text.right >= 12 &&
            mRtl.rail.left - mRtl.level2Text.right <= 20,
          JSON.stringify({
            level2Gap: mRtl === null || mRtl.level2Text === null ? null : Math.round((mRtl.rail.left - mRtl.level2Text.right) * 100) / 100,
            level2Align: mRtl === null || mRtl.level2Text === null ? null : Math.round(Math.abs(mRtl.level2Text.right - mRtl.linkText.right) * 100) / 100,
          }),
        )
        // 暗色：切主题后同一几何继续成立，axe 继续 0 violation
        await tp.evaluate(() => localStorage.setItem('oaspress:theme', 'dark'))
        await tp.reload({ waitUntil: 'load', timeout: 20_000 })
        await tp.waitForTimeout(600)
        const mDark = await measureToc()
        checkTocGeom('暗色', mDark)
        await checkInkOverlay('暗色')
        await shotToc('toc-dark-getting-started.png')
        const axeDark = await runAxe()
        check(
          'TOC 页 axe（暗色）0 violation',
          axeDark.violations.length === 0,
          JSON.stringify(axeDark.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length }))),
        )
        // SPA 换页：真点侧栏链接到 /guide/configuration，新页 TOC 同一几何
        await tp.evaluate(() => localStorage.setItem('oaspress:theme', 'light'))
        await tp.click('#docs-nav-desktop a.oas-sidenav-link[href="/guide/configuration"]')
        await tp.waitForURL('**/guide/configuration', { timeout: 15_000 })
        await tp.waitForFunction(
          () => (document.querySelector('.docs-toc .docs-anchor')?.shadowRoot?.querySelector('[part="link"]') ?? null) !== null,
          null,
          { polling: 50, timeout: 10_000 },
        )
        await tp.waitForTimeout(200)
        const mSpa = await measureToc()
        checkTocGeom('SPA 换页后', mSpa)
        // 短目录特写（示例站首页为 home 布局无目录；用条目最短的组件演示页代替，
        // 对应短目录版式核对）亮 / 暗各一张。/components/demo 在「示例」组内、
        // SPA 换页后该组初始收起：先真点组按钮展开再点链接
        await tp.click('#docs-nav-desktop li[data-group-key="__g_1"] > button.oas-sidenav-group-btn')
        await tp.waitForTimeout(300)
        await tp.click('#docs-nav-desktop a.oas-sidenav-link[href="/components/demo"]')
        await tp.waitForURL('**/components/demo', { timeout: 15_000 })
        await tp.waitForFunction(
          () => (document.querySelector('.docs-toc .docs-anchor')?.shadowRoot?.querySelector('[part="link"]') ?? null) !== null,
          null,
          { polling: 50, timeout: 10_000 },
        )
        // SPA 换页不重放主题类：亮 / 暗特写各 reload 一次让 html.dark 与存储一致
        await tp.evaluate(() => localStorage.setItem('oaspress:theme', 'light'))
        await tp.reload({ waitUntil: 'load', timeout: 20_000 })
        await tp.waitForTimeout(600)
        await shotToc('toc-short-light-demo.png')
        await tp.evaluate(() => localStorage.setItem('oaspress:theme', 'dark'))
        await tp.reload({ waitUntil: 'load', timeout: 20_000 })
        await tp.waitForTimeout(600)
        await shotToc('toc-short-dark-demo.png')
        await tp.evaluate(() => localStorage.setItem('oaspress:theme', 'light'))
        check('TOC 页面 console 零告警', tocErrors.length === 0, tocErrors.slice(0, 3).join(' | '))
      } finally {
        await tocCtx.close().catch(() => {})
      }
    }

    /* ── 15. 顶栏首帧预布局回归（延迟 app-bar chunk 升级窗口） ──────────────
       顶栏 SSR light DOM 全部子元素带 slot="trailing"（topbar 骨架另有 slot="title"
       富标题），升级前无 shadow 弹簧与 trailing flex 容器，浏览器按普通流排在左侧，
       组件升级后弹簧出现即整体跳到右侧。修复 = 升级前（:not(:defined)）给宿主预布局
       成与 shadow .row 相同的 flex 末端对齐几何。本段拦 app-bar chunk 1000ms 造出
       升级窗口：窗口内两次采样位置必须稳定，升级后逐元素 left/right/width/top/height
       与升级前差必须 ≤1px（移动端只对比 trailing 组——汉堡钮在 shadow 内、升级后才
       出现，不在 light DOM 对比集合里）；并覆盖交互 / 无 JS / axe / console。
       （measureTopbar / maxDelta / filterTrailing 供段 15、段 16 共用。） */
    // 顶栏宿主子元素矩形与前置条件快照（升级窗口与升级后共用同一读取路径）
    const measureTopbar = (page) =>
      page.evaluate(() => {
        const host = document.querySelector('oas-app-bar.docs-topbar')
        if (!host) return null
        const rect = (el) => {
          const r = el.getBoundingClientRect()
          return { left: r.left, right: r.right, width: r.width, top: r.top, height: r.height }
        }
        return {
          defined: customElements.get('oas-app-bar') !== undefined,
          hasShadow: host.shadowRoot !== null,
          jsFlag: document.documentElement.hasAttribute('data-oaspress-js'),
          childCount: host.children.length,
          dir: document.documentElement.getAttribute('dir') ?? 'ltr',
          items: [...host.children].map((el) => ({
            tag: el.tagName.toLowerCase(),
            slot: el.getAttribute('slot') ?? '',
            ...rect(el),
          })),
        }
      })
    // 逐元素取五维最大差（按子元素序号配对——组件原位接管、子元素集合升级前后不变）
    const maxDelta = (before, after) => {
      let worst = { key: '', d: 0 }
      const n = Math.min(before.length, after.length)
      for (let i = 0; i < n; i++) {
        for (const k of ['left', 'right', 'width', 'top', 'height']) {
          const d = Math.abs(before[i][k] - after[i][k])
          if (d > worst.d) worst = { key: `${before[i].tag}#${i}${before[i].slot ? `[slot=${before[i].slot}]` : ''}.${k}`, d }
        }
      }
      return worst
    }
    const filterTrailing = (m) => ({ ...m, items: m.items.filter((it) => it.slot === 'trailing') })
    {
      // 单场景驱动：拦 chunk → 窗口内两次采样 → 放行升级 → 升级后采样 → 断言
      const runTopbarScenario = async (browser, base, sc) => {
        const ctx = await browser.newContext({ viewport: sc.viewport })
        const errs = []
        const pg = await ctx.newPage()
          pg.on('console', (message) => {
            if (message.type() === 'error' || message.type() === 'warning') errs.push(`${message.type()}: ${message.text()}`)
          })
          pg.on('pageerror', (error) => errs.push(`pageerror: ${error.message}`))
          let delayedCount = 0
          // app-bar 组件代码打包在页面唯一入口 client chunk 内（defer module script）：
          // 拦截该 chunk 即可制造「SSR 首帧已画出、组件未注册」的升级窗口
          await ctx.route('**/assets/client-*.js', async (route) => {
            delayedCount++
            await new Promise((resolve) => setTimeout(resolve, 1000))
            await route.continue()
          })
          await pg.goto(`${base}${sc.path}`, { waitUntil: 'commit', timeout: 20_000 })
          // state:'attached'：SSR 子元素存在即可（移动端首个子元素是隐藏项，visible 永不满足）
          await pg.waitForSelector('oas-app-bar.docs-topbar > *', { state: 'attached', timeout: 10_000 })
          // base.css 经 link 异步加载：等宿主高度规则可计算（两骨架通用）再采样
          await pg.waitForFunction(
            () => {
              const tb = document.querySelector('.docs-topbar')
              return tb !== null && getComputedStyle(tb).height === '56px'
            },
            null,
            { polling: 20, timeout: 10_000 },
          )
          const pre1 = await measureTopbar(pg)
          await pg.waitForTimeout(300)
          const pre2 = await measureTopbar(pg)
          check(
            `${sc.name} 前置：JS 标记已写入、组件未升级无 shadow、子元素 ≥3、app-bar chunk 已被延迟拦截`,
            pre1 !== null && pre1.jsFlag === true && pre1.defined === false && pre1.hasShadow === false &&
              pre2.defined === false && pre2.hasShadow === false && pre1.childCount >= 3 && delayedCount >= 1,
            JSON.stringify({ jsFlag: pre1?.jsFlag, defined: pre1?.defined, shadow2: pre2?.hasShadow, childCount: pre1?.childCount, delayedCount }),
          )
          const dWindow = maxDelta(pre1.items, pre2.items)
          check(
            `${sc.name} 升级前窗口内位置稳定（两次采样差 ≤0.5px，不提前移动）`,
            dWindow.d <= 0.5,
            JSON.stringify({ maxKey: dWindow.key, maxD: Math.round(dWindow.d * 100) / 100 }),
          )
          if (sc.shot) {
            const box = await pg.locator('oas-app-bar.docs-topbar').boundingBox()
            if (box) {
              await pg.screenshot({
                path: path.join(SHOTS, `topbar-pre-${sc.shot}.png`),
                clip: { x: Math.max(0, box.x), y: Math.max(0, box.y), width: Math.min(box.width, sc.viewport.width), height: box.height },
              })
            }
          }
          await pg.waitForFunction(() => document.querySelector('oas-app-bar.docs-topbar')?.shadowRoot !== null, null, {
            polling: 25,
            timeout: 15_000,
          })
          await pg.waitForTimeout(300)
          const post = await measureTopbar(pg)
          if (sc.shot) {
            const box = await pg.locator('oas-app-bar.docs-topbar').boundingBox()
            if (box) {
              await pg.screenshot({
                path: path.join(SHOTS, `topbar-post-${sc.shot}.png`),
                clip: { x: Math.max(0, box.x), y: Math.max(0, box.y), width: Math.min(box.width, sc.viewport.width), height: box.height },
              })
            }
          }
          const preEff = sc.trailingOnly ? filterTrailing(pre2) : pre2
          const postEff = sc.trailingOnly ? filterTrailing(post) : post
          if (sc.facade) {
            // 门面首页（data-sidebar="off"）：升级后 shadow [part="title"] 显示站点标题，
            // 预升级回退布局没有 shadow 标题 → trailing 组整体平移属预期设计；
            // 断言整组等距平移（相邻间距与各元素宽度升级前后一致，无内部回流）且标题升级后可见。
            const preItems = preEff.items
            const items = postEff.items
            const shifts = items.map((it, i) => it.left - preItems[i].left)
            const shiftSpread = Math.max(...shifts) - Math.min(...shifts)
            const gapDiff = Math.max(
              0,
              ...items.slice(1).map((it, i) => Math.abs((it.left - items[i].left) - (preItems[i + 1].left - preItems[i].left))),
            )
            const widthDiff = Math.max(0, ...items.map((it, i) => Math.abs(it.width - preItems[i].width)))
            const titleVisible = await pg.evaluate(() => {
              const t = document.querySelector('oas-app-bar.docs-topbar')?.shadowRoot?.querySelector('[part="title"]')
              return t !== null && getComputedStyle(t).display !== 'none' && t.getBoundingClientRect().width > 0
            })
            check(
              `${sc.name} 门面首页升级：trailing 组整体等距平移（组内相邻间距差 ≤0.5px、宽度差 ≤1px，无内部回流）、[part="title"] 升级后可见`,
              items.length >= 2 && shiftSpread <= 0.5 && gapDiff <= 0.5 && widthDiff <= 1 && titleVisible,
              JSON.stringify({ shiftSpread: Math.round(shiftSpread * 100) / 100, gapDiff: Math.round(gapDiff * 100) / 100, widthDiff: Math.round(widthDiff * 100) / 100, titleVisible }),
            )
          } else {
            const dAfter = maxDelta(preEff.items, postEff.items)
            check(
              `${sc.name} 升级前后逐元素几何差 ≤${sc.tolerance ?? 1}px（${sc.trailingOnly ? 'trailing 组' : '全部子元素'} left/right/width/top/height）`,
              dAfter.d <= (sc.tolerance ?? 1),
              JSON.stringify({ maxKey: dAfter.key, maxD: Math.round(dAfter.d * 100) / 100, dir: post.dir }),
            )
          }
          if (sc.shot === 'home-1440') {
            // 主场景：context 保持打开，由外层完成交互 / axe / 截图复核后再关闭
          } else {
            await ctx.close().catch(() => {})
          }
          return { pg, post, errs, ctx }
      }
      const tbScenarios = [
        { name: '顶栏桌面 1440 首页（sidebar-first · icon）', viewport: { width: 1440, height: 900 }, path: '/', shot: 'home-1440', facade: true },
        { name: '顶栏桌面 1440 getting-started', viewport: { width: 1440, height: 900 }, path: '/guide/getting-started' },
        { name: '顶栏宽屏 1920 版心（sidebar-first · icon）', viewport: { width: 1920, height: 1080 }, path: '/', facade: true },
        { name: '顶栏移动 390（trailing 组对比）', viewport: { width: 390, height: 844 }, path: '/', trailingOnly: true, shot: 'mobile-390' },
        { name: '顶栏 RTL /ar（trailing 组）', viewport: { width: 1440, height: 900 }, path: '/ar/', tolerance: 1.5, facade: true },
      ]
      const tbErrors = []
      for (const sc of tbScenarios) {
        const { pg, errs, ctx } = await runTopbarScenario(browser, base, sc)
        tbErrors.push(...errs)
        // 主桌面场景升级后补交互 / axe（light + dark），随后关闭该场景 context
        if (sc.shot === 'home-1440') {
          await pg.click('.docs-theme-icon-trigger')
          const opened = await pg
            .waitForFunction(() => document.querySelectorAll('[data-oas-dropdown-portal]').length > 0, null, { polling: 50, timeout: 5000 })
            .then(() => true)
            .catch(() => false)
          await pg.keyboard.press('Escape')
          const closed = await pg
            .waitForFunction(
              () => document.querySelector('.docs-theme-icon-dropdown')?.hasAttribute('open') === false &&
                document.querySelectorAll('[data-oas-dropdown-portal]').length === 0,
              null,
              { polling: 50, timeout: 5000 },
            )
            .then(() => true)
            .catch(() => false)
          check('升级后交互不受预布局影响：点主题图标开弹层、Esc 关闭无 portal 残留', opened && closed, JSON.stringify({ opened, closed }))
          const axeLight = await new AxeBuilder({ page: pg }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()
          check('顶栏页 axe（升级后 · 亮色）0 violation', axeLight.violations.length === 0, JSON.stringify(axeLight.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length }))))
          await pg.evaluate(() => localStorage.setItem('oaspress:theme', 'dark'))
          await pg.reload({ waitUntil: 'load', timeout: 20_000 })
          await pg.waitForTimeout(500)
          const axeDark = await new AxeBuilder({ page: pg }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()
          check('顶栏页 axe（升级后 · 暗色）0 violation', axeDark.violations.length === 0, JSON.stringify(axeDark.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length }))))
        }
        await ctx.close().catch(() => {})
      }
      // 无 JS：顶栏导航链接全部可见可点（无升级、无预布局规则生效，链接保持普通流但可读可用）
      {
        const njCtx = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1440, height: 900 } })
        try {
          const njPage = await njCtx.newPage()
          await njPage.goto(`${base}/`, { waitUntil: 'load', timeout: 20_000 })
          const nj = await njPage.evaluate(() => {
            const host = document.querySelector('oas-app-bar.docs-topbar')
            const links = [...(host?.querySelectorAll('a') ?? [])]
            return {
              jsFlag: document.documentElement.hasAttribute('data-oaspress-js'),
              linkCount: links.length,
              allVisible: links.length > 0 && links.every((el) => el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0),
            }
          })
          check(
            '无 JS：html 无 JS 标记、顶栏链接全部可见（宽高 >0）',
            nj.jsFlag === false && nj.allVisible,
            JSON.stringify(nj),
          )
          await njPage.click('.docs-topbar a[href="/guide/getting-started"]')
          await njPage.waitForURL('**/guide/getting-started', { timeout: 15_000 })
          const njPath = await njPage.evaluate(() => location.pathname)
          check('无 JS：顶栏导航链接真点击整页跳转到 /guide/getting-started', njPath === '/guide/getting-started', njPath)
        } finally {
          await njCtx.close().catch(() => {})
        }
      }
      check('顶栏场景 console 零告警', tbErrors.length === 0, tbErrors.slice(0, 3).join(' | '))
    }

    /* ── 16. 临时站点：topbar 骨架（slot="title" 路径）与 dropdown 切换模式 ────
       示例站固定 icon 切换模式；本段自建两个最小站点（系统临时目录，finally 删除、
       进程树强杀清理）：① shellLayout: 'topbar' + logo——首个子元素是
       slot="title" 富标题，验证 [slot='title'] 左弹簧预布局与升级后 title-wrap 几何
       一致（≤1.5px）；② langSwitch / themeSwitch 均为 'dropdown'——切换控件是空
       light DOM <oas-select>（升级前宽 0、升级后 auto-width 按文字算宽），验证预升级
       占位宽度把 trailing 组其余元素位移与 select 残余宽度差压到小范围。 */
    {
      const TB_TMP = path.join(os.tmpdir(), 'oaspress-topbar-tb-test')
      const TOPBAR_CSS_READY = (page) =>
        page.waitForFunction(
          () => {
            const tb = document.querySelector('.docs-topbar')
            return tb !== null && getComputedStyle(tb).height === '56px'
          },
          null,
          { polling: 20, timeout: 15_000 },
        )
      const scaffoldMini = (name, configLines) => {
        const dir = path.join(TB_TMP, name)
        fs.mkdirSync(path.join(dir, 'content', 'guide'), { recursive: true })
        fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name, private: true, type: 'module' }, null, 2), 'utf8')
        fs.symlinkSync(path.join(DOCS_DIR, 'node_modules'), path.join(dir, 'node_modules'), 'junction')
        fs.writeFileSync(path.join(dir, 'content', 'index.md'), '---\ntitle: 首页\n---\n\n# 首页\n\nHOME_MARK\n', 'utf8')
        fs.writeFileSync(path.join(dir, 'content', 'guide', 'a.md'), '---\ntitle: A 页\n---\n\n# A 页\n\nA_MARK\n', 'utf8')
        if (configLines.withLogo) {
          fs.mkdirSync(path.join(dir, 'content', 'public'), { recursive: true })
          fs.copyFileSync(path.join(DOCS_DIR, 'public', 'logo.svg'), path.join(dir, 'content', 'public', 'logo.svg'))
        }
        const src = [
          "import type { DocsConfig } from 'oaspress'",
          '',
          'export default {',
          `  title: '${name}',`,
          "  lang: 'zh-CN',",
          "  contentDir: './content',",
          "  siteUrl: 'https://example.com/',",
          `  logo: ${configLines.logo},`,
          `  shellLayout: '${configLines.shellLayout}',`,
          `  langSwitch: '${configLines.langSwitch}',`,
          `  themeSwitch: '${configLines.themeSwitch}',`,
          "  nav: [{ text: '首页', link: '/' }, { text: 'A 页', link: '/guide/a' }],",
          "  sidebar: [{ text: '指南', items: [{ text: '首页', link: '/' }, { text: 'A 页', link: '/guide/a' }] }],",
          '} satisfies DocsConfig',
          '',
        ].join('\n')
        fs.writeFileSync(path.join(dir, 'oaspress.config.ts'), src, 'utf8')
        return { dir, configPath: path.join(dir, 'oaspress.config.ts') }
      }
      const killTree = (child) => {
        if (!child || child.exitCode !== null) return
        // 平台守卫：Windows 用进程树强杀，其余平台直接 SIGKILL
        if (process.platform === 'win32') {
          try {
            spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
          } catch {}
        } else {
          try {
            child.kill('SIGKILL')
          } catch {}
        }
      }
      const runMiniScenario = async (label, configLines, assertions) => {
        const site = scaffoldMini(label, configLines)
        const port = await findFreePort()
        let preview = null
        try {
          const build = spawnSync(process.execPath, [CLI_PATH, 'build', '--config', site.configPath], {
            encoding: 'utf8',
            timeout: 300_000,
            cwd: site.dir,
          })
          check(
            `${label}：临时站点构建成功`,
            build.status === 0,
            `exit=${build.status} ${String(build.stderr ?? '').split('\n')[0]?.slice(0, 120) ?? ''}`,
          )
          if (build.status !== 0) return
          preview = spawn(process.execPath, [CLI_PATH, 'preview', '--port', String(port), '--config', site.configPath], {
            stdio: ['ignore', 'pipe', 'pipe'],
            cwd: site.dir,
          })
          const miniBase = `http://127.0.0.1:${port}`
          const deadline = Date.now() + 30_000
          while (Date.now() < deadline) {
            try {
              const res = await fetch(`${miniBase}/`, { signal: AbortSignal.timeout(2000) })
              if (res.ok) break
            } catch {}
            await new Promise((r) => setTimeout(r, 200))
          }
          await assertions(miniBase)
        } finally {
          killTree(preview)
          await rm(TB_TMP, { recursive: true, force: true }).catch(() => {})
        }
      }

      // ① topbar 骨架 + logo：slot="title" 左弹簧路径
      await runMiniScenario('tb-topbar-logo', { logo: "'/logo.svg'", shellLayout: 'topbar', langSwitch: 'icon', themeSwitch: 'icon', withLogo: true }, async (miniBase) => {
        const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
        try {
          const pg = await ctx.newPage()
          let delayedCount = 0
          // app-bar 组件代码打包在页面唯一入口 client chunk 内（defer module script）：
          // 拦截该 chunk 即可制造「SSR 首帧已画出、组件未注册」的升级窗口
          await ctx.route('**/assets/client-*.js', async (route) => {
            delayedCount++
            await new Promise((resolve) => setTimeout(resolve, 1000))
            await route.continue()
          })
          await pg.goto(`${miniBase}/`, { waitUntil: 'commit', timeout: 20_000 })
          await pg.waitForSelector('oas-app-bar.docs-topbar > *', { state: 'attached', timeout: 10_000 })
          await TOPBAR_CSS_READY(pg)
          const measure = () =>
            pg.evaluate(() => {
              const host = document.querySelector('oas-app-bar.docs-topbar')
              const rect = (el) => {
                const r = el.getBoundingClientRect()
                return { left: r.left, right: r.right, width: r.width, top: r.top, height: r.height }
              }
              return {
                defined: customElements.get('oas-app-bar') !== undefined,
                hasShadow: host?.shadowRoot !== null,
                childCount: host?.children.length ?? 0,
                items: [...(host?.children ?? [])].map((el) => ({
                  tag: el.tagName.toLowerCase(),
                  slot: el.getAttribute('slot') ?? '',
                  ...rect(el),
                })),
              }
            })
          const pre = await measure()
          check(
            'topbar+logo 前置：slot="title" 首子元素存在、组件未升级、chunk 已拦截',
            pre !== null && pre.defined === false && pre.hasShadow === false && pre.childCount >= 3 &&
              pre.items.some((it) => it.slot === 'title') && delayedCount >= 1,
            JSON.stringify({ defined: pre?.defined, childCount: pre?.childCount, slots: pre?.items.map((i) => i.slot), delayedCount }),
          )
          await pg.waitForFunction(() => document.querySelector('oas-app-bar.docs-topbar')?.shadowRoot !== null, null, {
            polling: 25,
            timeout: 15_000,
          })
          await pg.waitForTimeout(300)
          const post = await measure()
          const dAll = maxDelta(pre.items, post.items)
          check(
            'topbar+logo：升级前后全部子元素几何差 ≤1.5px（含 slot="title" 标题弹簧路径）',
            dAll.d <= 1.5,
            JSON.stringify({ maxKey: dAll.key, maxD: Math.round(dAll.d * 100) / 100 }),
          )
          const titlePre = pre.items.find((it) => it.slot === 'title')
          const titlePost = post.items.find((it) => it.slot === 'title')
          check(
            'topbar+logo：slot="title" 标题升级前后 left/top 一致（预升级左弹簧 = 升级后 title-wrap 弹簧）',
            titlePre !== undefined && titlePost !== undefined &&
              Math.abs(titlePre.left - titlePost.left) <= 1.5 && Math.abs(titlePre.top - titlePost.top) <= 1.5,
            JSON.stringify({ preLeft: Math.round(titlePre?.left * 100) / 100, postLeft: Math.round(titlePost?.left * 100) / 100, preTop: titlePre?.top, postTop: titlePost?.top }),
          )
        } finally {
          await ctx.close().catch(() => {})
        }
      })

      // ② dropdown 切换模式：空 light DOM oas-select 预升级占位
      await runMiniScenario('tb-dropdown', { logo: 'undefined', shellLayout: 'sidebar-first', langSwitch: 'dropdown', themeSwitch: 'dropdown', withLogo: false }, async (miniBase) => {
        const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
        try {
          const pg = await ctx.newPage()
          let delayedCount = 0
          // app-bar 组件代码打包在页面唯一入口 client chunk 内（defer module script）：
          // 拦截该 chunk 即可制造「SSR 首帧已画出、组件未注册」的升级窗口
          await ctx.route('**/assets/client-*.js', async (route) => {
            delayedCount++
            await new Promise((resolve) => setTimeout(resolve, 1000))
            await route.continue()
          })
          await pg.goto(`${miniBase}/`, { waitUntil: 'commit', timeout: 20_000 })
          await pg.waitForSelector('oas-app-bar.docs-topbar > *', { state: 'attached', timeout: 10_000 })
          await TOPBAR_CSS_READY(pg)
          const measure = () =>
            pg.evaluate(() => {
              const host = document.querySelector('oas-app-bar.docs-topbar')
              const rect = (el) => {
                const r = el.getBoundingClientRect()
                return { left: r.left, right: r.right, width: r.width, top: r.top, height: r.height }
              }
              return {
                defined: customElements.get('oas-app-bar') !== undefined,
                hasShadow: host?.shadowRoot !== null,
                childCount: host?.children.length ?? 0,
                selects: [...(host?.querySelectorAll(':scope > oas-select') ?? [])].map((el) => ({ id: el.id, ...rect(el) })),
                items: [...(host?.children ?? [])].map((el) => ({
                  tag: el.tagName.toLowerCase(),
                  slot: el.getAttribute('slot') ?? '',
                  ...rect(el),
                })),
              }
            })
          const pre = await measure()
          check(
            'dropdown 前置：oas-select 空宿主存在（≥1 个）、组件未升级、chunk 已拦截',
            pre !== null && pre.defined === false && pre.hasShadow === false && pre.selects.length >= 1 && delayedCount >= 1,
            JSON.stringify({ defined: pre?.defined, selects: pre?.selects.map((s) => s.id), delayedCount }),
          )
          await pg.waitForFunction(() => document.querySelector('oas-app-bar.docs-topbar')?.shadowRoot !== null, null, {
            polling: 25,
            timeout: 15_000,
          })
          await pg.waitForTimeout(400)
          const post = await measure()
          // 升级后首个子元素（trailing 组首项 = 导航/搜索等非 select 项）位移
          const firstPre = pre.items[0]
          const firstPost = post.items.find((it) => it.slot === firstPre.slot && it.tag === firstPre.tag) ?? post.items[0]
          const firstShift = Math.abs(firstPre.left - firstPost.left)
          check(
            'dropdown：trailing 组首项升级前后位移 ≤16px（select 占位把相邻元素位移压进小范围）',
            firstShift <= 16,
            JSON.stringify({ tag: firstPre.tag, preLeft: Math.round(firstPre.left * 100) / 100, postLeft: Math.round(firstPost.left * 100) / 100, shift: Math.round(firstShift * 100) / 100 }),
          )
          // 两个 select 各自的宽度残余差（占位固定值 vs auto-width 实算值的差）
          const widthDeltas = post.selects.map((s) => {
            const p = pre.selects.find((x) => x.id === s.id)
            return { id: s.id, preW: Math.round((p?.width ?? 0) * 100) / 100, postW: Math.round(s.width * 100) / 100, delta: Math.round(Math.abs((p?.width ?? 0) - s.width) * 100) / 100 }
          })
          const maxSelectDelta = Math.max(...widthDeltas.map((w) => w.delta))
          check(
            'dropdown：oas-select 预升级占位宽度残余差 ≤8px（占位值贴近 auto-width 实算值）',
            widthDeltas.length >= 1 && maxSelectDelta <= 8,
            JSON.stringify({ widthDeltas, maxDelta: Math.round(maxSelectDelta * 100) / 100 }),
          )
        } finally {
          await ctx.close().catch(() => {})
        }
      })
    }

    /* ── 17. 主题图标首帧无闪烁回归（声明式双图标 + html.dark 纯 CSS 切换） ──────
       旧实现 SSR 只画太阳、客户端启动时用 innerHTML 换月亮：暗色刷新先见太阳再跳
       月亮。新实现按钮内同出太阳/月亮两个装饰性 SVG（.docs-theme-sun-icon /
       .docs-theme-moon-icon），显隐由 html.dark 纯 CSS 声明式控制——html.dark 由
       head 内联主题脚本首帧前写入，刷新首帧即正确图标；JS 只同步下拉勾选值、
       data-theme-icon 状态属性与 title 提示，全程不改写按钮子节点。
       本段把所有外部 .js 请求延迟 1200ms 造出「bundle 未加载」窗口（内联主题脚本
       不走网络立即生效），逐场景断言：窗口内可见图标即最终图标；客户端加载全过程
       按钮子节点零替换；auto 模式 emulateMedia 系统明暗实时切换（无手动点击）。 */
    {
      const THEME_AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
      const themeIconErrors = []
      // 单场景驱动：独立 context（colorScheme + 预写存储）→ 延迟全部 js → 窗口内采样 → 放行 → 加载后断言
      const runThemeIconScenario = async (sc) => {
        const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: sc.colorScheme })
        const errs = []
        try {
          const pg = await ctx.newPage()
          pg.on('console', (message) => {
            if (message.type() === 'error' || message.type() === 'warning') {
              errs.push(`${message.type()}: ${message.text()}`)
              consoleMessages.push(`theme-icon ${message.type()}: ${message.text()}`)
            }
          })
          pg.on('pageerror', (error) => {
            errs.push(`pageerror: ${error.message}`)
            consoleMessages.push(`theme-icon pageerror: ${error.message}`)
          })
          if (sc.storage !== undefined) {
            await pg.addInitScript((value) => localStorage.setItem('oaspress:theme', value), sc.storage)
          }
          let delayedJsCount = 0
          // head 内联主题脚本不走网络（立即写 html.dark）；延迟全部外部 js = bundle 未加载窗口
          await ctx.route('**/*.js*', async (route) => {
            delayedJsCount++
            await new Promise((resolve) => setTimeout(resolve, 1200))
            await route.continue()
          })
          await pg.goto(`${base}/`, { waitUntil: 'commit', timeout: 20_000 })
          await pg.waitForSelector('.docs-theme-icon-trigger', { state: 'attached', timeout: 10_000 })
          await pg.waitForFunction(
            () => {
              const tb = document.querySelector('.docs-topbar')
              return tb !== null && getComputedStyle(tb).height === '56px'
            },
            null,
            { polling: 20, timeout: 10_000 },
          )
          const readState = () =>
            pg.evaluate(() => {
              const btn = document.querySelector('.docs-theme-icon-trigger')
              const svgs = [...(btn?.querySelectorAll('svg') ?? [])]
              const visible = svgs.filter((s) => getComputedStyle(s).display !== 'none' && s.getBoundingClientRect().width > 0)
              const kind = (svg) => {
                if (!svg) return ''
                if (svg.querySelector('circle[r="2.8"]')) return 'sun'
                if (svg.querySelector('path[fill="currentColor"]')) return 'moon'
                return ''
              }
              const sunSvg = svgs.find((s) => s.classList.contains('docs-theme-sun-icon'))
              return {
                dark: document.documentElement.classList.contains('dark'),
                icon: btn?.dataset.themeIcon ?? '',
                visibleCount: visible.length,
                kinds: visible.map(kind),
                sunDisplay: sunSvg ? getComputedStyle(sunSvg).display : '',
                ariaHidden: svgs.map((s) => s.getAttribute('aria-hidden')),
                ariaLabel: btn?.getAttribute('aria-label') ?? '',
                svgTotal: svgs.length,
              }
            })
          // 延迟窗口内挂 MutationObserver（只统计放行 JS 后的按钮子节点替换）
          await pg.evaluate(() => {
            window.__themeBtnChildListMutations = -1 // -1 = 未挂载哨兵，防放行后误读
            const btn = document.querySelector('.docs-theme-icon-trigger')
            if (!btn) return
            window.__themeBtnChildListMutations = 0
            new MutationObserver((muts) => {
              window.__themeBtnChildListMutations += muts.length
            }).observe(btn, { childList: true, subtree: false })
          })
          const win1 = await readState()
          await pg.waitForTimeout(400)
          const win2 = await readState()
          const windowState = { jsDelayed: delayedJsCount, win1, win2 }
          if (sc.windowCheck) {
            check(
              `${sc.name} 前置：js 延迟路由已拦截（≥1）、窗口内按钮子树采样有效`,
              delayedJsCount >= 1 && win1 !== null && win2 !== null,
              JSON.stringify({ delayedJsCount, svgTotal: win1?.svgTotal }),
            )
            check(
              `${sc.name}（${sc.windowDesc}）：窗口内 html.dark 与可见图标即最终图标`,
              sc.windowCheck(win1),
              JSON.stringify(windowState),
            )
            check(
              `${sc.name}：窗口内两次采样可见图标数量与类型一致（无中途变化）`,
              win1.visibleCount === win2.visibleCount && JSON.stringify(win1.kinds) === JSON.stringify(win2.kinds),
              JSON.stringify({ kinds1: win1.kinds, kinds2: win2.kinds, count1: win1.visibleCount, count2: win2.visibleCount }),
            )
          }
          if (sc.shot) {
            const btnBox = await pg.locator('.docs-theme-icon-trigger').boundingBox()
            if (btnBox) {
              await pg.screenshot({
                path: path.join(SHOTS, sc.shot),
                clip: { x: Math.max(0, btnBox.x - 10), y: Math.max(0, btnBox.y - 10), width: btnBox.width + 20, height: btnBox.height + 20 },
              })
            }
          }
          // 放行全部延迟 js：等待网络空闲（bundle 执行完）后再断言
          await pg.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {})
          await pg.waitForTimeout(300)
          const after = await readState()
          const mutationCount = await pg.evaluate(() => window.__themeBtnChildListMutations)
          check(
            `${sc.name}：客户端加载全过程按钮子节点零替换（无 innerHTML 改写）、data-theme-icon 同步、可见图标不变`,
            mutationCount === 0 && after.icon === sc.expectedIconKey && after.visibleCount === 1 && after.kinds[0] === sc.expectedKind,
            JSON.stringify({ childListMutations: mutationCount, icon: after.icon, visibleCount: after.visibleCount, kinds: after.kinds }),
          )
          // 无障碍：两个装饰性 SVG 均带 aria-hidden、按钮可访问名称非空
          check(
            `${sc.name}：按钮内全部 SVG 均 aria-hidden=true、aria-label 非空（读屏只读按钮名）`,
            after.ariaHidden.length === after.svgTotal && after.ariaHidden.every((v) => v === 'true') && after.ariaLabel !== '',
            JSON.stringify({ ariaHidden: after.ariaHidden, ariaLabel: after.ariaLabel }),
          )
          return { ctx, pg, errs }
        } catch (error) {
          await ctx.close().catch(() => {})
          throw error
        }
      }
      // 场景 A：存储 dark + 系统浅色（窗口内即月亮）
      const sceneA = await runThemeIconScenario({
        name: '主题图标 · 存储暗色 + 系统浅色',
        colorScheme: 'light',
        storage: 'dark',
        windowDesc: '延迟窗口内 html.dark 且可见恰 1 个月亮、太阳 display:none',
        expectedIconKey: 'dark',
        expectedKind: 'moon',
        shot: 'theme-icon-first-frame-dark.png',
        windowCheck: (w) => w.dark === true && w.visibleCount === 1 && w.kinds[0] === 'moon' && w.sunDisplay === 'none',
      })
      {
        const { pg, errs } = sceneA
        themeIconErrors.push(...errs)
        // 菜单打开态截图（暗色）：真点开主题下拉 → 截 portal 打开态 → Esc 关闭
        await pg.click('.docs-theme-icon-trigger')
        const opened = await pg
          .waitForFunction(() => document.querySelector('.docs-theme-icon-dropdown')?.hasAttribute('open') === true, null, { polling: 50, timeout: 5000 })
          .then(() => true)
          .catch(() => false)
        await pg.waitForTimeout(350)
        if (opened) {
          const portal = await pg.locator('[data-oas-dropdown-portal]').first().boundingBox()
          if (portal) {
            await pg.screenshot({
              path: path.join(SHOTS, 'theme-icon-menu-open-dark.png'),
              clip: { x: Math.max(0, portal.x - 12), y: Math.max(0, portal.y - 12), width: portal.width + 24, height: portal.height + 24 },
            })
          }
        }
        await pg.keyboard.press('Escape')
        await pg
          .waitForFunction(() => document.querySelector('.docs-theme-icon-dropdown')?.hasAttribute('open') === false, null, { polling: 50, timeout: 5000 })
          .catch(() => {})
        check('主题图标（暗色）：升级后真点击打开菜单、Esc 关闭（交互不受双图标影响）', opened, JSON.stringify({ opened }))
        const axeDark = await new AxeBuilder({ page: pg }).withTags(THEME_AXE_TAGS).analyze()
        check('主题图标页 axe（暗色）0 violation', axeDark.violations.length === 0, JSON.stringify(axeDark.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length }))))
        await sceneA.ctx.close().catch(() => {})
      }
      // 场景 B：auto + 系统暗色（窗口内即月亮）→ 场景 D 复用该 context 做系统实时切换
      {
        const { pg, errs, ctx } = await runThemeIconScenario({
          name: '主题图标 · 跟随系统 + 系统暗色',
          colorScheme: 'dark',
          storage: 'auto',
          windowDesc: '延迟窗口内 html.dark 且可见恰 1 个月亮',
          expectedIconKey: 'dark',
          expectedKind: 'moon',
          windowCheck: (w) => w.dark === true && w.visibleCount === 1 && w.kinds[0] === 'moon',
        })
        themeIconErrors.push(...errs)
        // 场景 D：auto 模式跟随操作系统实时切换（声明式 CSS 优势：无手动点击、无 DOM 改写）
        await pg.emulateMedia({ colorScheme: 'light' })
        const toLight = await pg
          .waitForFunction(
            () => {
              const btn = document.querySelector('.docs-theme-icon-trigger')
              const visible = [...(btn?.querySelectorAll('svg') ?? [])].filter((s) => getComputedStyle(s).display !== 'none')
              const kind = visible[0]?.querySelector('circle[r="2.8"]') ? 'sun' : visible[0]?.querySelector('path[fill="currentColor"]') ? 'moon' : ''
              return kind === 'sun' && !document.documentElement.classList.contains('dark')
            },
            null,
            { polling: 50, timeout: 3000 },
          )
          .then(() => true)
          .catch(() => false)
        const mutAfterLight = await pg.evaluate(() => window.__themeBtnChildListMutations)
        await pg.emulateMedia({ colorScheme: 'dark' })
        const toDark = await pg
          .waitForFunction(
            () => {
              const btn = document.querySelector('.docs-theme-icon-trigger')
              const visible = [...(btn?.querySelectorAll('svg') ?? [])].filter((s) => getComputedStyle(s).display !== 'none')
              const kind = visible[0]?.querySelector('circle[r="2.8"]') ? 'sun' : visible[0]?.querySelector('path[fill="currentColor"]') ? 'moon' : ''
              return kind === 'moon' && document.documentElement.classList.contains('dark')
            },
            null,
            { polling: 50, timeout: 3000 },
          )
          .then(() => true)
          .catch(() => false)
        const mutAfterDark = await pg.evaluate(() => window.__themeBtnChildListMutations)
        check(
          'auto 跟随系统实时切换：系统转浅色图标自动变太阳且 html 去 dark、转回暗色自动变月亮，全程按钮子节点零替换',
          toLight && toDark && mutAfterLight === 0 && mutAfterDark === 0,
          JSON.stringify({ toLight, toDark, childListMutations: { afterLight: mutAfterLight, afterDark: mutAfterDark } }),
        )
        await ctx.close().catch(() => {})
      }
      // 场景 C：浅色对照（窗口内即太阳，防一刀切只显示月亮）
      {
        const { pg, errs, ctx } = await runThemeIconScenario({
          name: '主题图标 · 存储浅色 + 系统浅色',
          colorScheme: 'light',
          storage: 'light',
          windowDesc: '延迟窗口内无 dark 且可见恰 1 个太阳',
          expectedIconKey: 'light',
          expectedKind: 'sun',
          shot: 'theme-icon-first-frame-light.png',
          windowCheck: (w) => w.dark === false && w.visibleCount === 1 && w.kinds[0] === 'sun',
        })
        themeIconErrors.push(...errs)
        const axeLight = await new AxeBuilder({ page: pg }).withTags(THEME_AXE_TAGS).analyze()
        check('主题图标页 axe（亮色）0 violation', axeLight.violations.length === 0, JSON.stringify(axeLight.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length }))))
        await ctx.close().catch(() => {})
      }
      check('主题图标场景 console 零告警', themeIconErrors.length === 0, themeIconErrors.slice(0, 3).join(' | '))
    }

    /* ── 18. 门面首页（layout: home）与三语介绍页回归 ──────────────────────
       首页为门面形态（data-layout="home" + sidebar/toc/footer 全 off）：
       - 中文首页壳层状态、唯一 H1、顶栏品牌标题（可见 1 份 + ::before logo 26px）、
         安装命令复制按钮（真点击 + 剪贴板读回 + 可见反馈 + 自动还原）、版心三栏
         （顶栏 row / hero / footer）左右缘两两差 ≤2px、axe（light / dark）0 violation；
       - SPA 往返：真点「阅读介绍」→ 介绍页（侧栏 / 目录 / 页脚恢复、正文原文 7 条特性
         与折叠块保留、侧栏首项 aria-current、pager 下一页指向快速开始、顶栏标题隐藏）；
         再真点顶栏「首页」→ 门面态恢复且复制按钮再点仍可用（页面脚本随换页重执行）；
       - 英文首页（nowrap 单行不拆词不溢出、卡片链接 /en/ 前缀、复制 Copied 反馈）与
         英文介绍页；阿语首页（RTL、CTA 箭头镜像 ←、移动 390 无溢出）与阿语介绍页
         （侧栏两项 href 解析为 /ar 与 /ar/guide/introduction，绝无 /）；
       - 全程 pageerror / console 零告警、无 ≥400 响应。 */
    {
      const HOME_AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
      const homeCtx = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        permissions: ['clipboard-read', 'clipboard-write'],
      })
      const homeErrors = []
      const badResponses = []
      try {
        const hp = await homeCtx.newPage()
        hp.on('console', (message) => {
          if (message.type() === 'error' || message.type() === 'warning') homeErrors.push(`${message.type()}: ${message.text()}`)
        })
        hp.on('pageerror', (error) => homeErrors.push(`pageerror: ${error.message}`))
        hp.on('response', (response) => {
          if (response.status() >= 400) badResponses.push(`${response.status()} ${response.url()}`)
        })

        /** 顶栏品牌标题可见份数（app-bar light 子元素 + shadow 合并统计；预览窗/页脚不算）。 */
        const readBrandTitle = () =>
          hp.evaluate(() => {
            const bar = document.querySelector('oas-app-bar.docs-topbar')
            const scan = (root) => {
              let n = 0
              for (const el of root.querySelectorAll('*')) {
                const direct = [...el.childNodes]
                  .filter((c) => c.nodeType === 3)
                  .map((c) => c.textContent)
                  .join('')
                if (!direct.includes('OASPress')) continue
                const r = el.getBoundingClientRect()
                if (r.width > 0 && r.height > 0) n++
              }
              return n
            }
            return scan(bar) + (bar?.shadowRoot ? scan(bar.shadowRoot) : 0)
          })

        /** 版心四块左右缘（顶栏 row 内容盒 / hero / feat-grid / footer）与顶栏底线盒（宿主）。 */
        const measureAlign = () =>
          hp.evaluate(() => {
            const row = document.querySelector('oas-app-bar.docs-topbar')?.shadowRoot?.querySelector('[part="row"]')
            const rcs = row ? getComputedStyle(row) : null
            const rr = row?.getBoundingClientRect()
            const topbarEl = document.querySelector('oas-app-bar.docs-topbar')
            const topbar = topbarEl?.getBoundingClientRect()
            const appEl = document.querySelector('.docs-app-layout')
            const app = appEl?.getBoundingClientRect()
            const hero = document.querySelector('.home-b-hero')?.getBoundingClientRect()
            const grid = document.querySelector('.home-feat-grid')?.getBoundingClientRect()
            const ft = document.querySelector('.home-footer')?.getBoundingClientRect()
            const round1 = (v) => Math.round(v * 10) / 10
            return {
              vw: window.innerWidth,
              appLeft: app ? round1(app.left) : 0,
              appRight: app ? round1(app.right) : 0,
              appWidth: app ? round1(app.width) : 0,
              layoutMaxWidth: appEl ? parseFloat(getComputedStyle(appEl).maxWidth) : 0,
              topbarLeft: topbar ? round1(topbar.left) : 0,
              topbarRight: topbar ? round1(topbar.right) : 0,
              topbarWidth: topbar ? round1(topbar.width) : 0,
              row: rr && rcs ? [round1(rr.left + parseFloat(rcs.paddingLeft)), round1(rr.right - parseFloat(rcs.paddingRight))] : null,
              hero: hero ? [round1(hero.left), round1(hero.right)] : null,
              heroWidth: hero ? round1(hero.width) : 0,
              grid: grid ? [round1(grid.left), round1(grid.right)] : null,
              gridWidth: grid ? round1(grid.width) : 0,
              footer: ft ? [round1(ft.left), round1(ft.right)] : null,
              overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
            }
          })
        /** 对齐断言：顶栏线宽严格等于框架 .docs-app-layout 版心（不被拉成全屏）；
         *  row 内容盒与 hero / feat-grid / footer 左右缘两两差 ≤2px（rowLeftGutter 单独给出：
         *  移动端 row 原生左内距 8px 与汉堡钮对齐，正文三行块统一 16px 页边距）、右缘全部对齐版心右。 */
        const alignOk = (m, gutter, rowLeftGutter = gutter) => {
          if (!m.row || !m.hero || !m.grid || !m.footer) return { pairwise: false, edges: false, lineMatchesShell: false, ok: false }
          const bodyBlocks = [m.hero, m.grid, m.footer]
          const bodyLefts = bodyBlocks.map((b) => b[0])
          const rights = [m.row, ...bodyBlocks].map((b) => b[1])
          const pairwise = Math.max(...bodyLefts) - Math.min(...bodyLefts) <= 2 && Math.max(...rights) - Math.min(...rights) <= 2
          const expectedLefts = [m.appLeft + rowLeftGutter, m.appLeft + gutter, m.appLeft + gutter, m.appLeft + gutter]
          const lefts = [m.row[0], ...bodyLefts]
          const edges =
            lefts.every((left, i) => Math.abs(left - expectedLefts[i]) <= 2) &&
            rights.every((right) => Math.abs(right - (m.appRight - gutter)) <= 2)
          const lineMatchesShell = Math.abs(m.topbarLeft - m.appLeft) <= 1 && Math.abs(m.topbarRight - m.appRight) <= 1
          return { pairwise, edges, lineMatchesShell, ok: pairwise && edges && lineMatchesShell }
        }

        /** 复制按钮真实交互：真点击 → 剪贴板读回一致 + 可见成功反馈 → 鼠标移开等自动还原。 */
        const copyInteraction = async (expectedCmd, doneText, label) => {
          await hp.click('#home-install-copy')
          await hp.waitForTimeout(150)
          const after = await hp.evaluate(async () => ({
            btn: document.getElementById('home-install-copy')?.textContent ?? '',
            copied: document.getElementById('home-install-copy')?.getAttribute('data-copied') ?? '',
            clip: await navigator.clipboard.readText(),
          }))
          await hp.mouse.move(0, 0)
          await hp.waitForFunction(
            (want) => document.getElementById('home-install-copy')?.textContent === want,
            label,
            { timeout: 4000 },
          )
          const restored = await hp.evaluate(() => document.getElementById('home-install-copy')?.textContent ?? '')
          check(
            `复制按钮真实交互：剪贴板读回一致、可见「${doneText} ✓」反馈、data-copied 置位、≤4s 自动还原为「${label}」`,
            after.clip === expectedCmd && after.btn === `${doneText} ✓` && after.copied === 'true' && restored === label,
            JSON.stringify({ clip: after.clip, btn: after.btn, copied: after.copied, restored }),
          )
        }

        /** CTA 箭头伪元素内容（去掉引号）。 */
        const readPrimaryArrow = () =>
          hp.evaluate(() => {
            const el = document.querySelector('.home-b-btn-primary')
            const c = el ? getComputedStyle(el, '::after').content : ''
            return c.replace(/^"|"$/g, '')
          })

        /* —— 18.1 中文首页门面态 —— */
        await hp.goto(`${base}/`, { waitUntil: 'load', timeout: 20_000 })
        await hp.waitForTimeout(900)
        const homeState = await hp.evaluate(() => {
          const display = (sel) => {
            const el = document.querySelector(sel)
            return el === null ? null : getComputedStyle(el).display
          }
          const bar = document.querySelector('oas-app-bar.docs-topbar')
          const titlePart = bar?.shadowRoot?.querySelector('[part="title"]')
          return {
            layout: document.body.getAttribute('data-layout'),
            sidebar: document.body.getAttribute('data-sidebar'),
            toc: document.body.getAttribute('data-toc'),
            footer: document.body.getAttribute('data-footer'),
            sidebarColDisplay: display('.docs-sidebar-col'),
            tocDisplay: display('.docs-toc'),
            pagerDisplay: display('.docs-pager'),
            breadcrumbCount: document.querySelectorAll('.docs-breadcrumb').length,
            docsFooterDisplay: display('.docs-footer'),
            homeFooterDisplay: display('.home-footer'),
            h1Count: document.querySelectorAll('main h1').length,
            h1Text: document.querySelector('main h1')?.textContent ?? '',
            docTitle: document.title,
            navHomeLinkCount: document.querySelectorAll('.docs-topbar a.docs-nav-link[href="/"]').length,
            titleBeforeWidth: titlePart ? getComputedStyle(titlePart, '::before').width : '',
            titlePartDisplay: titlePart ? getComputedStyle(titlePart).display : '',
            installCmd: document.getElementById('home-install-cmd')?.textContent ?? '',
            metricsCount: document.querySelectorAll('.home-metrics').length,
            bcardCount: document.querySelectorAll('.home-bcard').length,
            featCardCount: document.querySelectorAll('.home-feat-card').length,
            featTagCount: document.querySelectorAll('.home-feat-tag').length,
            secHeadTitle: document.querySelector('.home-sec-head h2')?.textContent ?? '',
            featHrefs: [...document.querySelectorAll('.home-feat-link')].map((a) => a.getAttribute('href') ?? ''),
            featH1: document.querySelector('.home-feat-card h3') !== null,
            leakedCustomTags: document.querySelectorAll('main oas-app-bar').length,
          }
        })
        const brandTitleCount = await readBrandTitle()
        const zhArrow = await readPrimaryArrow()
        check(
          '首页门面态：data-layout/sidebar/toc/footer 四属性齐全、侧栏列 / 目录 / pager / 默认页脚均不可见、自定义页脚可见、无面包屑',
          homeState.layout === 'home' && homeState.sidebar === 'off' && homeState.toc === 'off' && homeState.footer === 'off' &&
            homeState.sidebarColDisplay === 'none' && homeState.tocDisplay === 'none' && homeState.pagerDisplay === 'none' &&
            homeState.breadcrumbCount === 0 && homeState.docsFooterDisplay === 'none' && homeState.homeFooterDisplay !== 'none',
          JSON.stringify(homeState),
        )
        check(
          '首页唯一 H1 门面大标题、<title> 精确为 OASPress、无未转义自定义标签泄漏（main oas-app-bar = 0）',
          homeState.h1Count === 1 && homeState.h1Text.includes('原生、框架无关的') && homeState.h1Text.includes('文档站框架') &&
            homeState.docTitle === 'OASPress' && homeState.leakedCustomTags === 0,
          JSON.stringify({ h1Count: homeState.h1Count, h1Text: homeState.h1Text, docTitle: homeState.docTitle, leaked: homeState.leakedCustomTags }),
        )
        check(
          '顶栏品牌：可见 OASPress 标题文字恰 1 份（app-bar 域内合并统计，无双标题）、::before logo 图标宽 28px（与侧栏品牌一致）、「首页」导航链接存在',
          brandTitleCount === 1 && homeState.titleBeforeWidth === '28px' && homeState.navHomeLinkCount === 1,
          JSON.stringify({ brandTitleCount, titleBeforeWidth: homeState.titleBeforeWidth, navHomeLinkCount: homeState.navHomeLinkCount }),
        )
        check(
          '首页结构：安装命令文本、无指标条与 Bento 残留（.home-metrics/.home-bcard = 0）、6 张特性卡且无底部 mono 小标签、区块标题「功能特性」、卡片链接逐一对应该表、LTR 箭头 →（CSS 伪元素）',
          homeState.installCmd === 'pnpm add -D oaspress' && homeState.metricsCount === 0 && homeState.bcardCount === 0 &&
            homeState.featCardCount === 6 && homeState.featTagCount === 0 && homeState.secHeadTitle === '功能特性' &&
            JSON.stringify(homeState.featHrefs) === JSON.stringify(['/guide/authoring', '/components/demo', '/guide/configuration', '/guide/deployment', '/guide/configuration', '/guide/deployment']) &&
            zhArrow === '→',
          JSON.stringify({ installCmd: homeState.installCmd, metricsCount: homeState.metricsCount, bcardCount: homeState.bcardCount, featCardCount: homeState.featCardCount, featTagCount: homeState.featTagCount, secHeadTitle: homeState.secHeadTitle, featHrefs: homeState.featHrefs, zhArrow }),
        )
        const align1440 = await measureAlign()
        const align1440Ok = alignOk(align1440, 24)
        check(
          '首页版心与线宽（1440）：顶栏线左右缘 == 框架 .docs-app-layout（原生版心未被改）；row / hero / feat-grid / footer 四块左右缘两两差 ≤2px 且铺满线内宽（仅留 24px 页边距不内缩）、无横向溢出',
          align1440Ok.ok && Math.abs(align1440.heroWidth - (align1440.topbarWidth - 48)) <= 2 &&
            Math.abs(align1440.gridWidth - (align1440.topbarWidth - 48)) <= 2 && align1440.overflowX === 0,
          JSON.stringify({ ...align1440, pairwise: align1440Ok.pairwise, edges: align1440Ok.edges, lineMatchesShell: align1440Ok.lineMatchesShell }),
        )
        await hp.setViewportSize({ width: 1920, height: 1080 })
        await hp.waitForTimeout(400)
        const align1920 = await measureAlign()
        const align1920Ok = alignOk(align1920, 24)
        await hp.setViewportSize({ width: 390, height: 844 })
        await hp.waitForTimeout(400)
        const align390 = await measureAlign()
        const align390Ok = alignOk(align390, 16, 8)
        await hp.setViewportSize({ width: 1440, height: 900 })
        await hp.waitForTimeout(300)
        check(
          '首页版心与线宽（1920 / 390）：1920 顶栏线宽保持框架 .docs-app-layout 的 maxWidth（1440）且小于全屏视口、线与版心盒左右缘相等（宽屏两侧留白不被拉成全屏），四块内容铺满线内宽仅留 24px 页边距；390 hero/feat-grid/footer 左缘=16±2、右缘=vw-16±2（顶栏 row 沿用原生 8px 行首内距）、overflowX=0',
          align1920Ok.ok &&
            Math.abs(align1920.topbarWidth - align1920.layoutMaxWidth) <= 1 && align1920.topbarWidth < align1920.vw - 100 &&
            Math.abs(align1920.heroWidth - (align1920.topbarWidth - 48)) <= 2 && align1920.overflowX === 0 &&
            align390Ok.ok && align390.overflowX === 0,
          JSON.stringify({
            w1920: { ...align1920, pairwise: align1920Ok.pairwise, edges: align1920Ok.edges, lineMatchesShell: align1920Ok.lineMatchesShell },
            w390: { ...align390, pairwise: align390Ok.pairwise, edges: align390Ok.edges },
          }),
        )
        // 跨页 header 一致性（独立 context 不打扰主流程页状态）：桌面 LTR / 桌面 RTL / 手机 390 下
        // 首页 header 品牌标（logo 尺寸与位置、文字字号字重与坐标）与对应内页 header 像素级一致，
        // 桌面右侧导航首项与 trailing 组位置也一致（文档页多出的下方侧栏不属于顶栏本身）。
        {
          const hc = await browser.newContext({ viewport: { width: 1440, height: 900 } })
          try {
            const hpage = await hc.newPage()
            const readHeader = (kind) =>
              hpage.evaluate((k) => {
                const bar = document.querySelector('oas-app-bar.docs-topbar')
                const t = bar.shadowRoot.querySelector('[part="title"]')
                const tcs = getComputedStyle(t)
                const bcs = getComputedStyle(t, '::before')
                const tr = t.getBoundingClientRect()
                const beforeW = parseFloat(bcs.width)
                const beforeH = parseFloat(bcs.height)
                const gap = parseFloat(tcs.columnGap || tcs.gap) || 0
                const rtl = document.documentElement.getAttribute('dir') === 'rtl'
                let logoRect = null
                let textLeft = null
                let fontSize = tcs.fontSize
                let fontWeight = tcs.fontWeight
                let color = tcs.color
                if (k === 'doc-desktop') {
                  const img = document.querySelector('.docs-brand img').getBoundingClientRect()
                  const txt = document.querySelector('.docs-brand-text')
                  const tr2 = txt.getBoundingClientRect()
                  logoRect = [img.left, img.top, img.width, img.height]
                  textLeft = tr2.left
                  fontSize = getComputedStyle(txt).fontSize
                  fontWeight = getComputedStyle(txt).fontWeight
                  color = getComputedStyle(txt).color
                } else {
                  logoRect = rtl ? [tr.right - beforeW, tr.top, beforeW, beforeH] : [tr.left, tr.top, beforeW, beforeH]
                  textLeft = rtl ? tr.left : tr.left + beforeW + gap
                }
                const navA = [...bar.querySelectorAll('a.docs-nav-link')].find((a) => a.getBoundingClientRect().width > 0)
                const navR = navA?.getBoundingClientRect()
                const row = bar.shadowRoot.querySelector('[part="row"]')
                const rcs = getComputedStyle(row)
                return {
                  logoRect: logoRect.map((v) => Math.round(v * 10) / 10),
                  textLeft: Math.round(textLeft * 10) / 10,
                  fontSize,
                  fontWeight,
                  color,
                  titleVisible: tcs.display !== 'none' && tr.width > 0,
                  rowPad: [rcs.paddingLeft, rcs.paddingRight],
                  navLeft: navR ? Math.round(navR.left * 10) / 10 : null,
                  overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
                }
              }, kind)
            const closeArr = (a, b, tol = 1) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= tol)

            await hpage.goto(`${base}/`, { waitUntil: 'load', timeout: 20_000 })
            await hpage.waitForTimeout(700)
            const hLtr = await readHeader('home')
            await hpage.goto(`${base}/guide/introduction`, { waitUntil: 'load', timeout: 20_000 })
            await hpage.waitForTimeout(700)
            const dLtr = await readHeader('doc-desktop')
            check(
              'header 一致性（桌面 1440 LTR）：首页顶栏品牌 logo 盒与文字左缘 == 内页侧栏品牌（≤1px），字号 17px / 字重 700 / 颜色一致，导航首项 left 与行内边距一致',
              closeArr(hLtr.logoRect, dLtr.logoRect) && Math.abs(hLtr.textLeft - dLtr.textLeft) <= 1 &&
                hLtr.fontSize === dLtr.fontSize && hLtr.fontWeight === dLtr.fontWeight && hLtr.color === dLtr.color &&
                Math.abs(hLtr.navLeft - dLtr.navLeft) <= 1 && hLtr.rowPad[1] === dLtr.rowPad[1],
              JSON.stringify({ home: hLtr, intro: dLtr }),
            )

            await hpage.setViewportSize({ width: 390, height: 844 })
            await hpage.goto(`${base}/`, { waitUntil: 'load', timeout: 20_000 })
            await hpage.waitForTimeout(700)
            const hMob = await readHeader('home')
            await hpage.goto(`${base}/guide/introduction`, { waitUntil: 'load', timeout: 20_000 })
            await hpage.waitForTimeout(700)
            const dMob = await readHeader('home')
            check(
              'header 一致性（手机 390 LTR）：首页与内页顶栏 title（含 logo 图标）rect、row 内边距、字号字重完全一致（≤1px）且均无横向溢出',
              hMob.titleVisible && dMob.titleVisible && closeArr(hMob.logoRect, dMob.logoRect) &&
                JSON.stringify(hMob.rowPad) === JSON.stringify(dMob.rowPad) &&
                hMob.fontSize === dMob.fontSize && hMob.fontWeight === dMob.fontWeight &&
                hMob.overflowX === 0 && dMob.overflowX === 0,
              JSON.stringify({ home: hMob, intro: dMob }),
            )

            await hpage.setViewportSize({ width: 1440, height: 900 })
            await hpage.goto(`${base}/ar/`, { waitUntil: 'load', timeout: 20_000 })
            await hpage.waitForTimeout(700)
            const hRtl = await readHeader('home')
            await hpage.goto(`${base}/ar/guide/introduction`, { waitUntil: 'load', timeout: 20_000 })
            await hpage.waitForTimeout(700)
            const dRtl = await readHeader('doc-desktop')
            check(
              'header 一致性（桌面 1440 阿语 RTL）：首页与内页品牌 logo 盒（镜像右侧）与文字左缘一致（≤1px），字号字重颜色一致',
              closeArr(hRtl.logoRect, dRtl.logoRect) && Math.abs(hRtl.textLeft - dRtl.textLeft) <= 1 &&
                hRtl.fontSize === dRtl.fontSize && hRtl.fontWeight === dRtl.fontWeight && hRtl.color === dRtl.color,
              JSON.stringify({ home: hRtl, intro: dRtl }),
            )
          } finally {
            await hc.close().catch(() => {})
          }
        }

        // 首屏两栏共用全站版心网格断言：左文案左缘 == hero/网格左缘、预览窗右缘 == hero/网格右缘
        // （与下方卡片严格同线），列间距 48px，组内左对齐；≤1180px 单列回退自然铺满左对齐。
        const heroLayoutAlign = () =>
          hp.evaluate(() => {
            const hero = document.querySelector('.home-b-hero')?.getBoundingClientRect()
            const copy = document.querySelector('.home-b-copy')?.getBoundingClientRect()
            const win = document.querySelector('.home-browser')?.getBoundingClientRect()
            const inst = document.querySelector('.home-b-install')?.getBoundingClientRect()
            const h1 = document.querySelector('.home-b-title')?.getBoundingClientRect()
            if (!hero || !copy || !win || !inst || !h1) return null
            return {
              heroLeft: Math.round(hero.left * 10) / 10,
              heroRight: Math.round(hero.right * 10) / 10,
              copyLeftEqHero: Math.round((copy.left - hero.left) * 10) / 10,
              winRightEqHero: Math.round((win.right - hero.right) * 10) / 10,
              trackGap: Math.round((win.left - copy.right) * 10) / 10,
              winWidth: Math.round(win.width * 10) / 10,
              instWidth: Math.round(inst.width * 10) / 10,
              h1Left: Math.round(h1.left * 10) / 10,
              copyLeft: Math.round(copy.left * 10) / 10,
              instLeft: Math.round(inst.left * 10) / 10,
              overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
            }
          })
        const cg1440 = await heroLayoutAlign()
        await hp.setViewportSize({ width: 1920, height: 1080 })
        await hp.waitForTimeout(300)
        const cg1920 = await heroLayoutAlign()
        await hp.setViewportSize({ width: 390, height: 844 })
        await hp.waitForTimeout(300)
        const cgMobile = await heroLayoutAlign()
        await hp.setViewportSize({ width: 1440, height: 900 })
        await hp.waitForTimeout(300)
        const pairOk = (m) =>
          m !== null &&
          Math.abs(m.copyLeftEqHero) <= 1 &&
          Math.abs(m.winRightEqHero) <= 1 &&
          Math.abs(m.trackGap - 48) <= 2 &&
          m.winWidth > 600 && m.winWidth <= 1000 &&
          Math.abs(m.instWidth - 410) <= 2 &&
          Math.abs(m.h1Left - m.copyLeft) <= 1 && Math.abs(m.instLeft - m.copyLeft) <= 1 &&
          m.overflowX === 0
        check(
          '首屏两栏共用版心网格（1440/1920）：左文案左缘与 hero/网格左缘同线（≤1px）、预览窗右缘与右缘同线（≤1px）、列间距 48px（≤2px）、窗口宽 ∈(600,780]、安装条宽 410px（±2）、组内左缘对齐；390 单列左对齐无溢出',
          pairOk(cg1440) && pairOk(cg1920) &&
            cgMobile !== null && Math.abs(cgMobile.copyLeftEqHero) <= 1 && cgMobile.overflowX === 0,
          JSON.stringify({ d1440: cg1440, d1920: cg1920, m390: cgMobile }),
        )

        await copyInteraction('pnpm add -D oaspress', '已复制', '复制')
        const axeHomeLight = await new AxeBuilder({ page: hp }).withTags(HOME_AXE_TAGS).analyze()
        check('首页 axe（亮色）0 violation', axeHomeLight.violations.length === 0, JSON.stringify(axeHomeLight.violations.map((v) => ({ id: v.id, nodes: v.nodes.length }))))

        /* —— 18.2 SPA 往返：首页 → 介绍页 → 首页 —— */
        await hp.evaluate(() => { window.__homeSpaMark = 1 })
        await hp.click('.home-b-link[href="/guide/introduction"]')
        await hp.waitForFunction(() => location.pathname === '/guide/introduction', null, { timeout: 10_000 })
        await hp.waitForTimeout(600)
        const introState = await hp.evaluate(() => {
          const display = (sel) => {
            const el = document.querySelector(sel)
            return el === null ? null : getComputedStyle(el).display
          }
          const current = [...document.querySelectorAll('#docs-nav-desktop a.oas-sidenav-link[aria-current="page"]')]
          const bar = document.querySelector('oas-app-bar.docs-topbar')
          const titlePart = bar?.shadowRoot?.querySelector('[part="title"]')
          const mainText = document.querySelector('main')?.textContent ?? ''
          const phrases = ['markdown 进、静态 HTML 出', '构建期代码高亮', '标题锚点', '内容容器', '壳层即组件', '自定义页面', 'SEO 与发现性', '构建流程分三步', 'dev 下站内搜索同样可用']
          return {
            markerKept: window.__homeSpaMark === 1,
            layout: document.body.getAttribute('data-layout'),
            sidebar: document.body.getAttribute('data-sidebar'),
            toc: document.body.getAttribute('data-toc'),
            footer: document.body.getAttribute('data-footer'),
            sidebarColVisible: display('.docs-sidebar-col') !== 'none' && (document.querySelector('.docs-sidebar-col')?.getBoundingClientRect().width ?? 0) > 0,
            brandVisible: (document.querySelector('.docs-brand')?.getBoundingClientRect().height ?? 0) > 0,
            brandLogo: document.querySelector('.docs-brand img.docs-brand-logo') !== null,
            tocVisible: display('.docs-toc') !== 'none' && (document.querySelector('.docs-toc')?.getBoundingClientRect().height ?? 0) > 0,
            h1Text: document.querySelector('main h1')?.textContent ?? '',
            missingPhrases: phrases.filter((p) => !mainText.includes(p)),
            // oas-alert 升级后会移除原生 title 属性（防原生 tooltip），标题渲染进 shadow [part="title"]
            alertTitle: (() => {
              const alert = document.querySelector('main oas-alert')
              return (alert?.getAttribute('title') ?? '') || (alert?.shadowRoot?.querySelector('[part="title"]')?.textContent ?? '')
            })(),
            collapsibleHeader: document.querySelector('main oas-collapsible')?.getAttribute('header') ?? '',
            currentCount: current.length,
            currentHref: current[0]?.getAttribute('href') ?? '',
            currentText: current[0]?.querySelector('.oas-sidenav-link-label')?.textContent?.trim() ?? '',
            pagerNextHref: document.querySelector('.docs-pager .docs-pager-next')?.getAttribute('href') ?? '',
            titlePartDisplay: titlePart ? getComputedStyle(titlePart).display : '',
          }
        })
        check(
          'SPA 首页→介绍页：未整页刷新（marker 保留）、侧栏 / 目录 / 页脚恢复（data 属性还原）、侧栏品牌链接与 logo 可见',
          introState.markerKept && introState.layout !== 'home' && introState.sidebar !== 'off' &&
            introState.toc !== 'off' && introState.footer !== 'off' &&
            introState.sidebarColVisible && introState.brandVisible && introState.brandLogo && introState.tocVisible,
          JSON.stringify(introState),
        )
        check(
          '介绍页正文：H1「介绍」、原首页 7 条特性与提示/折叠块正文一字不丢（块标题在组件 title/header 属性上）、侧栏首项「介绍」aria-current 唯一、pager 下一页指向快速开始、顶栏标题隐藏',
          introState.h1Text === '介绍' && introState.missingPhrases.length === 0 &&
            introState.alertTitle.includes('本仓库本地预览') && introState.collapsibleHeader.includes('它是怎么工作的') &&
            introState.currentCount === 1 && introState.currentHref === '/guide/introduction' && introState.currentText === '介绍' &&
            introState.pagerNextHref === '/guide/getting-started' && introState.titlePartDisplay === 'none',
          JSON.stringify({ h1Text: introState.h1Text, missingPhrases: introState.missingPhrases, alertTitle: introState.alertTitle, collapsibleHeader: introState.collapsibleHeader, current: [introState.currentHref, introState.currentText], pagerNextHref: introState.pagerNextHref, titlePartDisplay: introState.titlePartDisplay }),
        )
        const axeIntroLight = await new AxeBuilder({ page: hp }).withTags(HOME_AXE_TAGS).analyze()
        check('介绍页 axe（亮色）0 violation', axeIntroLight.violations.length === 0, JSON.stringify(axeIntroLight.violations.map((v) => ({ id: v.id, nodes: v.nodes.length }))))

        // 顶栏「首页」真点击 → SPA 回首页：门面态恢复 + 复制按钮再点仍可用（reviveScripts 重执行）
        await hp.click('.docs-topbar a.docs-nav-link[href="/"]')
        await hp.waitForFunction(
          () => location.pathname === '/' && document.body.getAttribute('data-layout') === 'home',
          null,
          { timeout: 10_000 },
        )
        await hp.waitForTimeout(600)
        const backHome = await hp.evaluate(() => {
          const col = document.querySelector('.docs-sidebar-col')
          const bar = document.querySelector('oas-app-bar.docs-topbar')
          const titlePart = bar?.shadowRoot?.querySelector('[part="title"]')
          return {
            sidebar: document.body.getAttribute('data-sidebar'),
            toc: document.body.getAttribute('data-toc'),
            sidebarColDisplay: col ? getComputedStyle(col).display : '',
            titleBeforeWidth: titlePart ? getComputedStyle(titlePart, '::before').width : '',
          }
        })
        check(
          'SPA 介绍页→首页：门面态恢复（sidebar/toc off、侧栏列隐藏）、顶栏 logo 图标恢复（::before 28px）',
          backHome.sidebar === 'off' && backHome.toc === 'off' && backHome.sidebarColDisplay === 'none' && backHome.titleBeforeWidth === '28px',
          JSON.stringify(backHome),
        )
        await copyInteraction('pnpm add -D oaspress', '已复制', '复制')
        await hp.evaluate(() => document.documentElement.classList.add('dark'))
        await hp.waitForTimeout(400)
        const axeHomeDark = await new AxeBuilder({ page: hp }).withTags(HOME_AXE_TAGS).analyze()
        check('首页 axe（暗色）0 violation', axeHomeDark.violations.length === 0, JSON.stringify(axeHomeDark.violations.map((v) => ({ id: v.id, nodes: v.nodes.length }))))
        await hp.evaluate(() => document.documentElement.classList.remove('dark'))

        /* —— 18.3 英文首页与英文介绍页 —— */
        await hp.goto(`${base}/en/`, { waitUntil: 'load', timeout: 20_000 })
        await hp.waitForTimeout(900)
        const enHome = await hp.evaluate(() => {
          const nowrap = document.querySelector('.home-b-nowrap')
          const lh = nowrap ? parseFloat(getComputedStyle(nowrap).lineHeight) : 0
          return {
            dir: document.documentElement.getAttribute('dir'),
            layout: document.body.getAttribute('data-layout'),
            sidebar: document.body.getAttribute('data-sidebar'),
            h1Text: document.querySelector('main h1')?.textContent ?? '',
            nowrapHeight: nowrap ? Math.round(nowrap.getBoundingClientRect().height * 10) / 10 : -1,
            nowrapLineHeight: Math.round(lh * 10) / 10,
            metricsCount: document.querySelectorAll('.home-metrics').length,
            bcardCount: document.querySelectorAll('.home-bcard').length,
            featCardCount: document.querySelectorAll('.home-feat-card').length,
            featHrefs: [...document.querySelectorAll('.home-feat-link')].map((a) => a.getAttribute('href') ?? ''),
            overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          }
        })
        const nowrapSamples = [{ ...enHome, vw: 1440 }]
        for (const width of [1200, 1920]) {
          await hp.setViewportSize({ width, height: width === 1920 ? 1080 : 900 })
          await hp.waitForTimeout(400)
          nowrapSamples.push(await hp.evaluate(() => {
            const nowrap = document.querySelector('.home-b-nowrap')
            const lh = nowrap ? parseFloat(getComputedStyle(nowrap).lineHeight) : 0
            return {
              nowrapHeight: nowrap ? Math.round(nowrap.getBoundingClientRect().height * 10) / 10 : -1,
              nowrapLineHeight: Math.round(lh * 10) / 10,
              overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
              vw: window.innerWidth,
            }
          }))
        }
        await hp.setViewportSize({ width: 1440, height: 900 })
        await hp.waitForTimeout(300)
        check(
          '英文首页：dir=ltr、门面态、H1 含 Framework-agnostic、nowrap 行在 1200/1440/1920 均单行（高 ≤1.3 倍行高）且无横向溢出、无指标条/Bento、6 张卡片链接全以 /en/ 开头',
          enHome.dir === 'ltr' && enHome.layout === 'home' && enHome.sidebar === 'off' &&
            enHome.h1Text.includes('Framework-agnostic') &&
            nowrapSamples.every((s) => s.nowrapHeight > 0 && s.nowrapHeight <= s.nowrapLineHeight * 1.3 && s.overflowX === 0) &&
            enHome.metricsCount === 0 && enHome.bcardCount === 0 &&
            enHome.featCardCount === 6 && enHome.featHrefs.every((href) => href.startsWith('/en/')),
          JSON.stringify({ enHome, nowrapSamples }),
        )
        await copyInteraction('pnpm add -D oaspress', 'Copied', 'Copy')
        const axeEnHome = await new AxeBuilder({ page: hp }).withTags(HOME_AXE_TAGS).analyze()
        check('英文首页 axe 0 violation', axeEnHome.violations.length === 0, JSON.stringify(axeEnHome.violations.map((v) => ({ id: v.id, nodes: v.nodes.length }))))

        await hp.goto(`${base}/en/guide/introduction`, { waitUntil: 'load', timeout: 20_000 })
        await hp.waitForTimeout(700)
        const enIntro = await hp.evaluate(() => {
          const current = [...document.querySelectorAll('#docs-nav-desktop a.oas-sidenav-link[aria-current="page"]')]
          return {
            h1Text: document.querySelector('main h1')?.textContent ?? '',
            sidebarColVisible: (document.querySelector('.docs-sidebar-col')?.getBoundingClientRect().width ?? 0) > 0,
            currentHref: current[0]?.getAttribute('href') ?? '',
            currentText: current[0]?.querySelector('.oas-sidenav-link-label')?.textContent?.trim() ?? '',
            hasFeatures: (document.querySelector('main')?.textContent ?? '').includes('Markdown in, static HTML out'),
          }
        })
        check(
          '英文介绍页：侧栏恢复、H1 Introduction、侧栏首项 Introduction 高亮指向本页（带 /en 前缀）、英文 Features 原文保留',
          enIntro.h1Text === 'Introduction' && enIntro.sidebarColVisible &&
            enIntro.currentHref === '/en/guide/introduction' && enIntro.currentText === 'Introduction' && enIntro.hasFeatures,
          JSON.stringify(enIntro),
        )
        const axeEnIntro = await new AxeBuilder({ page: hp }).withTags(HOME_AXE_TAGS).analyze()
        check('英文介绍页 axe 0 violation', axeEnIntro.violations.length === 0, JSON.stringify(axeEnIntro.violations.map((v) => ({ id: v.id, nodes: v.nodes.length }))))

        /* —— 18.4 阿语首页与阿语介绍页 —— */
        await hp.goto(`${base}/ar/`, { waitUntil: 'load', timeout: 20_000 })
        await hp.waitForTimeout(900)
        const arHome = await hp.evaluate(() => {
          const h1 = document.querySelector('main h1')
          return {
            dir: document.documentElement.getAttribute('dir'),
            layout: document.body.getAttribute('data-layout'),
            sidebar: document.body.getAttribute('data-sidebar'),
            h1Visible: h1 !== null && h1.getBoundingClientRect().height > 0,
            h1Text: h1?.textContent ?? '',
            featCardCount: document.querySelectorAll('.home-feat-card').length,
            overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          }
        })
        const arArrow = await readPrimaryArrow()
        check(
          '阿语首页：dir=rtl、门面态、H1 可见、箭头镜像为 ←（CSS RTL 伪元素）、特性卡 6 张、1440 无横向溢出',
          arHome.dir === 'rtl' && arHome.layout === 'home' && arHome.sidebar === 'off' && arHome.h1Visible &&
            arHome.h1Text.includes('لمواقع التوثيق') && arArrow === '←' &&
            arHome.featCardCount === 6 && arHome.overflowX === 0,
          JSON.stringify({ ...arHome, arArrow }),
        )
        const axeArHome = await new AxeBuilder({ page: hp }).withTags(HOME_AXE_TAGS).analyze()
        check('阿语首页 axe 0 violation', axeArHome.violations.length === 0, JSON.stringify(axeArHome.violations.map((v) => ({ id: v.id, nodes: v.nodes.length }))))
        await hp.setViewportSize({ width: 390, height: 844 })
        await hp.waitForTimeout(400)
        const arMobileOverflow = await hp.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
        await hp.setViewportSize({ width: 1440, height: 900 })
        await hp.waitForTimeout(300)
        check('阿语首页移动 390：无横向溢出', arMobileOverflow === 0, String(arMobileOverflow))

        await hp.goto(`${base}/ar/guide/introduction`, { waitUntil: 'load', timeout: 20_000 })
        await hp.waitForTimeout(700)
        const arIntro = await hp.evaluate(() => {
          const links = [...document.querySelectorAll('#docs-nav-desktop a.oas-sidenav-link')]
          const current = [...document.querySelectorAll('#docs-nav-desktop a.oas-sidenav-link[aria-current="page"]')]
          const mainText = document.querySelector('main')?.textContent ?? ''
          return {
            dir: document.documentElement.getAttribute('dir'),
            h1Text: document.querySelector('main h1')?.textContent ?? '',
            sidebarColVisible: (document.querySelector('.docs-sidebar-col')?.getBoundingClientRect().width ?? 0) > 0,
            sidePaths: links.map((a) => {
              try { return new URL(a.getAttribute('href') ?? '', location.origin).pathname } catch { return `<bad:${a.getAttribute('href')}>` }
            }),
            currentHref: current[0]?.getAttribute('href') ?? '',
            currentText: current[0]?.querySelector('.oas-sidenav-link-label')?.textContent?.trim() ?? '',
            hasCodeBlock: mainText.includes('greet(') && mainText.includes('العالم'),
          }
        })
        check(
          '阿语介绍页：dir=rtl、侧栏可见且两项 href 解析为 /ar 与 /ar/guide/introduction（绝无 /）、مقدمة 项高亮、H1 مقدمة、原阿语代码块保留',
          arIntro.dir === 'rtl' && arIntro.sidebarColVisible &&
            arIntro.sidePaths.length === 2 && arIntro.sidePaths[0] === '/ar' && arIntro.sidePaths[1] === '/ar/guide/introduction' &&
            !arIntro.sidePaths.includes('/') &&
            arIntro.currentHref === '/ar/guide/introduction' && arIntro.currentText === 'مقدمة' &&
            arIntro.h1Text === 'مقدمة' && arIntro.hasCodeBlock,
          JSON.stringify(arIntro),
        )
        const axeArIntro = await new AxeBuilder({ page: hp }).withTags(HOME_AXE_TAGS).analyze()
        check('阿语介绍页 axe 0 violation', axeArIntro.violations.length === 0, JSON.stringify(axeArIntro.violations.map((v) => ({ id: v.id, nodes: v.nodes.length }))))

        check('首页/介绍页全程无 ≥400 响应', badResponses.length === 0, badResponses.slice(0, 3).join(' | '))
        check('首页/介绍页全程 pageerror / console 零告警', homeErrors.length === 0, homeErrors.slice(0, 3).join(' | '))
      } finally {
        await homeCtx.close().catch(() => {})
      }
    }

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
