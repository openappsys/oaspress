/**
 * v0.1.3 发布前整体评审（异模型独立终审，2027-01-02）Important 项修复守卫：
 * I1 blog 列表页 h1（axe page-has-heading-one）
 * I2 plainExcerpt 硬换行段落 / 主题分隔不误吞
 * I3 绝对 URL 出口（canonical/sitemap/RSS/JSON-LD）路由段百分号编码
 * I4 serve 客户端中断销毁源流（staging 计数 / 目录泄漏回归）
 * I5 「全行 JSON」日志契约（error 统一 stdout + ssg 告警收编 logger）
 * I6 500.md 同口径过内联 script 抽取 / 门禁 / 页面脚本管线
 */

import { describe, it, expect, vi, afterEach } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { get as httpGet, createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { buildSite, createSiteRenderer } from '../../packages/oaspress/src/ssg.js'
import { startServeServer, createLogger, type ServeServerHandle } from '../../packages/oaspress/src/serve.js'
import { normalizeUserConfig } from '../../packages/oaspress/src/config.js'
import { plainExcerpt } from '../../packages/oaspress/src/blog.js'
import { absolutePageUrl } from '../../packages/oaspress/src/seo.js'

function scaffold(prefix: string, files: Record<string, string>): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix))
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel)
    mkdirSync(path.dirname(full), { recursive: true })
    writeFileSync(full, content, 'utf8')
  }
  return dir
}

const SIDEBAR = [{ text: 'Guide', items: [{ text: '首页', link: '/' }] }]

afterEach(() => {
  vi.restoreAllMocks()
})

describe('I1 blog 列表页 h1', () => {
  it('buildSite：列表页输出 blog-list-title h1（卡片不再无标题起跳）', async () => {
    const src = scaffold('oas-i1-', {
      'index.md': '---\ntitle: 首页\n---\n\n首页。\n',
      'posts/a.md': '---\ntitle: 甲\ndate: 2026-01-01\n---\n\n甲文。\n',
    })
    const config = normalizeUserConfig({
      title: 'I1 站',
      contentDir: src,
      outDir: path.join(src, 'dist'),
      sidebar: SIDEBAR,
      search: false,
      blog: { dir: 'posts', postsPerPage: 10, rss: false },
    })
    const { outDir } = await buildSite({ config, configDir: src })
    const listHtml = readFileSync(path.join(outDir, 'posts/index.html'), 'utf8')
    expect(listHtml).toContain('<h1 class="blog-list-title">I1 站</h1>')
    rmSync(src, { recursive: true, force: true })
  }, 60_000)
})

describe('I2 plainExcerpt 首段语义', () => {
  it('硬换行段落取整段（不再只取首行）', () => {
    const body = '第一行文字\n第二行文字继续\n\n次段。'
    expect(plainExcerpt(body)).toBe('第一行文字 第二行文字继续')
  })

  it('正文以 --- 主题分隔开头不误吞首段', () => {
    const body = '---\n\n首段文字。\n\n末段。'
    expect(plainExcerpt(body)).toContain('首段文字')
    expect(plainExcerpt(body)).not.toContain('末段')
  })

  it('正文以 --- 开头且后续再现 ---（双主题分隔）不误吞首段', () => {
    const body = '---\n\nFirst paragraph kept.\n\n---\n\nSecond paragraph'
    expect(plainExcerpt(body)).toContain('First paragraph kept')
    expect(plainExcerpt(body)).not.toContain('Second paragraph')
  })

  it('完整源（带多行 frontmatter）兼容：剥 frontmatter 取首段', () => {
    const source = '---\ntitle: x\n---\n\n# 大标题\n\n首段。\n\n次段。\n'
    expect(plainExcerpt(source)).toBe('首段。')
  })

  it('完整源 CRLF 兼容：剥 frontmatter 不返 YAML 行', () => {
    const source = '---\r\ntitle: x\r\n---\r\n\r\n# H\r\n\r\n首段。\r\n'
    expect(plainExcerpt(source)).toBe('首段。')
  })

  it('完整源首行为 YAML 注释也能剥（键值行在注释之后）', () => {
    const source = '---\n# 配置注释\ntitle: x\ndate: 2026-01-01\n---\n\n首段。\n\n次段。\n'
    expect(plainExcerpt(source)).toBe('首段。')
  })
})

describe('I3 绝对 URL 出口编码', () => {
  it('absolutePageUrl：Unicode 与空格路由段百分号编码', () => {
    expect(absolutePageUrl('https://x.com/', '/posts/tags/中文')).toBe(
      `https://x.com/posts/tags/${encodeURIComponent('中文')}`,
    )
    expect(absolutePageUrl('https://x.com', '/posts/with space')).toBe(
      'https://x.com/posts/with%20space',
    )
    expect(absolutePageUrl('https://x.com', '/')).toBe('https://x.com/')
  })

  it('buildSite：中文标签的 canonical 编码（route 键原文，出口编码同源）', async () => {
    const src = scaffold('oas-i3-', {
      'index.md': '---\ntitle: 首页\n---\n\n首页。\n',
      'with space.md': '---\ntitle: 空格页\n---\n\n空格页。\n',
      'posts/a.md': '---\ntitle: 甲\ndate: 2026-01-01\ntags: [发布]\n---\n\n甲文。\n',
    })
    const config = normalizeUserConfig({
      title: 'I3 站',
      siteUrl: 'https://i3.example.com',
      contentDir: src,
      outDir: path.join(src, 'dist'),
      sidebar: SIDEBAR,
      search: false,
      blog: { dir: 'posts', postsPerPage: 10, rss: false },
    })
    const { outDir } = await buildSite({ config, configDir: src })
    const tagHtml = readFileSync(path.join(outDir, 'posts/tags/发布/index.html'), 'utf8')
    expect(tagHtml).toContain(
      `<link rel="canonical" href="https://i3.example.com/posts/tags/${encodeURIComponent('发布')}">`,
    )
    // llms 出口同口径编码（Markdown 链接目标含空格不合规）
    const llms = readFileSync(path.join(outDir, 'llms.txt'), 'utf8')
    expect(llms).toContain('https://i3.example.com/with%20space')
    rmSync(src, { recursive: true, force: true })
  }, 60_000)
})

describe('I4 客户端中断不泄漏 staging', () => {
  it('中断大文件下载 → 重建后 staging 目录收敛（计数归零可删）', async () => {
    const big = 'X'.repeat(64 * 1024 * 1024)
    const src = scaffold('oas-i4-', {
      'index.md': '---\ntitle: 首页\n---\n\n首页。\n',
      'public/big.bin': big,
    })
    const config = normalizeUserConfig({
      title: 'I4 站',
      contentDir: src,
      outDir: path.join(src, 'out'),
      sidebar: SIDEBAR,
      search: false,
    })
    const probe = createServer()
    const port = await new Promise<number>((resolve, reject) => {
      probe.once('error', reject)
      probe.listen(0, '127.0.0.1', () => resolve((probe.address() as AddressInfo).port))
    })
    await new Promise<void>((resolve) => probe.close(() => resolve()))
    // staging 根在系统临时目录（mkdtemp 按实例隔离，句柄不暴露）——用前后差集定位本实例
    const pre = new Set(readdirSync(tmpdir()).filter((entry) => entry.startsWith('oaspress-serve-')))
    const handle: ServeServerHandle = await startServeServer({ config, configDir: src, port })
    const stageRoots = readdirSync(tmpdir()).filter(
      (entry) => entry.startsWith('oaspress-serve-') && !pre.has(entry),
    )
    expect(stageRoots, '应定位到本实例 staging 根').toHaveLength(1)
    try {
      // 首包后即中断：源流挂起（修复前计数永不归零）
      await new Promise<void>((resolve, reject) => {
        const req = httpGet({ host: '127.0.0.1', port, path: '/big.bin' }, (res) => {
          res.once('data', () => {
            req.destroy()
            resolve()
          })
          res.resume()
        })
        req.on('error', () => resolve())
      })
      // 重建两代：换核走 staging 目录轮换；泄漏目录在计数归零后被删除调度回收
      await handle.rebuild()
      await new Promise((r) => setTimeout(r, 3_500))
      await handle.rebuild()
      await new Promise((r) => setTimeout(r, 3_500))
      const staging = readdirSync(path.join(tmpdir(), stageRoots[0]!)).filter((entry) =>
        /^staging-/.test(entry),
      )
      // 两次重建 + 过删除宽限后只剩当前代：泄漏会多留一代（修复前实测 2 个）
      expect(staging.length, `staging 应只剩当前代，实际：${staging.join(', ')}`).toBeLessThanOrEqual(1)
    } finally {
      await handle.close().catch(() => {})
      rmSync(src, { recursive: true, force: true })
    }
  }, 120_000)
})

describe('I5 全行 JSON 日志契约', () => {
  it('json 模式 error 也走 stdout（单流采集不丢日志）', () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {})
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const logger = createLogger('json')
    logger.error('渲染失败', { route: '/x' })
    expect(logSpy).toHaveBeenCalledTimes(1)
    const line = JSON.parse(logSpy.mock.calls[0]![0] as string)
    expect(line).toMatchObject({ level: 'error', msg: '渲染失败', route: '/x' })
    expect(errSpy).not.toHaveBeenCalled()
    logger.warn('告警')
    expect(logSpy).toHaveBeenCalledTimes(2)
  })

  it('ssg 告警收编注入 logger（RSS 跳过告警不裸打 console）', async () => {
    const src = scaffold('oas-i5-', {
      'index.md': '---\ntitle: 首页\n---\n\n首页。\n',
      'posts/a.md': '---\ntitle: 甲\ndate: 2026-01-01\n---\n\n甲文。\n',
    })
    const config = normalizeUserConfig({
      title: 'I5 站',
      contentDir: src,
      outDir: path.join(src, 'dist'),
      sidebar: SIDEBAR,
      search: false,
      blog: { dir: 'posts', postsPerPage: 10, rss: true },
    })
    const warnSpy = vi.fn()
    const consoleSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const renderer = await createSiteRenderer({ config, configDir: src, logger: { warn: warnSpy } })
    await renderer.buildAssets()
    await renderer.writeStaticArtifacts()
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('siteUrl 未配置'))
    expect(consoleSpy).not.toHaveBeenCalled()
    rmSync(src, { recursive: true, force: true })
  }, 60_000)

  it('serve --log-format json：启动 + 请求 + 刷新后 stdout 每一行均可 JSON 解析', async () => {
    const src = scaffold('oas-i5b-', {
      'index.md': '---\ntitle: 首页\n---\n\nI5B_MARKER\n',
    })
    const config = normalizeUserConfig({
      title: 'I5B 站',
      contentDir: src,
      outDir: path.join(src, 'out'),
      sidebar: SIDEBAR,
      search: false,
    })
    const probe = createServer()
    const port = await new Promise<number>((resolve, reject) => {
      probe.once('error', reject)
      probe.listen(0, '127.0.0.1', () => resolve((probe.address() as AddressInfo).port))
    })
    await new Promise<void>((resolve) => probe.close(() => resolve()))
    // 拦截 console 输出：oaspress logger 与 Vite 构建输出都经 console 通道——
    // 契约断言「stdout 全行 JSON」。注意此处不 spy process.stdout.write（vitest
    // 自有拦截会绕过 spy 造成假阴性）
    const lines: string[] = []
    const logSpy = vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
      lines.push(args.map(String).join(' '))
    })
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    let handle: ServeServerHandle | undefined
    try {
      handle = await startServeServer({ config, configDir: src, port, logFormat: 'json' })
      await new Promise<void>((resolve, reject) => {
        httpGet({ host: '127.0.0.1', port, path: '/healthz' }, (res) => {
          res.resume()
          res.on('end', () => resolve())
        }).on('error', reject)
      })
      await handle.rebuild()
      const all = [...lines]
      logSpy.mockRestore()
      errSpy.mockRestore()
      warnSpy.mockRestore()
      const nonJson = all
        .join('\n')
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line !== '')
        .filter((line) => {
          try {
            JSON.parse(line)
            return false
          } catch {
            return true
          }
        })
      expect(nonJson, `stdout 混入非 JSON 行：\n${nonJson.slice(0, 5).join('\n')}`).toEqual([])
      // 结构化行确实在场（logger 经 stdout 输出）
      const parsed = all
        .join('\n')
        .split('\n')
        .filter((line) => line.trim() !== '')
        .map((line) => JSON.parse(line) as { level?: string })
      expect(
        parsed.some((entry) => entry.level === 'info'),
        `应捕获到 info 级 JSON 日志（共 ${all.length} 行）`,
      ).toBe(true)
    } finally {
      logSpy.mockRestore()
      errSpy.mockRestore()
      warnSpy.mockRestore()
      await handle?.close().catch(() => {})
      rmSync(src, { recursive: true, force: true })
    }
  }, 120_000)
})

describe('I6 500.md 同口径过脚本管线', () => {
  it('500.md 内联 module script 构建期打包回填（不直出原始内联）', async () => {
    const src = scaffold('oas-i6-', {
      'index.md': '---\ntitle: 首页\n---\n\n首页。\n',
      'assets/helper.ts': "export const marker = 'FIVE_OK'\n",
      '500.md': [
        '---',
        'title: 出错了',
        '---',
        '',
        '<p id="e">错误</p>',
        '',
        '<script type="module">',
        "import { marker } from '/assets/helper.ts'",
        "document.querySelector('#e')!.textContent = marker",
        '</script>',
      ].join('\n'),
    })
    const config = normalizeUserConfig({
      title: 'I6 站',
      contentDir: src,
      outDir: path.join(src, 'dist'),
      sidebar: SIDEBAR,
      search: false,
    })
    const { outDir } = await buildSite({ config, configDir: src })
    const html500 = readFileSync(path.join(outDir, '500.html'), 'utf8')
    expect(html500).toMatch(/<script type="module" src="[^"]*inlineScript0[^"]*\.js"/)
    expect(html500).not.toContain('oaspress-inline-script:')
    expect(html500).not.toContain("import { marker } from")
    // 500.html 落盘产物根：脚本产物地址与客户端资产同基准（根相对 / base 前缀），
    // 不得出现 ../ 深度漂移；且产物文件真实存在（可解析性）
    const srcAttr = html500.match(/<script type="module" src="([^"]*inlineScript0[^"]*\.js)"/)?.[1]
    expect(srcAttr, '应解析到内联 script 产物地址').toBeTruthy()
    expect(srcAttr!.startsWith('../')).toBe(false)
    const relOut = srcAttr!.replace(/^\.\//, '')
    expect(existsSync(path.join(outDir, relOut)), `产物缺失：${relOut}`).toBe(true)
    rmSync(src, { recursive: true, force: true })
  }, 60_000)

  it('500.md barrel 全量导入同口径门禁拒绝', async () => {
    const src = scaffold('oas-i6g-', {
      'index.md': '---\ntitle: 首页\n---\n\n首页。\n',
      '500.md': ['---', 'title: 出错了', '---', '', '<script type="module">', "import '@oas-ui/ui'", '</script>'].join('\n'),
    })
    const config = normalizeUserConfig({
      title: 'I6 门禁站',
      contentDir: src,
      outDir: path.join(src, 'dist'),
      sidebar: SIDEBAR,
      search: false,
    })
    await expect(buildSite({ config, configDir: src })).rejects.toThrow(/的内联 module script 包含全量入口导入/)
    rmSync(src, { recursive: true, force: true })
  }, 60_000)

  it('frontmatter prev/next 覆写链接带 #锚点：路径段编码、锚点原样', async () => {
    const src = scaffold('oas-i3p-', {
      'index.md': '---\ntitle: 首页\n---\n\n首页。\n',
      'with space.md': '---\ntitle: 空格页\nnext: /with space#sec-1\n---\n\n空格页。\n\n<span id="sec-1">锚</span>\n',
    })
    const config = normalizeUserConfig({
      title: 'I3P 站',
      contentDir: src,
      outDir: path.join(src, 'dist'),
      sidebar: SIDEBAR,
      search: false,
    })
    const { outDir } = await buildSite({ config, configDir: src })
    const html = readFileSync(path.join(outDir, 'with space/index.html'), 'utf8')
    expect(html).toContain('href="/with%20space#sec-1"')
    rmSync(src, { recursive: true, force: true })
  }, 60_000)

  it('500.md 带 src 的页面脚本同口径改写打包', async () => {    const src = scaffold('oas-i6s-', {
      'index.md': '---\ntitle: 首页\n---\n\n首页。\n',
      'assets/err-page.ts': "export const e = 'E'\n",
      '500.md': ['---', 'title: 出错了', '---', '', '<script type="module" src="/assets/err-page.ts"></script>'].join('\n'),
    })
    const config = normalizeUserConfig({
      title: 'I6 src 站',
      contentDir: src,
      outDir: path.join(src, 'dist'),
      sidebar: SIDEBAR,
      search: false,
    })
    const { outDir } = await buildSite({ config, configDir: src })
    const html500 = readFileSync(path.join(outDir, '500.html'), 'utf8')
    expect(html500).toMatch(/<script type="module" src="[^"]*pageScript0[^"]*\.js"/)
    expect(html500).not.toContain('/assets/err-page.ts"')
    rmSync(src, { recursive: true, force: true })
  }, 60_000)
})
