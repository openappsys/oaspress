import { test, type Page } from '@playwright/test'
import { check } from './helpers'

/**
 * 搜索空态与复制失败反馈（审计 B 裸奔面补测 · 示例站共享 preview 4199）：
 *  1. 搜索 noResults：真实 Pagefind 检索乱码查询 → 空态文案 = 当前 locale 词表
 *     的 noResults，且 {query} 占位符被真实查询替换；
 *  2. 搜索 loadFailed：page.route 拦截全部 pagefind 资源返回 500 → 空态文案 =
 *     词表 loadFailed；拦截计数 >= 1（500 确实发生，排除假绿）；除预期 pagefind
 *     失败外 console 零告警；
 *  3. 搜索 preparing：dev 索引后台重建窗口期态。preview 站不含 dev 标记，这里
 *     以 data-search-dev 属性模拟 dev 布局（客户端 isDevSearch 分支与真实 dev
 *     完全一致，且验证「dev 失败不置永久失败、可重试」）；真实 dev server 路径
 *     实现成本高（自起 dev + 瞬态窗口竞态捕捉），翻案条件：后续在 dev 型套件
 *     （如 dev-hot）内补真实 dev server 的 preparing 断言；
 *  4. 复制失败：addInitScript 覆写 navigator.clipboard 为 undefined（等价权限
 *     拒绝）且 execCommand 恒 false（降级失败）→ 复制钮显示「复制失败」、无
 *     copied 成功类，~1.6s 后自动还原「复制」。成功路径已由 home-landing 覆盖，
 *     本套件只补失败分支。
 * 词表断言一律从页面 data-search-strings 属性现读（= 构建期渲染的当前 locale
 * 词表），不硬编码中文字符串；复制反馈文案为客户端内置 zh 词表（html lang=zh-CN）。
 */

/** 现读页面 data-search-strings（当前 locale 词表）。 */
function searchStringsOf(page: Page): Promise<{
  prompt?: string
  noResults?: string
  preparing?: string
  unavailable?: string
  loadFailed?: string
}> {
  return page.evaluate(() => {
    const raw = document.getElementById('docs-search-command')?.getAttribute('data-search-strings') ?? '{}'
    try {
      return JSON.parse(raw)
    } catch {
      return {}
    }
  })
}

/** 打开搜索弹层（真点击触发器，等组件 open 属性落地）。 */
async function openSearch(page: Page): Promise<void> {
  await page.click('#docs-search-trigger')
  await page.waitForFunction(
    () => document.getElementById('docs-search-command')?.hasAttribute('open') === true,
    null,
    { timeout: 15000 },
  )
}

/** 向弹层输入框填入查询（portal 宿主 shadow 内 input，兜底宿主自身）。 */
async function fillSearch(page: Page, query: string): Promise<void> {
  const portalInput = page.locator('[data-oas-command-portal] input')
  const fallbackInput = page.locator('#docs-search-command input')
  const target = (await portalInput.count()) > 0 ? portalInput : fallbackInput
  await target.first().fill(query)
}

/** 读空态插槽当前文案。 */
async function emptyTextOf(page: Page): Promise<string> {
  return (await page.textContent('.docs-search-empty')) ?? ''
}

/** console / pageerror 追踪（expectedRegExp 命中的计入 expected，不进 issues）。 */
function trackConsole(page: Page, expectedRegExp?: RegExp): { issues: string[]; expected: string[] } {
  const issues: string[] = []
  const expected: string[] = []
  page.on('pageerror', (e) => issues.push(`pageerror: ${e.message}`))
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') {
      const text = `${m.type()}: ${m.text()}`
      const url = m.location()?.url ?? ''
      if (expectedRegExp && (expectedRegExp.test(m.text()) || expectedRegExp.test(url))) expected.push(text)
      else issues.push(text)
    }
  })
  return { issues, expected }
}

test.describe('搜索空态与复制失败反馈（示例站共享 preview）', () => {
  test('搜索 noResults：乱码查询出当前 locale 词表「无结果」文案且 {query} 被替换', async ({ page }) => {
    const console = trackConsole(page)
    await page.goto('/', { waitUntil: 'networkidle' })
    const strings = await searchStringsOf(page)
    check(
      '前置：搜索词表 noResults 模板含 {query} 占位符（当前 locale 渲染）',
      typeof strings.noResults === 'string' && strings.noResults.includes('{query}') && typeof strings.prompt === 'string' && strings.prompt !== '',
      JSON.stringify({ noResults: strings.noResults, prompt: strings.prompt }),
    )

    await openSearch(page)
    const promptText = await emptyTextOf(page)
    check(
      '打开弹层：空态为输入提示（prompt 文案）',
      promptText === strings.prompt,
      JSON.stringify({ got: promptText, expected: strings.prompt }),
    )

    // 空态通道 live 语义（客户端启动补挂）：文案变化（无结果/加载失败等）对读屏播报
    const live = await page.evaluate(() => document.querySelector('.docs-search-empty')?.getAttribute('aria-live') ?? '')
    check('空态插槽 aria-live=polite（无结果/加载失败等变化有读屏播报通道）', live === 'polite', `aria-live=${live}`)

    // 纯 ASCII 乱码（保证不命中任何索引词；含真实汉字会被 Pagefind 命中出结果）
    const query = 'zzxxqqwwvvkk99'
    await fillSearch(page, query)
    const expected = (strings.noResults ?? '').replace('{query}', query)
    // 等空态落成精确的 noResults 文案（防抖 150ms + pagefind 检索完成）
    await page.waitForFunction(
      (s) => (document.querySelector('.docs-search-empty')?.textContent ?? '') === s,
      expected,
      { timeout: 15000 },
    )
    const text = await emptyTextOf(page)
    check(
      'noResults 文案 = locale 词表 noResults 且 {query} 替换为真实查询（无占位符残留）',
      text === expected && text.includes(query) && !text.includes('{query}'),
      JSON.stringify({ got: text, expected }),
    )
    check(
      '真实索引检索全程 console 零告警 + 无 pageerror',
      console.issues.length === 0,
      console.issues.slice(0, 3).join(' | '),
    )
  })

  test('搜索 loadFailed：pagefind 资源 500 → 词表「加载失败」文案且拦截真实发生', async ({ page }) => {
    const console = trackConsole(page, /pagefind/i)
    let intercepted500 = 0
    await page.route('**/pagefind/**', async (route) => {
      intercepted500 += 1
      await route.fulfill({ status: 500, body: 'simulated pagefind outage', contentType: 'text/plain' })
    })
    await page.goto('/', { waitUntil: 'domcontentloaded' })
    const strings = await searchStringsOf(page)
    check(
      '前置：搜索词表 loadFailed 文案非空（当前 locale 渲染）',
      typeof strings.loadFailed === 'string' && strings.loadFailed !== '',
      JSON.stringify({ loadFailed: strings.loadFailed }),
    )

    await openSearch(page)
    await fillSearch(page, 'index gone')
    await page.waitForFunction((s) => {
      const el = document.querySelector('.docs-search-empty')
      return el !== null && (el.textContent ?? '') !== '' && (el.textContent ?? '') !== s.prompt
    }, strings, { timeout: 15000 })
    const text = await emptyTextOf(page)
    check(
      'loadFailed 文案 = locale 词表 loadFailed（索引加载失败反馈可见）',
      text === strings.loadFailed,
      JSON.stringify({ got: text, expected: strings.loadFailed }),
    )
    check(
      '拦截确实发生（pagefind 500 次数 >= 1，排除词表兜底假绿）',
      intercepted500 >= 1,
      `count=${intercepted500}`,
    )
    check(
      '除预期 pagefind 失败外 console 零告警 + 无 pageerror',
      console.issues.length === 0,
      console.issues.slice(0, 3).join(' | '),
    )
    check(
      '预期内 pagefind 失败痕迹已计入 console 过滤（不静默放行；500 拦截已由上一断言独立保证）',
      console.expected.length >= 1,
      `expected=${console.expected.length} intercepted=${intercepted500}`,
    )
  })

  test('搜索 preparing：dev 索引窗口期态（data-search-dev 模拟 dev 布局）可重试不锁死', async ({ page }) => {
    const console = trackConsole(page, /pagefind/i)
    await page.route('**/pagefind/**', async (route) => {
      await route.fulfill({ status: 500, body: 'simulated pagefind outage', contentType: 'text/plain' })
    })
    await page.goto('/', { waitUntil: 'domcontentloaded' })
    // 模拟 dev 布局标记：真实 dev 页面由 layout 渲染 data-search-dev（索引后台重建窗口）
    await page.evaluate(() => document.getElementById('docs-search-command')?.setAttribute('data-search-dev', ''))
    const strings = await searchStringsOf(page)
    check(
      '前置：搜索词表 preparing 文案非空（当前 locale 渲染）',
      typeof strings.preparing === 'string' && strings.preparing !== '',
      JSON.stringify({ preparing: strings.preparing }),
    )

    await openSearch(page)
    await fillSearch(page, 'first try')
    await page.waitForFunction(
      (s) => (document.querySelector('.docs-search-empty')?.textContent ?? '') === s,
      strings.preparing,
      { timeout: 15000 },
    )
    check(
      'preparing 文案 = locale 词表 preparing（dev 窗口期可重试语义）',
      (await emptyTextOf(page)) === strings.preparing,
      JSON.stringify({ got: await emptyTextOf(page), expected: strings.preparing }),
    )

    // 重试语义闭环：解除拦截（模拟索引就绪）后再次检索 → 索引真实加载成功，
    // 空态离开 preparing 回到提示态——证明 dev 失败未置永久失败、可真实重试
    await page.unroute('**/pagefind/**')
    await fillSearch(page, '搜索')
    await page.waitForFunction(
      (s) => (document.querySelector('.docs-search-empty')?.textContent ?? '') === s,
      strings.prompt,
      { timeout: 15000 },
    )
    const recovered = await emptyTextOf(page)
    check(
      'dev 失败态解除拦截后重试成功：空态离开 preparing 回到提示态（未锁死「加载失败」）',
      recovered === strings.prompt,
      JSON.stringify({ got: recovered, expected: strings.prompt }),
    )
    check(
      '除预期 pagefind 失败外 console 零告警 + 无 pageerror',
      console.issues.length === 0,
      console.issues.slice(0, 3).join(' | '),
    )
  })

  test('复制失败反馈：剪贴板与降级均失败 →「复制失败」无 copied 类且 1.6s 自动还原', async ({ browser }) => {
    const ctx = await browser.newContext()
    await ctx.addInitScript(() => {
      // 等价「权限拒绝 / 不可用」：clipboard 不存在；降级 execCommand 恒失败
      Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true })
      ;(document as any).execCommand = () => false
    })
    const page = await ctx.newPage()
    const console = trackConsole(page)
    try {
      await page.goto('/guide/getting-started', { waitUntil: 'networkidle' })
      const button = page.locator('.docs-code-copy').first()
      const initialText = ((await button.textContent()) ?? '').trim()
      const initialClass = (await button.getAttribute('class')) ?? ''
      check(
        '前置：复制钮初始文案「复制」且无 copied 成功类（zh 词表）',
        initialText === '复制' && !initialClass.includes('copied'),
        `text=${initialText} class=${initialClass}`,
      )

      await button.click()
      await page.waitForFunction(
        () => document.querySelector('.docs-code-copy')?.textContent === '复制失败',
        null,
        { timeout: 5000 },
      )
      const failClass = (await button.getAttribute('class')) ?? ''
      check(
        '复制失败反馈出现：文案「复制失败」且无 copied 成功类',
        (await button.textContent()) === '复制失败' && !failClass.includes('copied'),
        `text=${await button.textContent()} class=${failClass}`,
      )

      // 反馈 1.6s（COPY_FEEDBACK_MS）后自动还原
      await page.waitForFunction(
        () => document.querySelector('.docs-code-copy')?.textContent === '复制',
        null,
        { timeout: 5000 },
      )
      const restoredClass = (await button.getAttribute('class')) ?? ''
      check(
        '失败反馈 ~1.6s 后自动还原「复制」且 copied 类保持移除',
        (await button.textContent()) === '复制' && !restoredClass.includes('copied'),
        `text=${await button.textContent()} class=${restoredClass}`,
      )
      check(
        '复制失败流程 console 零告警 + 无 pageerror',
        console.issues.length === 0,
        console.issues.slice(0, 3).join(' | '),
      )
    } finally {
      await ctx.close()
    }
  })
})
