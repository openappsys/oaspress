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

test.afterAll(async () => {
  if (child) {
    try {
      spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', shell: false })
    } catch {
      /* Windows 强杀失败则交给进程自然退出 */
    }
    // 等进程真正退出再清理目录（Windows 文件锁；taskkill 是异步信号）——serve-observability 同款
    await Promise.race([
      new Promise((resolve) => child!.once('exit', resolve)),
      new Promise((resolve) => setTimeout(resolve, 5_000)),
    ])
  }
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      rmSync(TMP, { recursive: true, force: true })
      break
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 500))
    }
  }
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
  // slug 覆写文章：canonical 路由 /posts/hello（文件路径路由应 404）
  writePost('2026-03-05-hello.md', 'DEV_POST_SLUG', '2026-03-04', 'slug: hello\n')
  writeFileSync(path.join(TMP, 'index.md'), '---\ntitle: 首页\n---\n\n首页。\n', 'utf8')
  // 根 500.md：dev 与 build 同口径排除（N2）——/500 应 404、不进 sitemap
  writeFileSync(path.join(TMP, '500.md'), '---\ntitle: 自定义 500\n---\n\nDEV_500_MARKER\n', 'utf8')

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
      { intervals: [300, 600], timeout: 45_000 },
    )
    .toBe(200)

  // 列表页与标签页（dev 合成路由）
  const list = await request.get(`${base}/posts`)
  expect(list.status()).toBe(200)
  const listText = await list.text()
  expect(listText).toContain('DEV_POST_A')
  const tag = await request.get(`${base}/posts/tags/devtag`)
  expect(tag.status()).toBe(200)
  expect(await tag.text()).toContain('DEV_POST_A')

  // rss.xml（dev 即时构建；专用 Content-Type）
  const rss = await request.get(`${base}/rss.xml`)
  expect(rss.status()).toBe(200)
  expect(rss.headers()['content-type']).toContain('application/rss+xml')
  expect(await rss.text()).toContain('DEV_POST_A')

  // draft：dev 渲染 + 徽标，但不在列表与 feed
  const draft = await request.get(`${base}/posts/c`)
  expect(draft.status()).toBe(200)
  const draftText = await draft.text()
  expect(draftText).toContain('blog-draft-badge')
  expect(draftText).toContain('noindex')
  expect(listText).not.toContain('DEV_POST_DRAFT')
  expect(await rss.text()).not.toContain('DEV_POST_DRAFT')

  // autodiscovery：dev 页面 head 注入 rss alternate（与 build/serve 同口径）
  expect(listText).toContain('rel="alternate"')
  expect(listText).toContain('type="application/rss+xml"')

  // slug 覆写：canonical 路由可达，文件路径路由 404（与 build 单 canonical 对齐）
  expect((await request.get(`${base}/posts/hello`)).status()).toBe(200)
  expect((await request.get(`${base}/posts/2026-03-05-hello`)).status()).toBe(404)

  // 内容热更：改文章标题 + 换标签 → 轮询窗口内文章 / 列表 / 标签路由 / feed 全部随新快照（K3.1 I2）
  writePost('a.md', 'DEV_POST_A2', '2026-03-05', 'tags: [devtag2]\n')
  await expect
    .poll(
      async () => (await (await request.get(`${base}/posts/a`)).text()).includes('DEV_POST_A2'),
      { intervals: [400], timeout: 15_000 },
    )
    .toBe(true)
  await expect
    .poll(
      async () => (await (await request.get(`${base}/posts`)).text()).includes('DEV_POST_A2'),
      { intervals: [400], timeout: 15_000 },
    )
    .toBe(true)
  // 新标签路由上线、旧标签路由下线；RSS 用新标题
  await expect
    .poll(
      async () => (await request.get(`${base}/posts/tags/devtag2`)).status(),
      { intervals: [400], timeout: 15_000 },
    )
    .toBe(200)
  expect((await request.get(`${base}/posts/tags/devtag`)).status()).toBe(404)
  const rssAfter = await (await request.get(`${base}/rss.xml`)).text()
  expect(rssAfter).toContain('DEV_POST_A2')
  expect(rssAfter).not.toContain('DEV_POST_A</title>')

  // dev sitemap / llms 走 blog 投影（K3.1 I3）：canonical slug 路由入册、文件路由与 draft 不入册
  const sitemap = await (await request.get(`${base}/sitemap.xml`)).text()
  expect(sitemap).toContain('https://dev.example.com/posts/hello</loc>')
  expect(sitemap).not.toContain('/posts/2026-03-05-hello</loc>')
  expect(sitemap).not.toContain('/posts/c</loc>')
  expect(sitemap).toContain('https://dev.example.com/posts</loc>')
  const llms = await (await request.get(`${base}/llms.txt`)).text()
  expect(llms).not.toContain('DEV_POST_DRAFT')

  // 根 500.md 排除（N2）：/500 不渲染、/500.md 不暴露原文（404 + 404 页）、sitemap 不含
  expect((await request.get(`${base}/500`)).status()).toBe(404)
  const md500 = await request.get(`${base}/500.md`)
  expect(md500.status()).toBe(404)
  expect(await md500.text()).not.toContain('DEV_500_MARKER')
  expect(sitemap).not.toContain('/500</loc>')

  // 新增文章热更（N1）：新文章进列表、有 meta 块、标签路由可用
  writePost('new.md', 'DEV_POST_NEW', '2026-03-06', 'tags: [newtag]\n')
  await expect
    .poll(
      async () => (await (await request.get(`${base}/posts`)).text()).includes('DEV_POST_NEW'),
      { intervals: [400], timeout: 15_000 },
    )
    .toBe(true)
  const newPost = await (await request.get(`${base}/posts/new`)).text()
  expect(newPost).toContain('<time datetime="2026-03-06">')
  await expect
    .poll(
      async () => (await request.get(`${base}/posts/tags/newtag`)).status(),
      { intervals: [400], timeout: 15_000 },
    )
    .toBe(200)

  // 删除文章（N1）：路由变 404，全站不 500
  rmSync(path.join(TMP, 'posts', '2026-03-05-hello.md'), { force: true })
  await expect
    .poll(
      async () => (await request.get(`${base}/posts/hello`)).status(),
      { intervals: [400], timeout: 15_000 },
    )
    .toBe(404)
  expect((await request.get(`${base}/`)).status()).toBe(200)
  expect((await request.get(`${base}/posts`)).status()).toBe(200)
})

test('blog dev：blog.rss=false 时不服务 /rss.xml（与 build/serve 门控同口径）', async ({ request }) => {
  test.setTimeout(90_000)
  const dir = path.join(TMP, 'rss-off-site')
  mkdirSync(path.join(dir, 'posts'), { recursive: true })
  writeFileSync(
    path.join(dir, 'oaspress.config.ts'),
    [
      'export default {',
      "  title: 'rss-off',",
      "  lang: 'zh-CN',",
      '  search: false,',
      "  siteUrl: 'https://dev.example.com',",
      "  sidebar: [{ text: 'Guide', items: [{ text: '首页', link: '/' }] }],",
      '  blog: { rss: false },',
      '}',
    ].join('\n'),
    'utf8',
  )
  writeFileSync(path.join(dir, 'index.md'), '---\ntitle: 首页\n---\n\n首页。\n', 'utf8')
  writeFileSync(
    path.join(dir, 'posts', 'a.md'),
    '---\ntitle: RSS_OFF_POST\ndate: 2026-03-05\n---\n\n正文。\n',
    'utf8',
  )
  const port = await freePort()
  const base = `http://127.0.0.1:${port}`
  const offChild = spawn(process.execPath, [CLI, 'dev', '--port', String(port), '--host', '127.0.0.1'], {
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
    // rss:false → /rss.xml 不服务（页面类请求 → 404 页）
    expect((await request.get(`${base}/rss.xml`)).status()).toBe(404)
    // 列表页也不注入 autodiscovery
    const listText = await (await request.get(`${base}/posts`)).text()
    expect(listText).not.toContain('application/rss+xml')
  } finally {
    try {
      spawnSync('taskkill', ['/PID', String(offChild.pid), '/T', '/F'], { stdio: 'ignore', shell: false })
    } catch {
      /* 交给进程自然退出 */
    }
    // 等子进程退出再让 afterAll 统一清理（Windows 文件锁——N4）
    await Promise.race([
      new Promise((resolve) => offChild.once('exit', resolve)),
      new Promise((resolve) => setTimeout(resolve, 5_000)),
    ])
  }
})