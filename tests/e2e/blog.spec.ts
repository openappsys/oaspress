/**
 * blog 生产形态 e2e（CLI `oaspress serve` 子进程 + 真实 socket + chromium）：
 * - 列表 / 文章 / 标签 / rss 在 serve 按需渲染下可用；
 * - 多语言正交：zh / en 各有列表与 feed，互不串内容；
 * - SPA 导航：列表点击进文章为客户端路由（内容切换无整页刷新语义）。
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
const TMP = mkdtempSync(path.join(tmpdir(), 'oaspress-blog-e2e-'))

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

test('blog serve：列表/文章/标签/RSS + 多语言正交 + SPA 导航', async ({ request, page }) => {
  test.setTimeout(90_000)
  mkdirSync(path.join(TMP, 'posts'), { recursive: true })
  mkdirSync(path.join(TMP, 'en', 'posts'), { recursive: true })
  writeFileSync(
    path.join(TMP, 'oaspress.config.ts'),
    [
      'export default {',
      "  title: 'blog-e2e',",
      "  lang: 'zh-CN',",
      '  search: false,',
      "  siteUrl: 'https://e2e.example.com',",
      "  sidebar: [{ text: 'Guide', items: [{ text: '首页', link: '/' }] }],",
      '  blog: {},',
      '  locales: {',
      "    root: { label: '简体中文', lang: 'zh-CN' },",
      '    en: {',
      "      label: 'English',",
      "      lang: 'en',",
      "      title: 'Blog E2E EN',",
      "      sidebar: [{ text: 'Guide', items: [{ text: 'Home', link: '/' }] }],",
      '    },',
      '  },',
      '}',
    ].join('\n'),
    'utf8',
  )
  const writeMd = (rel: string, title: string, date: string, extra = ''): void => {
    const full = path.join(TMP, rel)
    mkdirSync(path.dirname(full), { recursive: true })
    writeFileSync(full, `---\ntitle: ${title}\ndate: ${date}\n${extra}---\n\n${title} body.\n`, 'utf8')
  }
  writeMd('index.md', '首页', '2026-01-01')
  writeMd('en/index.md', 'Home', '2026-01-01')
  writeMd('posts/a.md', 'BLOG_ZH_A', '2026-03-05', 'tags: [e2e标签]\n')
  writeMd('posts/b.md', 'BLOG_ZH_B', '2026-02-01')
  writeMd('en/posts/ea.md', 'BLOG_EN_A', '2026-03-06', 'tags: [entag]\n')

  const port = await freePort()
  const base = `http://127.0.0.1:${port}`
  child = spawn(process.execPath, [CLI, 'serve', '--port', String(port), '--host', '127.0.0.1'], {
    cwd: TMP,
    stdio: ['ignore', 'pipe', 'pipe'],
  })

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

  // 列表（zh）：两篇文章按日期倒序
  const list = await request.get(`${base}/posts`)
  expect(list.status()).toBe(200)
  const listText = await list.text()
  expect(listText).toContain('BLOG_ZH_A')
  expect(listText).toContain('BLOG_ZH_B')
  expect(listText.indexOf('BLOG_ZH_A')).toBeLessThan(listText.indexOf('BLOG_ZH_B'))

  // 文章页：h1 / 时间 / 日期序上下页（b 较旧 → 下一篇 = a）
  const postB = await request.get(`${base}/posts/b`)
  expect(postB.status()).toBe(200)
  const postBText = await postB.text()
  expect(postBText).toContain('<h1>BLOG_ZH_B</h1>')
  expect(postBText).toContain('<time datetime="2026-02-01">')
  expect(postBText).toContain('href="/posts/a"')

  // 未知文章路由 → 404 页
  expect((await request.get(`${base}/posts/nope`)).status()).toBe(404)

  // 标签页聚合（中文标签端到端：请求自动编码、服务端解码匹配）
  const tag = await request.get(`${base}/posts/tags/e2e标签`)
  expect(tag.status()).toBe(200)
  expect(await tag.text()).toContain('BLOG_ZH_A')

  // RSS（zh feed 只含 zh 文章）
  const rss = await request.get(`${base}/rss.xml`)
  expect(rss.status()).toBe(200)
  const rssText = await rss.text()
  expect(rssText).toContain('BLOG_ZH_A')
  expect(rssText).not.toContain('BLOG_EN_A')

  // 多语言正交：en 列表 / en feed
  const enList = await request.get(`${base}/en/posts`)
  expect(enList.status()).toBe(200)
  const enListText = await enList.text()
  expect(enListText).toContain('BLOG_EN_A')
  expect(enListText).not.toContain('BLOG_ZH_A')
  const enRss = await request.get(`${base}/en/rss.xml`)
  expect(enRss.status()).toBe(200)
  expect(await enRss.text()).toContain('BLOG_EN_A')

  // SPA 导航：列表点击文章卡片 → 客户端路由切到文章页（h1 即文章标题）
  await page.goto(`${base}/posts`)
  await page.locator('article.blog-card a', { hasText: 'BLOG_ZH_A' }).click()
  await expect(page).toHaveURL(/\/posts\/a$/)
  await expect(page.locator('h1')).toHaveText('BLOG_ZH_A')
})

test('blog serve（base 子路径）：列表/feed 可用且绝对 URL 无双斜杠', async ({ request }) => {
  test.setTimeout(90_000)
  const dir = path.join(TMP, 'base-site')
  mkdirSync(path.join(dir, 'posts'), { recursive: true })
  writeFileSync(
    path.join(dir, 'oaspress.config.ts'),
    [
      'export default {',
      "  title: 'blog-base-e2e',",
      "  lang: 'zh-CN',",
      '  search: false,',
      "  siteUrl: 'https://base.example.com',",
      "  base: '/docs',",
      "  sidebar: [{ text: 'Guide', items: [{ text: '首页', link: '/' }] }],",
      '  blog: {},',
      '}',
    ].join('\n'),
    'utf8',
  )
  writeFileSync(path.join(dir, 'index.md'), '---\ntitle: 首页\n---\n\n首页。\n', 'utf8')
  writeFileSync(
    path.join(dir, 'posts', 'a.md'),
    '---\ntitle: BASE_POST_A\ndate: 2026-03-05\ntags: [basetag]\n---\n\nBASE_POST_A body.\n',
    'utf8',
  )
  const port = await freePort()
  const base = `http://127.0.0.1:${port}`
  const baseChild = spawn(process.execPath, [CLI, 'serve', '--port', String(port), '--host', '127.0.0.1'], {
    cwd: dir,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  try {
    await expect
      .poll(
        async () => {
          try {
            return (await request.get(`${base}/docs/`)).status()
          } catch {
            return 0
          }
        },
        { intervals: [300, 600], timeout: 45_000 },
      )
      .toBe(200)

    // 列表页在 base 下可用，页内 href 全部带部署前缀（K3.1 C2）
    const list = await request.get(`${base}/docs/posts`)
    expect(list.status()).toBe(200)
    const listHtml = await list.text()
    expect(listHtml).toContain('BASE_POST_A')
    expect(listHtml).toContain('href="/docs/posts/a"')
    expect(listHtml).toContain('href="/docs/posts/tags/basetag"')

    // feed：item 绝对链接 = siteUrl + base + route，无双斜杠
    const rss = await request.get(`${base}/rss.xml`)
    expect(rss.status()).toBe(200)
    const rssText = await rss.text()
    expect(rssText).toContain('https://base.example.com/docs/posts/a')
    expect(rssText).not.toContain('//posts')

    // autodiscovery href 同样无双斜杠
    const listText = await list.text()
    expect(listText).toContain('https://base.example.com/docs/rss.xml')
    expect(listText).not.toContain('docs//rss')
  } finally {
    try {
      spawnSync('taskkill', ['/PID', String(baseChild.pid), '/T', '/F'], { stdio: 'ignore', shell: false })
    } catch {
      /* 交给进程自然退出 */
    }
    // 等子进程退出再让 afterAll 统一清理（Windows 文件锁——N4）
    await Promise.race([
      new Promise((resolve) => baseChild.once('exit', resolve)),
      new Promise((resolve) => setTimeout(resolve, 5_000)),
    ])
  }
})