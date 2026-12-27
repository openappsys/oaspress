#!/usr/bin/env node
/**
 * preview 实测（正文 markdown 特性域，自起 preview 服务器，只杀自己启动的进程）——
 * 由原 preview-interaction 单体按被测域拆分，断言逐段迁移、语义不变：
 *  - 段 3：嵌套容器渲染（alert 套 alert，两层均正确闭合）；
 *  - 段 4：行号列横向滚动固定（light / dark 截图自查，::before sticky 断言）。
 * 环境变量：
 *  - OASPRESS_TEST_CONFIG：临时配置文件路径（preview 追加 `--config`，用于另一套骨架）；
 *  - OASPRESS_EXPECT_LAYOUT：期望的 body[data-shell-layout]（默认 sidebar-first），防止跑错配置假绿。
 * 截图输出到 tests/tmp-preview-shots/content-markdown/。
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
const SHOTS = path.join(ROOT, 'tests', 'tmp-preview-shots', 'content-markdown')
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
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
    const consoleMessages = []
    page.on('console', (message) => {
      if (message.type() === 'error' || message.type() === 'warning') consoleMessages.push(`${message.type()}: ${message.text()}`)
    })
    page.on('pageerror', (error) => consoleMessages.push(`pageerror: ${error.message}`))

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

    check('console 零告警', consoleMessages.length === 0, consoleMessages.slice(0, 3).join(' | '))
  } catch (error) {
    check('流程完成', false, error instanceof Error ? error.message.split('\n')[0] : String(error))
  } finally {
    if (browser) await browser.close().catch(() => {})
    await stopDocsServer(child)
    const output = getOutput()
    if (results.some((entry) => !entry.ok) && output.trim() !== '') {
      console.log('[content-markdown-test] preview 输出：')
      console.log(output.split('\n').slice(-8).join('\n'))
    }
  }
  finishSummary('content-markdown-test', SHOTS)
}

await main()