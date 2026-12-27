#!/usr/bin/env node
/**
 * preview 实测（兜底交互域，自起 preview 服务器，只杀自己启动的进程）——
 * 由原 preview-interaction 单体按被测域拆分，断言逐段迁移、语义不变：
 *  - 段 10：右栏本页目录（.docs-anchor 内 oas-anchor）点击回归（1440×900）：目标从实际
 *    DOM 推导，真鼠标点击目录项 → scroll-margin 落点（≤4px）且在顶栏下方、scrollY 大幅
 *    前进、active / aria-current / hash 同步、3 帧不回跳；第二个远端项与暗色复测，
 *    light / dark 截图留证。
 * 环境变量：
 *  - OASPRESS_TEST_CONFIG：临时配置文件路径（preview 追加 `--config`，用于另一套骨架）；
 *  - OASPRESS_EXPECT_LAYOUT：期望的 body[data-shell-layout]（默认 sidebar-first），防止跑错配置假绿。
 * 截图输出到 tests/tmp-preview-shots/misc-interactions/。
 */
import { mkdir, rm } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { findFreePort, startDocsServer, waitForServerReady, stopDocsServer } from './helpers/spawn-docs.mjs'
import { check, results, finishSummary } from './helpers/assert.mjs'
import { launchBrowser } from './helpers/browser.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DOCS_DIR = path.join(ROOT, 'docs')
const CLI_PATH = path.join(ROOT, 'packages', 'oaspress', 'dist', 'cli.js')
const SHOTS = path.join(ROOT, 'tests', 'tmp-preview-shots', 'misc-interactions')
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
    const consoleMessages = []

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

    check('console 零告警', consoleMessages.length === 0, consoleMessages.slice(0, 3).join(' | '))
  } catch (error) {
    check('流程完成', false, error instanceof Error ? error.message.split('\n')[0] : String(error))
  } finally {
    if (browser) await browser.close().catch(() => {})
    await stopDocsServer(child)
    const output = getOutput()
    if (results.some((entry) => !entry.ok) && output.trim() !== '') {
      console.log('[misc-interactions-test] preview 输出：')
      console.log(output.split('\n').slice(-8).join('\n'))
    }
  }
  finishSummary('misc-interactions-test', SHOTS)
}

await main()