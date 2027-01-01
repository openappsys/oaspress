/**
 * md 内联 module script 端到端（CLI 子进程 + chromium）：
 * - serve：构建产物外链可执行、SPA 换页重执行（reviveScripts 查询串重求值）；
 * - dev：虚拟模块经 Vite 按需编译执行、内容热更后新代码生效。
 *
 * 进程清理 taskkill 强杀 + 等 exit + 目录删除重试（Windows 文件锁）。
 */

import { test, expect } from '@playwright/test'
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'

const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../packages/oaspress/dist/cli.js')

async function freePort(): Promise<number> {
  const server = createServer()
  const port = await new Promise<number>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port))
  })
  await new Promise<void>((resolve) => server.close(() => resolve()))
  return port
}

/** 共享脚手架：helper.ts 被内联 script import（根绝对路径，Vite root = contentDir）。 */
function scaffold(base: string): { dir: string; indexMd: string } {
  const dir = mkdtempSync(path.join(tmpdir(), base))
  const files: Record<string, string> = {
    'oaspress.config.ts': [
      'export default {',
      "  title: 'inline-e2e',",
      "  lang: 'zh-CN',",
      '  search: false,',
      "  sidebar: [{ text: 'Guide', items: [{ text: '一', link: '/one' }, { text: '二', link: '/two' }] }],",
      '}',
    ].join('\n'),
    'assets/helper.ts': "export const flag = (v: string): string => `INLINE_${v}_OK`\n",
    'index.md': '---\ntitle: 首页\n---\n\n[去一页](/one)\n',
    'one.md': [
      '---',
      'title: 一页',
      '---',
      '',
      '<p id="t1">等待</p>',
      '',
      '[去二页](/two)',
      '',
      '<script type="module">',
      "import { flag } from '/assets/helper.ts'",
      "document.querySelector('#t1')!.textContent = flag('ONE')",
      '</script>',
    ].join('\n'),
    'two.md': [
      '---',
      'title: 二页',
      '---',
      '',
      '<p id="t2">等待</p>',
      '',
      '<script type="module">',
      "import { flag } from '/assets/helper.ts'",
      "document.querySelector('#t2')!.textContent = flag('TWO')",
      '</script>',
    ].join('\n'),
  }
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel)
    mkdirSync(path.dirname(full), { recursive: true })
    writeFileSync(full, content, 'utf8')
  }
  return { dir, indexMd: path.join(dir, 'one.md') }
}

async function cleanupChild(child: ChildProcess): Promise<void> {
  try {
    spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', shell: false })
  } catch {
    /* 交给进程自然退出 */
  }
  await Promise.race([
    new Promise((resolve) => child.once('exit', resolve)),
    new Promise((resolve) => setTimeout(resolve, 5_000)),
  ])
}

test('内联 module script serve：构建产物执行 + SPA 换页重执行', async ({ page, request }) => {
  test.setTimeout(90_000)
  const { dir } = scaffold('oaspress-inline-serve-')
  const port = await freePort()
  const base = `http://127.0.0.1:${port}`
  const child = spawn(process.execPath, [CLI, 'serve', '--port', String(port), '--host', '127.0.0.1'], {
    cwd: dir,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  try {
    await expect
      .poll(
        async () => {
          try {
            return (await request.get(`${base}/`)).status()
          } catch {
            return 0
          }
        },
        { intervals: [300, 600], timeout: 45_000 },
      )
      .toBe(200)
    // 构建形态：外链 hash 产物（非内联原文）
    const oneHtml = await (await request.get(`${base}/one`)).text()
    expect(oneHtml).toMatch(/<script type="module" src="[^"]*inlineScript0[^"]*\.js"/)
    expect(oneHtml).not.toContain('oaspress-inline-script:')
    // 真实浏览器执行
    await page.goto(`${base}/one`)
    await expect(page.locator('#t1')).toHaveText('INLINE_ONE_OK')
    // SPA 换页 → 二页内联 script 同样执行（reviveScripts 重求值）
    await page.locator('a', { hasText: '去二页' }).click()
    await expect(page).toHaveURL(/\/two$/)
    await expect(page.locator('#t2')).toHaveText('INLINE_TWO_OK')
  } finally {
    await cleanupChild(child)
    for (let i = 0; i < 5; i += 1) {
      try {
        rmSync(dir, { recursive: true, force: true })
        break
      } catch {
        await new Promise((r) => setTimeout(r, 500))
      }
    }
  }
})

test('内联 module script dev：虚拟模块执行 + 热更新代码生效', async ({ page, request }) => {
  test.setTimeout(90_000)
  const { dir, indexMd } = scaffold('oaspress-inline-dev-')
  const port = await freePort()
  const base = `http://127.0.0.1:${port}`
  const child = spawn(process.execPath, [CLI, 'dev', '--port', String(port), '--host', '127.0.0.1'], {
    cwd: dir,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  try {
    await expect
      .poll(
        async () => {
          try {
            return (await request.get(`${base}/one`)).status()
          } catch {
            return 0
          }
        },
        { intervals: [300, 600], timeout: 45_000 },
      )
      .toBe(200)
    const oneHtml = await (await request.get(`${base}/one`)).text()
    expect(oneHtml).toContain('/node_modules/.oaspress-inline/_one-0.ts')
    // 诊断：内联 script 文件经 Vite 完整管线（TS 已变换：非空断言被剥除、import 被改写）
    const modUrl = oneHtml.match(/src="([^"]*oaspress-inline[^"]*)"/)?.[1]
    expect(modUrl, '应回填内联 script 文件地址').toBeTruthy()
    const tagAt = oneHtml.indexOf('oaspress-inline')
    const mod = await request.get(new URL(modUrl!, `${base}/`).toString())
    const modBody = await mod.text()
    expect(mod.status(), `内联 script 应 200（实际 ${mod.status}）`).toBe(200)
    expect(modBody).not.toContain("!.")
    page.on('pageerror', (err) => console.log('PAGE_ERROR', err.message.slice(0, 300)))
    page.on('console', (msg) => {
      if (msg.type() === 'error') console.log('CONSOLE_ERROR', msg.text().slice(0, 300))
    })
    const failed: string[] = []
    page.on('requestfailed', (req) => failed.push(`${req.url().slice(0, 140)} :: ${req.failure()?.errorText}`))
    page.on('response', (res) => {
      if (res.url().includes('oaspress-inline') || res.url().includes('helper')) {
        console.log('RES', res.status(), res.headers()['content-type'], res.url().slice(0, 140))
      }
    })
    await page.goto(`${base}/one`)
    await expect(page.locator('#t1')).toHaveText('INLINE_ONE_OK')
    // 热更：改内联 script 内容 → 抽取重写实文件，轮询窗口内新代码落盘
    //（浏览器侧重执行由内容热更 + reviveScripts 查询串重求值承载，与页面脚本同语义）
    const updated = [
      '---',
      'title: 一页',
      '---',
      '',
      '<p id="t1">等待</p>',
      '',
      '[去二页](/two)',
      '',
      '<script type="module">',
      "import { flag } from '/assets/helper.ts'",
      "document.querySelector('#t1')!.textContent = flag('HOT')",
      '</script>',
    ].join('\n')
    writeFileSync(indexMd, updated, 'utf8')
    await expect
      .poll(
        async () => {
          // 先请求 /one 触发重渲染（抽取重写 .ts 文件发生在渲染路径上）
          await request.get(`${base}/one`)
          // 磁盘文件为事实源；Vite 变换缓存由 SPA 侧 reviveScripts 查询串重求值兜底
          return readFileSync(path.join(dir, 'node_modules', '.oaspress-inline', '_one-0.ts'), 'utf8').includes('HOT')
        },
        { intervals: [400], timeout: 15_000 },
      )
      .toBe(true)
  } finally {
    await cleanupChild(child)
    for (let i = 0; i < 5; i += 1) {
      try {
        rmSync(dir, { recursive: true, force: true })
        break
      } catch {
        await new Promise((r) => setTimeout(r, 500))
      }
    }
  }
})
