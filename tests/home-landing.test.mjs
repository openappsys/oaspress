#!/usr/bin/env node
/**
 * preview 实测（门面首页与三语介绍页域，自起 preview 服务器，只杀自己启动的进程）——
 * 由原 preview-interaction 单体按被测域拆分，段 18 整体迁移、断言语义不变：
 *  - 段 18：门面首页（layout: home）与三语介绍页回归：B 首屏（大标题 / 安装命令复制按钮 /
 *    界面预览窗）+ A 第二屏（区块标题 + 6 张特性卡）；门面态四 data 属性与侧栏 / 目录 /
 *    pager / 默认页脚隐藏、唯一 H1、顶栏品牌标题与 logo ::before、复制按钮真点击（剪贴板
 *    读回 + 可见反馈 + 自动还原）、版心与线宽（1440 / 1920 / 390）、跨页 header 一致性
 *    （LTR / RTL / 手机）、首屏两栏共用版心网格、axe（light / dark）、SPA 往返（介绍页恢复
 *    文档态再回门面态、复制按钮随页面脚本重执行仍可用）、英文 nowrap 单行与 /en/ 链接
 *    前缀、阿语 RTL 与箭头镜像、全程零告警零 4xx。
 * 环境变量：
 *  - OASPRESS_TEST_CONFIG：临时配置文件路径（preview 追加 `--config`，用于另一套骨架）；
 *  - OASPRESS_EXPECT_LAYOUT：期望的 body[data-shell-layout]（默认 sidebar-first），防止跑错配置假绿。
 * 截图输出到 tests/tmp-preview-shots/home-landing/。
 */
import { mkdir, rm } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { findFreePort, startDocsServer, waitForServerReady, stopDocsServer } from './helpers/spawn-docs.mjs'
import { check, results, finishSummary } from './helpers/assert.mjs'
import { AxeBuilder } from '@axe-core/playwright'
import { launchBrowser, AXE_TAGS, newClipboardContext } from './helpers/browser.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DOCS_DIR = path.join(ROOT, 'docs')
const CLI_PATH = path.join(ROOT, 'packages', 'oaspress', 'dist', 'cli.js')
const SHOTS = path.join(ROOT, 'tests', 'tmp-preview-shots', 'home-landing')
const TEST_CONFIG = process.env.OASPRESS_TEST_CONFIG ?? ''
const EXPECT_LAYOUT = process.env.OASPRESS_EXPECT_LAYOUT ?? 'sidebar-first'
const SIDEBAR_FIRST = EXPECT_LAYOUT === 'sidebar-first'

async function main() {
  await rm(SHOTS, { recursive: true, force: true })
  await mkdir(SHOTS, { recursive: true })
  const port = await findFreePort()
  const { child, getOutput } = startDocsServer(port, { cliPath: CLI_PATH, cwd: DOCS_DIR, configPath: TEST_CONFIG })
  let browser
  try {
    await waitForServerReady(port)
    const base = `http://127.0.0.1:${port}`
    browser = await launchBrowser()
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
      const HOME_AXE_TAGS = AXE_TAGS
      const homeCtx = await newClipboardContext(browser, {
        viewport: { width: 1440, height: 900 },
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
          const brandLink = document.querySelector('.docs-topbar a.docs-topbar-brand')
          const brandImg = brandLink?.querySelector('img.docs-brand-logo')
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
            brandHref: brandLink?.getAttribute('href') ?? '',
            brandVisible: brandLink ? brandLink.getBoundingClientRect().width > 0 && brandLink.getBoundingClientRect().height > 0 : false,
            brandLogoWidth: brandImg ? Math.round(brandImg.getBoundingClientRect().width) : 0,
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
          '顶栏品牌：可见 OASPress 标题文字恰 1 份（app-bar 域内合并统计，无双标题）、真实 <a href="/"> 品牌链接可见且 logo 宽 28px、「首页」导航链接存在',
          brandTitleCount === 1 && homeState.brandVisible && homeState.brandHref === '/' &&
            homeState.brandLogoWidth === 28 && homeState.titlePartDisplay === 'none' && homeState.navHomeLinkCount === 1,
          JSON.stringify({ brandTitleCount, brandHref: homeState.brandHref, brandVisible: homeState.brandVisible, brandLogoWidth: homeState.brandLogoWidth, titlePartDisplay: homeState.titlePartDisplay, navHomeLinkCount: homeState.navHomeLinkCount }),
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
        // 高视口短内容：首页自定义页脚位于正文流内（.home-footer），应贴主列底而非悬在内容末尾
        await hp.setViewportSize({ width: 1440, height: 1500 })
        await hp.waitForTimeout(400)
        const tallFooter = await hp.evaluate(() => {
          const main = document.querySelector('.docs-main-col')?.getBoundingClientRect()
          const footer = document.querySelector('.home-footer')?.getBoundingClientRect()
          const grid = document.querySelector('.home-feat-grid')?.getBoundingClientRect()
          const shell = document.querySelector('.docs-shell')
          const padBottom = shell ? parseFloat(getComputedStyle(shell).paddingBottom) : 0
          return {
            vh: innerHeight,
            scrollH: document.documentElement.scrollHeight,
            mainBottom: main ? Math.round(main.bottom) : 0,
            footerTop: footer ? Math.round(footer.top) : 0,
            footerBottom: footer ? Math.round(footer.bottom) : 0,
            gridBottom: grid ? Math.round(grid.bottom) : 0,
            padBottom,
          }
        })
        await hp.setViewportSize({ width: 1440, height: 900 })
        await hp.waitForTimeout(300)
        check(
          '首页页脚贴底（1440×1500 高视口）：内容不足一屏时页脚底边贴主列底且距视口底 = shell 内距 56px，卡片与页脚保底间距 ≥56px，页面无多余滚动',
          tallFooter.scrollH === tallFooter.vh &&
            Math.abs(tallFooter.footerBottom - tallFooter.mainBottom) <= 1 &&
            Math.abs(tallFooter.footerBottom - (tallFooter.vh - tallFooter.padBottom)) <= 1 &&
            tallFooter.footerTop - tallFooter.gridBottom >= 56,
          JSON.stringify(tallFooter),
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
                let logoRect = null
                let textLeft = null
                let fontSize = ''
                let fontWeight = ''
                let color = ''
                let titleVisible = false
                if (k === 'doc-desktop') {
                  const img = document.querySelector('.docs-brand img').getBoundingClientRect()
                  const txt = document.querySelector('.docs-brand-text')
                  const tr2 = txt.getBoundingClientRect()
                  logoRect = [img.left, img.top, img.width, img.height]
                  textLeft = tr2.left
                  fontSize = getComputedStyle(txt).fontSize
                  fontWeight = getComputedStyle(txt).fontWeight
                  color = getComputedStyle(txt).color
                  titleVisible = tr2.width > 0
                } else {
                  const link = document.querySelector('.docs-topbar .docs-topbar-brand')
                  const img = link?.querySelector('img.docs-brand-logo')
                  const txt = link?.querySelector('.docs-brand-text')
                  const lr = link?.getBoundingClientRect()
                  const ir = img?.getBoundingClientRect()
                  const tr = txt?.getBoundingClientRect()
                  const lcs = link ? getComputedStyle(link) : null
                  logoRect = ir ? [ir.left, ir.top, ir.width, ir.height] : null
                  textLeft = tr ? tr.left : null
                  fontSize = lcs?.fontSize ?? ''
                  fontWeight = lcs?.fontWeight ?? ''
                  color = lcs?.color ?? ''
                  titleVisible = lr !== undefined && lr.width > 0 && lr.height > 0
                }
                const navA = [...bar.querySelectorAll('a.docs-nav-link')].find((a) => a.getBoundingClientRect().width > 0)
                const navR = navA?.getBoundingClientRect()
                const row = bar.shadowRoot.querySelector('[part="row"]')
                const rcs = getComputedStyle(row)
                return {
                  logoRect: logoRect ? logoRect.map((v) => Math.round(v * 10) / 10) : null,
                  textLeft: textLeft !== null ? Math.round(textLeft * 10) / 10 : null,
                  fontSize,
                  fontWeight,
                  color,
                  titleVisible,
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
          const brandLink = document.querySelector('.docs-topbar a.docs-topbar-brand')
          const brandImg = brandLink?.querySelector('img.docs-brand-logo')
          return {
            sidebar: document.body.getAttribute('data-sidebar'),
            toc: document.body.getAttribute('data-toc'),
            sidebarColDisplay: col ? getComputedStyle(col).display : '',
            brandHref: brandLink?.getAttribute('href') ?? '',
            brandVisible: brandLink ? brandLink.getBoundingClientRect().width > 0 : false,
            brandLogoWidth: brandImg ? Math.round(brandImg.getBoundingClientRect().width) : 0,
            titlePartDisplay: titlePart ? getComputedStyle(titlePart).display : '',
          }
        })
        check(
          'SPA 介绍页→首页：门面态恢复（sidebar/toc off、侧栏列隐藏）、顶栏真实品牌链接恢复（href="/" 可见、logo 28px）',
          backHome.sidebar === 'off' && backHome.toc === 'off' && backHome.sidebarColDisplay === 'none' &&
            backHome.brandHref === '/' && backHome.brandVisible && backHome.brandLogoWidth === 28 && backHome.titlePartDisplay === 'none',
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
            brandHref: document.querySelector('.docs-topbar a.docs-topbar-brand')?.getAttribute('href') ?? '',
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
          '英文首页：dir=ltr、门面态、顶栏品牌链接指向 /en、H1 含 Framework-agnostic、nowrap 行在 1200/1440/1920 均单行（高 ≤1.3 倍行高）且无横向溢出、无指标条/Bento、6 张卡片链接全以 /en/ 开头',
          enHome.dir === 'ltr' && enHome.layout === 'home' && enHome.sidebar === 'off' &&
            enHome.brandHref === '/en' && enHome.h1Text.includes('Framework-agnostic') &&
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
            brandHref: document.querySelector('.docs-topbar a.docs-topbar-brand')?.getAttribute('href') ?? '',
            h1Visible: h1 !== null && h1.getBoundingClientRect().height > 0,
            h1Text: h1?.textContent ?? '',
            featCardCount: document.querySelectorAll('.home-feat-card').length,
            overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          }
        })
        const arArrow = await readPrimaryArrow()
        check(
          '阿语首页：dir=rtl、门面态、顶栏品牌链接指向 /ar、H1 可见、箭头镜像为 ←（CSS RTL 伪元素）、特性卡 6 张、1440 无横向溢出',
          arHome.dir === 'rtl' && arHome.layout === 'home' && arHome.sidebar === 'off' && arHome.brandHref === '/ar' && arHome.h1Visible &&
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

  } catch (error) {
    check('流程完成', false, error instanceof Error ? error.message.split('\n')[0] : String(error))
  } finally {
    if (browser) await browser.close().catch(() => {})
    await stopDocsServer(child)
    const output = getOutput()
    if (results.some((entry) => !entry.ok) && output.trim() !== '') {
      console.log('[home-landing-test] preview 输出：')
      console.log(output.split('\n').slice(-8).join('\n'))
    }
  }
  finishSummary('home-landing-test', SHOTS)
}

await main()