import { spawn, spawnSync } from 'node:child_process'
import { mkdir, rm } from 'node:fs/promises'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { AxeBuilder } from '@axe-core/playwright'
import { test, type Page } from '@playwright/test'
import { check, AXE_TAGS } from './helpers'
import { findFreePort } from '../helpers/spawn-docs.mjs'

/**
 * preview 实测（壳层骨架域，preview 服务器由 playwright.config 的 webServer 统一拉起，
 * 用例用 page fixture + 相对路径访问；段 16 的临时站点仍按原样自起进程、只杀自己启动的）——
 * 由原独立 node 脚本迁入标准 runner，断言逐段迁移、check 调用点逐字不变：
 *  - 段 2：/ar 壳层阿拉伯语文案（ui 覆写生效）；
 *  - 段 6.11：壳层 / 顶栏 / 侧栏骨架几何与样式实测（1440×900 与 390×844）：按
 *    body[data-shell-layout] 分支断言网格对齐 / T 形接头 / 分隔线位置 / 骨架线宽 /
 *    顶栏背景 = 页面底色 / 品牌对齐 / 宽屏对称性 / 平板不塌窄，/ar RTL 镜像；
 *  - 顶栏底线滚动稳定性回归（两种骨架 × light / dark，fresh context 设主题）；
 *  - 段 13：侧栏首帧水合对齐回归（延迟组件脚本升级窗口，SSR 预收起形态 / RTL 角度 /
 *    升级后高频采样无过渡中间角 / 无 JS 两组全展开）；
 *  - 段 14：右栏本页目录（TOC）轨道 / 标题 / 条目几何回归（亮 / 暗 / RTL / SPA 换页、
 *    slot 投影结构、墨水条叠合、零占位保护、axe 与 console 零告警）；
 *  - 段 15：顶栏首帧预布局回归（延迟 app-bar chunk 升级窗口，多视口 / RTL / 门面平移、
 *    升级后交互与 axe）；
 *  - 段 16：临时站点：topbar 骨架（slot="title" 路径）与 dropdown 切换模式（系统临时目录
 *    自建最小站点，finally 删除、进程树兜底终止）；
 *  - 段 17：主题图标首帧无闪烁回归（声明式双图标 + html.dark 纯 CSS 切换，延迟全部 js
 *    窗口内采样 / 按钮子节点零替换 / auto 跟随系统实时切换）。
 * 环境变量：
 *  - OASPRESS_EXPECT_LAYOUT：期望的 body[data-shell-layout]（默认 sidebar-first），防止跑错配置假绿。
 *    （原 OASPRESS_TEST_CONFIG 随自起 preview 样板一并移除：preview 服务器现由 webServer 统一配置。）
 * 截图输出到 tests/tmp-preview-shots/shell-layout/。
 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const DOCS_DIR = path.join(ROOT, 'docs')
const CLI_PATH = path.join(ROOT, 'packages', 'oaspress', 'dist', 'cli.js')
const SHOTS = path.join(ROOT, 'tests', 'tmp-preview-shots', 'shell-layout')
const EXPECT_LAYOUT = process.env.OASPRESS_EXPECT_LAYOUT ?? 'sidebar-first'
const SIDEBAR_FIRST = EXPECT_LAYOUT === 'sidebar-first'

declare global {
  interface Window {
    __hydSamples: Array<{ t: number; h: number; deg: number }> | null
    __themeBtnChildListMutations: number
    __brandMarker?: number
  }
}

/* ── 段 15、段 16 共用：顶栏宿主子元素矩形与前置条件快照 ── */
const measureTopbar = (page: Page) =>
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

test.describe('壳层骨架域', () => {
  // 主 page（段 2 用的宿主页）视口 1280×900；其余页面沿用原脚本的
  // browser.newPage/newContext 显式视口，不受本配置影响
  test.use({ viewport: { width: 1280, height: 900 } })

  test('壳层骨架全域（段 2 / 6.11 / 滚动稳定 / 13 水合 / 14 TOC / 15 顶栏预布局 / 16 临时站点 / 17 主题图标）', async ({ page, browser }) => {
    // 原独立脚本为单体 main 顺序流：整段进单 test，拉长该用例超时（含段 16 两次临时站点构建）
    test.setTimeout(1_200_000)
    await rm(SHOTS, { recursive: true, force: true })
    await mkdir(SHOTS, { recursive: true })
    const consoleMessages: string[] = []
    try {
      const base = ''

      page.on('console', (message) => {
        if (message.type() === 'error' || message.type() === 'warning') consoleMessages.push(`${message.type()}: ${message.text()}`)
      })
      page.on('pageerror', (error) => consoleMessages.push(`pageerror: ${error.message}`))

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
        // 配 logo 后顶栏品牌走 slot="title" 真实链接；无 logo 回退 heading [part="title"]
        const title = bar?.querySelector('.docs-topbar-title-slot') ?? bar?.shadowRoot?.querySelector('[part="title"]')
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

      /* ── 14. 右栏本页目录（TOC）轨道 / 标题（含行首列表图标）/ 条目几何回归 ────
         轨道竖线是 shadow 内 nav::before（absolute 2px）；标题（.docs-toc-heading，
         行首带装饰性列表 SVG 图标）应独立于轨道竖直跨度上方、文字与轨道不同 x 轴；
         一级条目文字距轨道净间距 12~20px（逻辑属性驱动，RTL 自动镜像）；标题盒
         leading 缘（LTR 左 / RTL 右）与一级条目文字缘对齐 ≤1.5px。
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
              const headingIcon = document.querySelector('.docs-toc-heading-icon')
              // 标题盒直接用元素盒（被 slot 投影的 light DOM 元素跨 shadow 边界取 Range
              // 盒会得到 NaN；标题无 padding/border，leading 缘 = 图标缘 = 旧行首文字缘）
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
                icon:
                  headingIcon !== null
                    ? {
                        ariaHidden: headingIcon.getAttribute('aria-hidden'),
                        width: Math.round(headingIcon.getBoundingClientRect().width * 10) / 10,
                        height: Math.round(headingIcon.getBoundingClientRect().height * 10) / 10,
                        display: getComputedStyle(headingIcon).display,
                      }
                    : null,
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
              `TOC（${label}）：标题行首列表图标存在且为装饰性（aria-hidden、14×14）`,
              m !== null &&
                m.icon !== null &&
                m.icon.ariaHidden === 'true' &&
                m.icon.width === 14 &&
                m.icon.height === 14 &&
                m.icon.display !== 'none',
              JSON.stringify(m === null ? null : m.icon),
            )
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
         出现，不在 light DOM 对比集合里）；并覆盖交互 / 无 JS / axe / console。 */
      {
        // 单场景驱动：拦 chunk → 窗口内两次采样 → 放行升级 → 升级后采样 → 断言
        const runTopbarScenario = async (browserHost, sc) => {
          const ctx = await browserHost.newContext({ viewport: sc.viewport })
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
              const host = document.querySelector('oas-app-bar.docs-topbar')
              const t = host?.querySelector('.docs-topbar-title-slot') ?? host?.shadowRoot?.querySelector('[part="title"]')
              return t != null && getComputedStyle(t).display !== 'none' && t.getBoundingClientRect().width > 0
            })
            check(
              `${sc.name} 门面首页升级：trailing 组整体等距平移（组内相邻间距差 ≤0.5px、宽度差 ≤1px，无内部回流）、顶栏品牌升级后可见`,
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
          const { pg, errs, ctx } = await runTopbarScenario(browser, sc)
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
            const axeLight = await new AxeBuilder({ page: pg }).withTags(AXE_TAGS).analyze()
            check('顶栏页 axe（升级后 · 亮色）0 violation', axeLight.violations.length === 0, JSON.stringify(axeLight.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length }))))
            await pg.evaluate(() => localStorage.setItem('oaspress:theme', 'dark'))
            await pg.reload({ waitUntil: 'load', timeout: 20_000 })
            await pg.waitForTimeout(500)
            const axeDark = await new AxeBuilder({ page: pg }).withTags(AXE_TAGS).analyze()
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
        const THEME_AXE_TAGS = AXE_TAGS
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
          const closed = await pg
            .waitForFunction(
              () => document.querySelector('.docs-theme-icon-dropdown')?.hasAttribute('open') === false &&
                document.querySelectorAll('[data-oas-dropdown-portal]').length === 0,
              null,
              { polling: 50, timeout: 5000 },
            )
            .then(() => true)
            .catch(() => false)
          check('主题图标（暗色）：升级后真点击打开菜单、Esc 关闭无 portal 残留（交互不受双图标影响）', opened && closed, JSON.stringify({ opened, closed }))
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

    } catch (error) {
      check('流程完成', false, error instanceof Error ? error.message.split('\n')[0] : String(error))
    }
  })
})
