import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from '@playwright/test'
import { check } from './helpers'

/**
 * 正文 markdown 特性域（自 tests/preview-interaction 单体按域拆分后迁入标准 runner）：
 * - 嵌套容器渲染（alert 套 alert，两层均正确闭合）；
 * - 行号列横向滚动固定（light / dark 截图自查，::before sticky 断言）。
 * 断言语义与拆分前逐字一致（check 调用点未动）。
 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const SHOTS = path.join(ROOT, 'tests', 'tmp-preview-shots', 'content-markdown')
const SIDEBAR_FIRST = (process.env.OASPRESS_EXPECT_LAYOUT ?? 'sidebar-first') === 'sidebar-first'

test.use({ viewport: { width: 1280, height: 900 } })

test.describe('正文 markdown 特性域', () => {
  test('嵌套容器渲染 + 行号列横向滚动固定', async ({ page }) => {
    fs.rmSync(SHOTS, { recursive: true, force: true })
    fs.mkdirSync(SHOTS, { recursive: true })
    const consoleMessages: string[] = []
    page.on('console', (message) => {
      if (message.type() === 'error' || message.type() === 'warning') consoleMessages.push(`${message.type()}: ${message.text()}`)
    })
    page.on('pageerror', (error) => consoleMessages.push(`pageerror: ${error.message}`))

    await page.goto('/components/demo')
    await page.waitForTimeout(900)

    /* ── 3. 嵌套容器渲染 ─────────────────────────────── */
    const nested = await page.evaluate(() => {
      const outer = [...document.querySelectorAll('main.docs-content oas-alert')].find(
        (el) => el.parentElement?.closest('oas-alert') === null && el.querySelector('oas-alert') !== null,
      )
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
      const probe = async (theme: 'light' | 'dark') => {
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
          if (line === undefined || line === null) return null
          const gutter = getComputedStyle(line, '::before')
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
      await page.evaluate(() => document.querySelector('.docs-code.line-numbers')?.scrollIntoView({ block: 'center' }))
      await page.waitForTimeout(500)
      await page.evaluate(() => {
        const pre = document.querySelector('.docs-code.line-numbers pre')
        if (pre !== null) pre.scrollLeft = pre.scrollWidth
      })
      await page.waitForTimeout(200)
      await page.screenshot({ path: path.join(SHOTS, 'line-numbers-light.png') })
      const dark = await probe('dark')
      check('行号 ::before 为 sticky（dark）', dark !== null && dark.position === 'sticky', JSON.stringify(dark))
      await page.evaluate(() => document.querySelector('.docs-code.line-numbers')?.scrollIntoView({ block: 'center' }))
      await page.waitForTimeout(500)
      await page.evaluate(() => {
        const pre = document.querySelector('.docs-code.line-numbers pre')
        if (pre !== null) pre.scrollLeft = pre.scrollWidth
      })
      await page.waitForTimeout(200)
      await page.screenshot({ path: path.join(SHOTS, 'line-numbers-dark.png') })
      await page.evaluate(() => document.documentElement.classList.remove('dark'))
    }

    check('console 零告警', consoleMessages.length === 0, consoleMessages.slice(0, 3).join(' | '))
  })
})
