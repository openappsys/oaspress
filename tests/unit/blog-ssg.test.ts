/**
 * blog 渲染核集成单测（真实临时站点走 buildSite 全管线）：
 * posts 收集 / draft 门控 / 列表页 + 分页 / 标签页 / rss.xml / sitemap / llms 联动 /
 * 未配置 blog 时 posts/ 目录行为与历史版本一致（普通页面，零校验零产物）。
 */

import { afterAll, describe, expect, it } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { buildSite } from '../../packages/oaspress/src/ssg.js'
import { normalizeUserConfig } from '../../packages/oaspress/src/config.js'

const ROOT = mkdtempSync(path.join(tmpdir(), 'oaspress-blog-ssg-'))
afterAll(() => rmSync(ROOT, { recursive: true, force: true }))

/** 文章 frontmatter 模板（title / date / tags / draft 可控）。 */
function postMd(title: string, date: string, extra = ''): string {
  return `---\ntitle: ${title}\ndate: ${date}\n${extra}---\n\n${title} 正文。\n`
}

function scaffoldSite(name: string, files: Record<string, string>): string {
  const dir = path.join(ROOT, name)
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel)
    mkdirSync(path.dirname(full), { recursive: true })
    writeFileSync(full, content, 'utf8')
  }
  return dir
}

const read = (siteDir: string, outDir: string, rel: string): string =>
  readFileSync(path.join(outDir, rel), 'utf8')

describe('blog 渲染核集成（buildSite 全管线）', () => {
  it('blog 站点：文章 / 列表 / 分页 / 标签 / rss / sitemap / llms 全联动，draft 全链排除', async () => {
    // 11 篇已发布（验证默认每页 10 篇 → page/2）+ 1 篇 draft
    const files: Record<string, string> = {
      'index.md': '---\ntitle: 首页\n---\n\n首页。\n',
      'posts/a.md': postMd('文章甲', '2026-03-05', 'tags: [发布, note]\n'),
      'posts/b.md': postMd('文章乙', '2026-02-01', 'tags: [发布]\n'),
      'posts/c.md': postMd('草稿篇', '2026-03-01', 'draft: true\n'),
      'posts/dated-hello.md': postMd('覆写篇', '2026-02-15', 'slug: hello\n'),
    }
    for (let i = 1; i <= 9; i += 1) {
      files[`posts/p${i}.md`] = postMd(`第${i}篇`, `2026-01-1${(i % 9) + 1}`)
    }
    const src = scaffoldSite('blog-site', files)
    const config = normalizeUserConfig({
      title: '博客站',
      contentDir: src,
      outDir: path.join(src, 'dist'),
      sidebar: [{ text: '指南', items: [{ text: '首页', link: '/' }] }],
      blog: {},
      siteUrl: 'https://blog.example.com',
      search: false,
    })
    const { outDir } = await buildSite({ config, configDir: src })

    // 文章页：已发布存在，draft 不存在
    expect(existsSync(path.join(outDir, 'posts/a/index.html'))).toBe(true)
    expect(existsSync(path.join(outDir, 'posts/c/index.html'))).toBe(false)

    // 列表第 1 页 + 分页第 2 页（11 篇 / 默认每页 10）
    const listHtml = read(src, outDir, 'posts/index.html')
    expect(listHtml).toContain('文章甲')
    expect(listHtml).not.toContain('草稿篇')
    expect(existsSync(path.join(outDir, 'posts/page/2/index.html'))).toBe(true)

    // 标签页（中文 tag 解码目录形态 + 原文 tag 聚合两篇；键与请求侧 decode 同源）
    const tagRel = `posts/tags/发布/index.html`
    expect(existsSync(path.join(outDir, tagRel))).toBe(true)
    const tagHtml = read(src, outDir, tagRel)
    expect(tagHtml).toContain('文章甲')
    expect(tagHtml).toContain('文章乙')

    // slug 覆写：路由折算为 /posts/hello（文件名为 dated-hello.md）
    expect(existsSync(path.join(outDir, 'posts/hello/index.html'))).toBe(true)

    // rss.xml：合法 RSS 2.0、含文章条目、不含 draft
    const rss = read(src, outDir, 'rss.xml')
    expect(rss).toContain('<rss version="2.0">')
    expect(rss).toContain('https://blog.example.com/posts/a')
    expect(rss).toContain('文章甲')
    expect(rss).not.toContain('草稿篇')

    // sitemap：含文章 / 列表 / 标签页；不含 draft 与 /page/2
    const sitemap = read(src, outDir, 'sitemap.xml')
    expect(sitemap).toContain('https://blog.example.com/posts/a</loc>')
    expect(sitemap).toContain('https://blog.example.com/posts</loc>')
    expect(sitemap).toContain('https://blog.example.com/posts/tags/%E5%8F%91%E5%B8%83</loc>')
    expect(sitemap).not.toContain('/posts/c</loc>')
    expect(sitemap).not.toContain('/posts/page/2')

    // 文章页：h1 + <time> meta + 标签链接 + 日期序上下页
    //（链：甲 03-05 → 覆写篇 02-15 → 乙 02-01 → …；上一篇 = 较旧）
    const postA = read(src, outDir, 'posts/a/index.html')
    expect(postA).toContain('<h1>文章甲</h1>')
    expect(postA).toContain('<time datetime="2026-03-05">2026-03-05</time>')
    expect(postA).toContain(`/posts/tags/${encodeURIComponent('发布')}`)
    expect(postA).toContain('href="/posts/hello"')
    expect(postA).toContain('覆写篇')
    const postHello = read(src, outDir, 'posts/hello/index.html')
    expect(postHello).toContain('<time datetime="2026-02-15">')
    expect(postHello).toContain('href="/posts/a"')
    expect(postHello).toContain('href="/posts/b"')

    // llms：文章收录
    expect(read(src, outDir, 'llms.txt')).toContain('文章甲')

    // feed autodiscovery：全部页面 head 注入 rss alternate（绝对 URL）
    for (const rel of ['index.html', 'posts/index.html', 'posts/a/index.html']) {
      const html = read(src, outDir, rel)
      expect(html).toContain('<link rel="alternate" type="application/rss+xml"')
      expect(html).toContain('https://blog.example.com/rss.xml')
    }
  }, 60_000)

  it('同 locale 文件形态撞车（a.md 与 a/index.md 同路由）构建期报错列出双方', async () => {
    const src = scaffoldSite('collision-site', {
      'index.md': '---\ntitle: 首页\n---\n\n首页。\n',
      'posts/a.md': postMd('甲', '2026-01-01'),
      'posts/a/index.md': postMd('乙', '2026-01-02'),
    })
    const config = normalizeUserConfig({
      title: '撞车站',
      contentDir: src,
      outDir: path.join(src, 'dist'),
      sidebar: [{ text: '指南', items: [{ text: '首页', link: '/' }] }],
      blog: {},
      search: false,
    })
    await expect(buildSite({ config, configDir: src })).rejects.toThrow(/blog 路由冲突/)
  }, 60_000)

  it('未配置 blog：posts/ 目录按普通页面路由，无列表页 / 无 rss / 无 date 校验', async () => {
    const src = scaffoldSite('plain-site', {
      'index.md': '---\ntitle: 首页\n---\n\n首页。\n',
      'posts/x.md': '---\ntitle: 普通页\n---\n\n无 date 的普通页面。\n',
    })
    const config = normalizeUserConfig({
      title: '普通站',
      contentDir: src,
      outDir: path.join(src, 'dist'),
      sidebar: [{ text: '指南', items: [{ text: '首页', link: '/' }] }],
      search: false,
    })
    const { outDir } = await buildSite({ config, configDir: src })
    expect(existsSync(path.join(outDir, 'posts/x/index.html'))).toBe(true)
    expect(existsSync(path.join(outDir, 'posts/index.html'))).toBe(false)
    expect(existsSync(path.join(outDir, 'rss.xml'))).toBe(false)
  }, 60_000)

  it('危险 tags（路径穿越）构建期拒绝，产物不落盘（K3.1 C1）', async () => {
    const src = scaffoldSite('evil-tag-site', {
      'index.md': '---\ntitle: 首页\n---\n\n首页。\n',
      'posts/evil.md': postMd('坏标签篇', '2026-01-01', 'tags: [../../../escape]\n'),
    })
    const config = normalizeUserConfig({
      title: '坏标签站',
      contentDir: src,
      outDir: path.join(src, 'dist'),
      sidebar: [{ text: '指南', items: [{ text: '首页', link: '/' }] }],
      blog: {},
      search: false,
    })
    await expect(buildSite({ config, configDir: src })).rejects.toThrow(/tags.*非法路由字符/)
    // 即使拒绝，outDir 外也不允许出现逃逸产物
    expect(existsSync(path.join(src, 'escape', 'index.html'))).toBe(false)
  }, 60_000)

  it('slug 含 URL 分隔符（? # %）构建期拒绝（K3.1 M3）', async () => {
    const src = scaffoldSite('bad-slug-site', {
      'index.md': '---\ntitle: 首页\n---\n\n首页。\n',
      'posts/a.md': postMd('坏 slug 篇', '2026-01-01', 'slug: a?b\n'),
    })
    const config = normalizeUserConfig({
      title: '坏 slug 站',
      contentDir: src,
      outDir: path.join(src, 'dist'),
      sidebar: [{ text: '指南', items: [{ text: '首页', link: '/' }] }],
      blog: {},
      search: false,
    })
    await expect(buildSite({ config, configDir: src })).rejects.toThrow(/slug 非法/)
  }, 60_000)

  it('根 500.md 只产错误页形态：无 /500 普通页、不进 sitemap（K3.1 I4）', async () => {
    const src = scaffoldSite('500md-site', {
      'index.md': '---\ntitle: 首页\n---\n\n首页。\n',
      '500.md': '---\ntitle: 服务错误\n---\n\nCUSTOM_500_ONLY\n',
      'posts/a.md': postMd('文章甲', '2026-01-01'),
    })
    const config = normalizeUserConfig({
      title: '500md站',
      contentDir: src,
      outDir: path.join(src, 'dist'),
      sidebar: [{ text: '指南', items: [{ text: '首页', link: '/' }] }],
      blog: {},
      siteUrl: 'https://x500.example.com',
      search: false,
    })
    const { outDir } = await buildSite({ config, configDir: src })
    expect(existsSync(path.join(outDir, '500.html'))).toBe(true)
    expect(existsSync(path.join(outDir, '500', 'index.html'))).toBe(false)
    const sitemap = read(src, outDir, 'sitemap.xml')
    expect(sitemap).not.toContain('https://x500.example.com/500<')
    // 错误页本体仍含站点内容且 noindex
    const html500 = read(src, outDir, '500.html')
    expect(html500).toContain('CUSTOM_500_ONLY')
    expect(html500).toContain('noindex')
  }, 60_000)
})
