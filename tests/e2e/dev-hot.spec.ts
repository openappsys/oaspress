import { spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from '@playwright/test'
import { check } from './helpers'

/**
 * dev 体验实测（tests/dev-hot.test.mjs 迁入标准 runner；自起 dev server，只杀自己启动的进程）：
 *  1. markdown 变更热更新：不整页刷新（marker 保留）、新内容出现、滚动位置保留；
 *  2. dev 搜索：输入命中结果、点击结果 SPA 跳转、内容变更后命中新内容。
 * 临时改动的内容文件在 finally 里还原；浏览器由 runner 的 browser fixture 提供（原 chromium.launch 平移）。
 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const DOCS_DIR = path.join(ROOT, 'docs')
const CLI_PATH = path.join(ROOT, 'packages', 'oaspress', 'dist', 'cli.js')
const DEMO_MD = path.join(DOCS_DIR, 'components', 'demo.md')

function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as net.AddressInfo
      server.close(() => resolve(port))
    })
  })
}

function startDevServer(port: number) {
  const child = spawn(process.execPath, [CLI_PATH, 'dev', '--port', String(port)], {
    cwd: DOCS_DIR,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let output = ''
  child.stdout?.on('data', (chunk) => { output += chunk.toString() })
  child.stderr?.on('data', (chunk) => { output += chunk.toString() })
  return { child, getOutput: () => output }
}

async function waitForServerReady(port: number, timeoutMs = 60_000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  const url = `http://localhost:${port}/`
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(4000) })
      if (response.ok) return
    } catch { /* 尚未就绪 */ }
    await new Promise((resolve) => setTimeout(resolve, 300))
  }
  throw new Error(`dev 服务器 ${timeoutMs}ms 内未就绪`)
}

/** 温和终止 + 超时后按平台兜底整树强制终止（子进程可能持有端口句柄）。 */
async function stopDevServer(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.killed) return
  child.kill()
  const exited = new Promise<void>((resolve) => child.once('exit', resolve))
  const timer = new Promise<void>((resolve) => setTimeout(resolve, 3000))
  await Promise.race([exited, timer])
  if (child.exitCode === null) {
    if (process.platform === 'win32') {
      try {
        spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
      } catch {
        try { child.kill('SIGKILL') } catch { /* 进程已退出 */ }
      }
    } else {
      try { child.kill('SIGKILL') } catch { /* 进程已退出 */ }
    }
  }
  await Promise.race([exited, new Promise<void>((resolve) => setTimeout(resolve, 1000))])
}

test.describe('dev 体验实测（自起 dev server）', () => {
  test('markdown 热更新 + dev 搜索（marker 保留 / SPA 跳转 / 零告警）', async ({ browser }) => {
    test.setTimeout(600_000)
    const port = await findFreePort()
    const { child, getOutput } = startDevServer(port)
    const originalMd = await readFile(DEMO_MD, 'utf8')
    let flowFailed = false
    try {
      await waitForServerReady(port)
      const base = `http://localhost:${port}`
      console.log(`[dev-test] dev server: ${base}`)

      const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
      const consoleErrors: string[] = []
      page.on('console', (message) => {
        if (message.type() === 'error' || message.type() === 'warning') {
          consoleErrors.push(`${message.type()}: ${message.text()}`)
        }
      })
      page.on('pageerror', (error) => consoleErrors.push(`pageerror: ${error.message}`))

      // ── 1. markdown 热更新 ──────────────────────────────
      await page.goto(`${base}/components/demo`, { waitUntil: 'load', timeout: 30_000 })
      await page.waitForTimeout(800)
      // 打开搜索弹层确认 data-search-src 存在（dev 搜索入口）
      const hasSearchSrc = await page.evaluate(
        () => document.getElementById('docs-search-command')?.hasAttribute('data-search-src') === true,
      )
      check('dev 页面带 data-search-src（搜索入口就绪）', hasSearchSrc)

      await page.evaluate(() => {
        ;(window as any).__hotMarker = 42 // 整页刷新会丢失；热更新必须保留
        window.scrollTo({ top: 600, behavior: 'instant' })
      })
      await page.waitForTimeout(400)
      const scrollBefore = await page.evaluate(() => window.scrollY)

      const stamp = `热更新检查点${Date.now()}`
      await writeFile(DEMO_MD, originalMd + `\n## ${stamp}\n\n热更新实测段落。\n`, 'utf8')
      // 120ms 合并防抖 + fetch + swap
      await page.waitForTimeout(1800)

      const markerKept = await page.evaluate(() => (window as any).__hotMarker === 42)
      check('热更新不整页刷新（marker 保留）', markerKept)
      const newHeadingVisible = await page.evaluate((text) => {
        const headings = [...document.querySelectorAll('main.docs-content h2')]
        return headings.some((heading) => heading.textContent?.includes(text))
      }, stamp)
      check('热更新后新内容出现', newHeadingVisible)
      const scrollAfter = await page.evaluate(() => window.scrollY)
      check('滚动位置保留', scrollAfter === scrollBefore, `before=${scrollBefore} after=${scrollAfter}`)
      const tocUpdated = await page.evaluate((text) => {
        // oas-anchor 的目录数据在 items 属性（shadow 渲染），SPA/热更新同步即更新
        return (document.querySelector('.docs-toc oas-anchor')?.getAttribute('items') ?? '').includes(text)
      }, stamp)
      check('TOC 随热更新同步', tocUpdated)

      // 还原文件 → 内容随热更新消失
      await writeFile(DEMO_MD, originalMd, 'utf8')
      await page.waitForTimeout(1800)
      const restored = await page.evaluate((text) => {
        return ![...document.querySelectorAll('main.docs-content h2')].some((heading) => heading.textContent?.includes(text))
      }, stamp)
      check('还原文件后热更新回滚', restored)
      const markerStill = await page.evaluate(() => (window as any).__hotMarker === 42)
      check('回滚仍未整页刷新', markerStill)

      // ── 2. dev 搜索 ─────────────────────────────────────
      // 等待后台索引建好（启动即建，几秒内完成）
      await page.waitForTimeout(2500)

      /** 向搜索弹层输入：面板在 oas-command portal 宿主的 open shadow 里（CSS 穿透）。 */
      const fillSearch = async (text: string) => {
        const portalInput = page.locator('[data-oas-command-portal] input')
        const fallbackInput = page.locator('#docs-search-command input')
        const target = (await portalInput.count()) > 0 ? portalInput : fallbackInput
        await target.first().fill(text)
      }

      await page.click('#docs-search-trigger')
      await page.waitForFunction(
        () => document.getElementById('docs-search-command')?.hasAttribute('open') === true,
        { timeout: 5000 },
      )
      await page.waitForTimeout(600)
      await fillSearch('容器')
      await page.waitForFunction(() => {
        const el = document.getElementById('docs-search-command')
        const items = JSON.parse(el?.getAttribute('items') ?? '[]')
        return Array.isArray(items) && items.length > 0
      }, { timeout: 10_000 })
      const hitCount = await page.evaluate(() => JSON.parse(document.getElementById('docs-search-command')?.getAttribute('items') ?? '[]').length)
      check('dev 搜索命中结果', hitCount > 0, `results=${hitCount}`)

      // 摘要高亮（dev 与 build 同管线）：shadow 内 option-desc 存在 mark
      const markInfo = await page.evaluate(() => {
        const command = document.getElementById('docs-search-command')
        const roots = [command?.shadowRoot]
        for (const host of document.querySelectorAll('[data-oas-command-portal]')) roots.push(host.shadowRoot)
        for (const root of roots) {
          if (!root) continue
          const marks = root.querySelectorAll('[part="option-desc"] mark')
          if (marks.length > 0) {
            const first = marks[0]
            return { count: marks.length, text: first.textContent, tag: first.tagName, img: root.querySelectorAll('img, script, onerror').length }
          }
        }
        return null
      })
      check('摘要关键词 mark 高亮存在', markInfo !== null && markInfo.count > 0, markInfo ? `marks=${markInfo.count} first="${markInfo.text}"` : 'none')
      check('高亮节点为 mark 元素且无注入元素', markInfo !== null && markInfo.tag === 'MARK' && markInfo.img === 0)

      // XSS 样查询词：不产生注入
      await fillSearch('<img src=x onerror=alert(1)>')
      await page.waitForTimeout(900)
      const xssSafe = await page.evaluate(() => {
        const command = document.getElementById('docs-search-command')
        const roots = [command?.shadowRoot]
        for (const host of document.querySelectorAll('[data-oas-command-portal]')) roots.push(host.shadowRoot)
        for (const root of roots) {
          if (!root) continue
          if (root.querySelectorAll('img').length > 0) return false
        }
        const items = JSON.parse(document.getElementById('docs-search-command')?.getAttribute('items') ?? '[]')
        // 有结果时描述里应是转义后的文本（无 img 元素即无注入）
        return true
      })
      check('XSS 样查询词无注入', xssSafe)
      await page.keyboard.press('Escape')

      // 改内容 → 新关键词可被搜索命中
      const keyword = `独有检索词${Date.now()}`
      await writeFile(DEMO_MD, originalMd + `\n## ${keyword}验证页\n\n${keyword} 内容段落。\n`, 'utf8')
      // 内容热更新事件 + 索引防抖重建（500ms）+ pagefind 构建
      await page.waitForTimeout(4000)
      await page.click('#docs-search-trigger')
      await page.waitForFunction(
        () => document.getElementById('docs-search-command')?.hasAttribute('open') === true,
        { timeout: 5000 },
      )
      await page.waitForTimeout(400)
      await fillSearch(keyword)
      await page.waitForFunction(() => {
        const el = document.getElementById('docs-search-command')
        const items = JSON.parse(el?.getAttribute('items') ?? '[]')
        return Array.isArray(items) && items.length > 0
      }, { timeout: 15_000 })
      check('内容变更后搜索命中新内容', true, `keyword=${keyword}`)
      await fillSearch('')

      // 点击结果 SPA 跳转
      await fillSearch('组件演示')
      await page.waitForFunction(() => {
        const el = document.getElementById('docs-search-command')
        const items = JSON.parse(el?.getAttribute('items') ?? '[]')
        return Array.isArray(items) && items.length > 0
      }, { timeout: 10_000 })
      await page.keyboard.press('Enter') // 选中高亮第一项 → oas-select → SPA 跳转
      await page.waitForTimeout(1200)
      const spaUrl = page.url()
      check('点击搜索结果 SPA 跳转', new URL(spaUrl).pathname === '/components/demo', spaUrl)
      await page.keyboard.press('Escape')

      // 还原内容文件（等待热更新落盘后再核对 console）
      await writeFile(DEMO_MD, originalMd, 'utf8')
      await page.waitForTimeout(1500)

      const realErrors = consoleErrors.filter((entry) => !entry.includes('Failed to load resource'))
      check('console 零告警（error/warning/pageerror）', realErrors.length === 0, realErrors.slice(0, 3).join(' | '))
    } catch (error) {
      flowFailed = true
      check('流程完成', false, error instanceof Error ? error.message.split('\n')[0] : String(error))
    } finally {
      await writeFile(DEMO_MD, originalMd, 'utf8')
      await stopDevServer(child)
      const output = getOutput()
      if (output.trim() !== '' && flowFailed) {
        console.log('[dev-test] dev server 输出（末尾）：')
        console.log(output.split('\n').slice(-12).join('\n'))
      }
    }
  })
})
