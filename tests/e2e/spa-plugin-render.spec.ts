import { test } from '@playwright/test'
import { check } from './helpers'

/**
 * SPA 导航后插件图表渲染回归（真 bug 根治锁定）：
 * 站内 SPA 导航只替换内容区、不重启插件客户端脚本——曾有 bug：从其它页 SPA
 * 进 /guide/diagrams-math 时 mermaid / chart 永不渲染（围栏源码裸露），强制
 * 刷新才正常。根因是插件无「新内容到了」通知。修复契约：框架在每次内容替换
 * 完成后派发 `oaspress:navigate`（detail.route = 新页 pathname；dev 内容热更新
 * 同样派发，SSR 首载不派发），mermaid 插件监听后重扫新占位并初始化（已受理
 * 占位幂等跳过；契约文档见 /guide/plugin-author clientScripts 节）。
 *
 * chart 腿为 oas-chart 适配形态（plugin-chart 纯语法适配层：围栏 → `<oas-chart>`
 * 元素，零 clientScripts）：自定义元素由站点 oas-ui 注册体系升级（客户端
 * `ensureContentComponents` 按 DOM 扫描 `oas-chart` 动态加载 @oas-ui/ui 的
 * data/chart 切片，SPA 换页 / 首载同一扫描路径）——断言元素出现且已升级
 * （open shadowRoot 内渲染出 svg）。oas-chart 升级即同步渲染，无视口门控。
 *
 * 本 spec 用 preview webServer（runner 起的 4199 示例站）走两条腿：
 *  1. 无图页（/guide/introduction）整载 → page.click 真实点击侧栏链接 SPA 导航
 *     到 /guide/diagrams-math（禁止 goto 整载）→ 断言 mermaid svg 全渲染、
 *     oas-chart 元素全部升级（shadowRoot 内 svg 存在）、navigate 事件恰派发
 *     一次且 SSR 首载零派发、console / pageerror 零；
 *  2. 同页硬刷新（goto 整载）→ 首载初始化路径不回归。
 */

test.describe('SPA 导航后插件图表渲染（oaspress:navigate 契约）', () => {
  test('SPA 进 /guide/diagrams-math 后 mermaid / chart 均渲染；硬刷新路径不回归', async ({ page }) => {
    test.setTimeout(120_000)
    const consoleIssues: string[] = []
    const pageErrors: string[] = []
    page.on('console', (m) => {
      if (m.type() === 'error' || m.type() === 'warning') consoleIssues.push(`${m.type()}: ${m.text()}`)
    })
    page.on('pageerror', (e) => pageErrors.push(e.message))

    /** 等待全部 mermaid 占位渲染出 svg（eager 渲染，无需滚动）。 */
    const waitMermaidRendered = () =>
      page.waitForFunction(
        () => {
          const nodes = document.querySelectorAll<HTMLElement>('div.mermaid')
          return (
            nodes.length > 0 &&
            Array.from(nodes).every(
              (n) => n.dataset.mermaidRendered !== undefined && n.querySelector('svg') !== null,
            )
          )
        },
        null,
        { timeout: 30_000 },
      )

    /** 等待全部 oas-chart 元素升级（open shadowRoot 内渲染出 svg）。 */
    const waitChartUpgraded = () =>
      page.waitForFunction(
        () => {
          const nodes = document.querySelectorAll<HTMLElement>('oas-chart')
          return (
            nodes.length > 0 &&
            Array.from(nodes).every((n) => n.shadowRoot?.querySelector('svg') !== null)
          )
        },
        null,
        { timeout: 30_000 },
      )

    // ── 腿 1：无图页整载 → 真实点击侧栏链接 SPA 导航到图表页 ────────────────
    await page.goto('/guide/introduction', { waitUntil: 'networkidle' })
    check(
      '无图页整载打开（SPA 壳就绪）',
      await page.evaluate(() => document.querySelector('main.docs-content') !== null),
    )

    // navigate 事件探针：SSR 首载不得派发（首载初始化走插件自身扫描路径）
    await page.evaluate(() => {
      const w = window as typeof window & { __oaspressNavEvents: Array<string | null> }
      w.__oaspressNavEvents = []
      document.addEventListener('oaspress:navigate', (e) => {
        const detail = (e as CustomEvent<{ route?: string }>).detail
        w.__oaspressNavEvents.push(detail?.route ?? null)
      })
    })
    check(
      'SSR 首载不派发 oaspress:navigate（首载初始化由插件自身扫描承担）',
      await page.evaluate(() => (window as { __oaspressNavEvents: unknown[] }).__oaspressNavEvents.length === 0),
    )

    // 真实链接点击 SPA 导航（pushState 换内容，非整页加载）
    await page.click('#docs-nav-desktop a.oas-sidenav-link[href="/guide/diagrams-math"]')
    await page.waitForFunction(
      () =>
        location.pathname === '/guide/diagrams-math' &&
        document.querySelector('main h1')?.textContent?.includes('图表与数学公式'),
      null,
      { timeout: 20_000 },
    )
    await page.waitForFunction(
      () => (window as { __oaspressNavEvents: unknown[] }).__oaspressNavEvents.length === 1,
      null,
      { timeout: 15_000 },
    )
    check(
      'SPA 换页派发 oaspress:navigate 恰一次，detail.route = 新页 pathname',
      await page.evaluate(
        () => (window as { __oaspressNavEvents: Array<string | null> }).__oaspressNavEvents[0] === '/guide/diagrams-math',
      ),
    )

    // mermaid：新占位全部渲染出 svg（含无障碍 <title> 注入）
    await waitMermaidRendered()
    check(
      'SPA 换页后 mermaid 占位全部渲染出 svg（含无障碍 <title>）',
      await page.evaluate(
        () =>
          Array.from(document.querySelectorAll<HTMLElement>('div.mermaid')).every(
            (n) => n.querySelector('svg title') !== null,
          ),
      ),
    )

    // chart：oas-chart 元素升级即同步渲染（无视口门控，无需滚动）
    await waitChartUpgraded()
    const chartCount = await page.evaluate(() => document.querySelectorAll('oas-chart').length)
    const chartUpgradedCount = await page.evaluate(
      () =>
        Array.from(document.querySelectorAll<HTMLElement>('oas-chart')).filter(
          (n) => n.shadowRoot?.querySelector('svg') !== null,
        ).length,
    )
    check(
      'SPA 换页后 oas-chart 元素全部升级（shadowRoot 内 svg 存在）',
      chartUpgradedCount >= 1 && chartUpgradedCount === chartCount,
      `upgraded=${chartUpgradedCount}/${chartCount}`,
    )

    check('SPA 导航腿 console 0 error/warning', consoleIssues.length === 0, consoleIssues.slice(0, 3).join(' | '))
    check('SPA 导航腿 pageerror 0', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '))

    // ── 腿 2：硬刷新（整载）同页仍正常——首载初始化路径不回归 ───────────────
    consoleIssues.length = 0
    pageErrors.length = 0
    await page.goto('/guide/diagrams-math', { waitUntil: 'networkidle' })
    await waitMermaidRendered()
    await waitChartUpgraded()
    const hardUpgradedCount = await page.evaluate(
      () =>
        Array.from(document.querySelectorAll<HTMLElement>('oas-chart')).filter(
          (n) => n.shadowRoot?.querySelector('svg') !== null,
        ).length,
    )
    check('硬刷新后 oas-chart 元素全部升级', hardUpgradedCount >= 1, `upgraded=${hardUpgradedCount}`)
    check(
      '硬刷新后 mermaid 占位全部渲染出 svg',
      await page.evaluate(() => {
        const nodes = document.querySelectorAll<HTMLElement>('div.mermaid')
        return nodes.length > 0 && Array.from(nodes).every((n) => n.querySelector('svg') !== null)
      }),
    )
    check('硬刷新腿 console 0 error/warning', consoleIssues.length === 0, consoleIssues.slice(0, 3).join(' | '))
    check('硬刷新腿 pageerror 0', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '))
  })
})
