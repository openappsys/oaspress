/**
 * blog dev 链路 e2e（CLI `oaspress dev` 子进程 + 真实 socket）：
 * - 列表页 / 标签页 / rss.xml 在 dev 下可用（与 build 同渲染核语义）；
 * - draft 文章在 dev 渲染（徽标 + noindex），不进列表 / feed；
 * - posts 内容热更（dev HMR 窗口内新内容上线）。
 *
 * 进程清理 taskkill 强杀（Windows 不强杀会挂住子进程）。
 */

import { test, expect } from '@playwright/test'
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'

const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../packages/oaspress/dist/cli.js')
const TMP = mkdtempSync(path.join(tmpdir(), 'oaspress-blog-dev-e2e-'))

let child: ChildProcess | null = null

test.afterAll(() => {
  if (child) {
    try {
      spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', shell: false })
    } catch {
      /* Windows 强杀失败则交给进程自然退出 */
    }
  }
  rmSync(TMP, { recursive: true, force: true })
})

async function freePort(): Promise<number> {
  const server = createServer()
  const port = await new Promise<number>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port))
  })
  await new Promise<void>((resolve) => server.close(() => resolve()))
  return port
}

test('blog dev：列表/标签/rss 可用、draft 渲染带徽标、内容热更', async ({ request }) => {
  test.setTimeout(90_000)
  mkdirSync(path.join(TMP, 'posts'), { recursive: true })
  writeFileSync(
    path.join(TMP, 'oaspress.config.ts'),
    [
      'export default {',
      "  title: 'blog-dev-e2e',",
      "  lang: 'zh-CN',",
      '  search: false,',
      "  siteUrl: 'https://dev.example.com',",
      "  sidebar: [{ text: 'Guide', items: [{ text: '首页', link: '/' }] }],",
      '  blog: {},',
      '}',
    ].join('\n'),
    'utf8',
  )
  const writePost = (name: string, title: string, date: string, extra = ''): void => {
    writeFileSync(
      path.join(TMP, 'posts', name),
      `---\ntitle: ${title}\ndate: ${date}\n${extra}---\n\n${title} 正文。\n`,
      'utf8',
    )
  }
  writePost('a.md', 'DEV_POST_A', '2026-03-05', 'tags: [devtag]\n')
  writePost('c.md', 'DEV_POST_DRAFT', '2026-03-01', 'draft: true\n')
  writeFileSync(path.join(TMP, 'index.md'), '---\ntitle: 首页\n---\n\n首页。\n', 'utf8')

  const port = await freePort()
  const base = `http://127.0.0.1:${port}`
  child = spawn(process.execPath, [CLI, 'dev', '--port', String(port), '--host', '127.0.0.1'], {
    cwd: TMP,
    stdio: ['ignore', 'pipe', 'pipe'],
  })

  // dev 就绪（首页可访问）
  await expect
    .poll(
      async () => {
        try {
          return (await request.get(`${base}/`)).status()
        } catch {
          return 0
        }
      },
      { intervals: [300, 600], timeout: 30_000 },
    )
    .toBe(200)

  // 列表页与标签页（dev 合成路由）
  const list = await request.get(`${base}/posts`)
  expect(list.status()).toBe(200)
  expect(await list.text()).toContain('DEV_POST_A')
  const tag = await request.get(`${base}/posts/tags/devtag`)
  expect(tag.status()).toBe(200)
  expect(await tag.text()).toContain('DEV_POST_A')

  // rss.xml（dev 即时构建）
  const rss = await request.get(`${base}/rss.xml`)
  expect(rss.status()).toBe(200)
  expect(await rss.text()).toContain('DEV_POST_A')

  // draft：dev 渲染 + 徽标，但不在列表与 feed
  const draft = await request.get(`${base}/posts/c`)
  expect(draft.status()).toBe(200)
  const draftText = await draft.text()
  expect(draftText).toContain('blog-draft-badge')
  expect(draftText).toContain('noindex')
  expect(await list.text()).not.toContain('DEV_POST_DRAFT')
  expect(await rss.text()).not.toContain('DEV_POST_DRAFT')

  // 内容热更：改文章标题 → 轮询窗口内上线
  writePost('a.md', 'DEV_POST_A2', '2026-03-05', 'tags: [devtag]\n')
  await expect
    .poll(
      async () => (await (await request.get(`${base}/posts/a`)).text()).includes('DEV_POST_A2'),
      { intervals: [400], timeout: 15_000 },
    )
    .toBe(true)
})
