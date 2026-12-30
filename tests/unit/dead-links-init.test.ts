/**
 * 构建期死链扫描与脚手架单测：临时目录小 HTML 集合上的路由/锚点判定、豁免规则、
 * preview 口径文件级判定；packageNameFromDir 清洗与 initProject 生成/冲突/覆盖行为。
 */

import { afterEach, describe, expect, it } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { collectDeadLinks } from '../../packages/oaspress/src/dead-links.js'
import { initProject, packageNameFromDir } from '../../packages/oaspress/src/init.js'
import { parseFrontmatter } from '../../packages/oaspress/src/markdown.js'

/** 临时目录句柄（每个用例独立创建，afterEach 统一清理）。 */
let scratch: string | null = null

function makeScratch(): string {
  scratch = mkdtempSync(path.join(tmpdir(), 'oaspress-deadlink-'))
  return scratch
}

afterEach(() => {
  if (scratch !== null) {
    rmSync(scratch, { recursive: true, force: true })
    scratch = null
  }
})

/** 在产物目录写一个 html 文件（相对路径自动建目录）。 */
function writeHtml(outDir: string, rel: string, links: string[], ids: string[] = []): void {
  const file = path.join(outDir, rel)
  mkdirSync(path.dirname(file), { recursive: true })
  const idHtml = ids.map((id) => `<h2 id="${id}">节</h2>`).join('\n')
  const linkHtml = links.map((href) => `<a href="${href}">链接</a>`).join('\n')
  writeFileSync(file, `<!doctype html><html><body>${idHtml}${linkHtml}</body></html>`, 'utf8')
}

/* ── collectDeadLinks ───────────────────────────────────────── */

describe('collectDeadLinks', () => {
  it('正常内部路由 + 现存锚点通过（0 issues），计数与页面数正确', () => {
    const outDir = makeScratch()
    writeHtml(outDir, 'index.html', ['/guide/a#top'], [])
    writeHtml(outDir, 'guide/a.html', ['/', '/guide/a'], ['top'])
    const result = collectDeadLinks({ outDir })
    expect(result.issues).toEqual([])
    expect(result.checkedPages).toBe(2)
    expect(result.checkedLinks).toBe(3)
  })

  it('死锚点与死路由各自精确计数（kind 区分 anchor / route）', () => {
    const outDir = makeScratch()
    writeHtml(outDir, 'index.html', ['/guide/a#missing-anchor', '/nowhere-page'], [])
    writeHtml(outDir, 'guide/a.html', [], [])
    const result = collectDeadLinks({ outDir })
    expect(result.issues).toHaveLength(2)
    const kinds = result.issues.map((issue) => issue.kind).sort()
    expect(kinds).toEqual(['anchor', 'route'])
    expect(result.issues.find((issue) => issue.kind === 'anchor')?.target).toBe('/guide/a')
    expect(result.issues.find((issue) => issue.kind === 'route')?.target).toBe('/nowhere-page')
  })

  it('外链 / 协议链接 / 协议相对 / 锚点-only / 空 href 跳过不报', () => {
    const outDir = makeScratch()
    writeHtml(outDir, 'index.html', [
      'https://example.com/x',
      'mailto:a@b.c',
      '//cdn.example.com/a.js',
      '#local-id',
      '',
      'data:text/html,x',
    ], ['local-id'])
    expect(collectDeadLinks({ outDir }).issues).toEqual([])
  })

  it('ignoreDeadLinks 尾 * 前缀豁免与精确匹配', () => {
    const outDir = makeScratch()
    writeHtml(outDir, 'index.html', ['/nowhere-a', '/nowhere-b', '/exempt/dead-page'], [])
    const result = collectDeadLinks({ outDir, ignoreDeadLinks: ['/nowhere-*', '/exempt/dead-page'] })
    expect(result.issues).toEqual([])
  })

  it('ignoreDeadLinks: true 完全跳过（计数为 0），false 开启检查', () => {
    const outDir = makeScratch()
    writeHtml(outDir, 'index.html', ['/nowhere-page'], [])
    const skipped = collectDeadLinks({ outDir, ignoreDeadLinks: true })
    expect(skipped.issues).toEqual([])
    expect(skipped.checkedLinks).toBe(0)
    const checked = collectDeadLinks({ outDir, ignoreDeadLinks: false })
    expect(checked.issues).toHaveLength(1)
  })

  it('preview 口径：/x.html 直链在只有 /x/index.html 时判死（文件级路径不做路由别名）', () => {
    const outDir = makeScratch()
    mkdirSync(path.join(outDir, 'x'), { recursive: true })
    writeFileSync(path.join(outDir, 'x', 'index.html'), '<html><body><p>x</p></body></html>', 'utf8')
    writeHtml(outDir, 'index.html', ['/x.html'], [])
    const result = collectDeadLinks({ outDir })
    expect(result.issues).toHaveLength(1)
    expect(result.issues[0]).toMatchObject({ kind: 'route', href: '/x.html' })
  })

  it('script / style / 注释区块内的链接不参与扫描', () => {
    const outDir = makeScratch()
    mkdirSync(path.dirname(path.join(outDir, 'index.html')), { recursive: true })
    writeFileSync(
      path.join(outDir, 'index.html'),
      '<html><body><script>var h = "<a href=\'/in-script\'>x</a>";</script><style>a{content:"<a href=/in-style>y</a>"}</style><!-- <a href="/in-comment">z</a> --><a href="/">ok</a></body></html>',
      'utf8',
    )
    const result = collectDeadLinks({ outDir })
    expect(result.issues).toEqual([])
    expect(result.checkedLinks).toBe(1)
  })

  it('query 部分剥离后按路径判定，相对路径 ./ ../ 按 URL 语义解析', () => {
    const outDir = makeScratch()
    writeHtml(outDir, 'guide/a.html', ['./b?utm=x', '../missing-target'], [])
    writeHtml(outDir, 'guide/b.html', [], [])
    const result = collectDeadLinks({ outDir })
    expect(result.issues).toHaveLength(1)
    expect(result.issues[0]).toMatchObject({ kind: 'route', target: '/missing-target' })
  })

  /** 写入任意原始 HTML（裸值 href 等非引号形态用）。 */
  function writeRawHtml(outDir: string, rel: string, html: string): void {
    const file = path.join(outDir, rel)
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, html, 'utf8')
  }

  it('未加引号裸值 href 与引号形态同一套校验：裸死链计数并报 route，裸活链不误报', () => {
    const outDir = makeScratch()
    writeRawHtml(
      outDir,
      'index.html',
      '<!doctype html><html><body>' +
        '<a href=/gone-unquoted>裸死链</a>' +
        '<a href=missing/unquoted>审计原样形态</a>' +
        '<a href=/guide/ok>裸活链</a>' +
        '<a href="/guide/ok">引号活链</a>' +
        '</body></html>',
    )
    writeRawHtml(outDir, 'guide/ok.html', '<html><body><p>ok</p></body></html>')
    const result = collectDeadLinks({ outDir })
    expect(result.issues).toHaveLength(2)
    expect(result.issues.every((issue) => issue.kind === 'route')).toBe(true)
    expect(result.issues.some((issue) => issue.target === '/gone-unquoted')).toBe(true)
    expect(result.issues.some((issue) => issue.target === '/missing/unquoted')).toBe(true)
    // 扫描计数含裸值形态（修复前盲区：裸 href 完全不计数）
    expect(result.checkedLinks).toBe(4)
  })

  it('title 属性值含 > 时 href 仍被检出（引号感知开标签前缀），正常 title 活链不误伤', () => {
    const outDir = makeScratch()
    writeRawHtml(
      outDir,
      'index.html',
      '<!doctype html><html><body>' +
        '<a title="含 > 的标题" href="/gone-dead">死链</a>' +
        '<a title="正常标题" href="/guide/ok">活链</a>' +
        '</body></html>',
    )
    writeRawHtml(outDir, 'guide/ok.html', '<html><body><p>ok</p></body></html>')
    const result = collectDeadLinks({ outDir })
    expect(result.issues).toHaveLength(1)
    expect(result.issues[0]).toMatchObject({ kind: 'route', href: '/gone-dead' })
    expect(result.checkedLinks).toBe(2)
  })

  it('Windows 大小写守卫：磁盘命中但大小写不一致补报，精确大小写不误报（平台守卫）', () => {
    const outDir = makeScratch()
    writeRawHtml(
      outDir,
      'index.html',
      '<!doctype html><html><body>' +
        '<a href="/Guide/X">目录路由大小写不一致</a>' +
        '<a href="/LOGO.SVG">静态资产大小写不一致</a>' +
        '<a href="/guide/x">精确大小写链接</a>' +
        '</body></html>',
    )
    // 目录式路由产物（与 buildSite 一致）：guide/x/index.html
    writeRawHtml(outDir, 'guide/x/index.html', '<html><body><p>x</p></body></html>')
    writeRawHtml(outDir, 'logo.svg', '<svg xmlns="http://www.w3.org/2000/svg"></svg>')
    const result = collectDeadLinks({ outDir })
    expect(result.issues).toHaveLength(2)
    expect(result.issues.every((issue) => issue.kind === 'route')).toBe(true)
    if (process.platform === 'win32') {
      // 大小写不敏感卷上 stat 跨大小写命中，但逐段精确比对不一致 → 补报大小写问题
      expect(result.issues.map((issue) => issue.target).sort()).toEqual(['/Guide/X', '/LOGO.SVG'])
      expect(result.issues.every((issue) => issue.reason.includes('大小写'))).toBe(true)
    } else {
      // 非 Windows 保持 statSync 精确匹配语义：按标准死链（不存在）报告
      expect(result.issues.every((issue) => issue.reason.includes('不存在'))).toBe(true)
    }
  })
})

/* ── init.ts：包名清洗与脚手架 ───────────────────────────────── */

describe('packageNameFromDir', () => {
  it('大写转小写、空白与下划线转连字符', () => {
    expect(packageNameFromDir('My Docs')).toBe('my-docs')
    expect(packageNameFromDir('my_site')).toBe('my-site')
    expect(packageNameFromDir('UPPER Case')).toBe('upper-case')
  })

  it('特殊字符剔除、连续连字符折叠、首尾连字符修剪', () => {
    expect(packageNameFromDir('my!!@@##docs')).toBe('mydocs')
    expect(packageNameFromDir('a--b__c')).toBe('a-b-c')
    expect(packageNameFromDir('-leading-and-trailing-')).toBe('leading-and-trailing')
    expect(packageNameFromDir('docs@2.0')).toBe('docs20')
  })

  it('清洗后为空回退 my-docs', () => {
    expect(packageNameFromDir('')).toBe('my-docs')
    expect(packageNameFromDir('!!!')).toBe('my-docs')
    expect(packageNameFromDir('  ')).toBe('my-docs')
  })
})

describe('initProject', () => {
  it('临时目录生成 7 个骨架文件且清单顺序一致', () => {
    const root = makeScratch()
    const target = path.join(root, 'site')
    const result = initProject({ targetDir: target })
    expect(result.createdFiles).toHaveLength(7)
    expect(result.createdFiles).toEqual([
      'package.json',
      'tsconfig.json',
      'oaspress.config.ts',
      'index.md',
      'guide/getting-started.md',
      '.gitignore',
      'README.md',
    ])
    for (const rel of result.createdFiles) {
      expect(existsSync(path.join(target, ...rel.split('/'))), rel).toBe(true)
    }
    const pkg = JSON.parse(readFileSync(path.join(target, 'package.json'), 'utf8')) as { name: string }
    expect(pkg.name).toBe('site')
  })

  it('非 force 冲突时零落盘：预置哨兵文件内容原样不动', () => {
    const root = makeScratch()
    const target = path.join(root, 'site')
    mkdirSync(target, { recursive: true })
    const sentinelRel = 'index.md'
    const sentinelAbs = path.join(target, sentinelRel)
    writeFileSync(sentinelAbs, 'SENTINEL-CONTENT', 'utf8')
    expect(() => initProject({ targetDir: target })).toThrowError(/同名文件/)
    // 哨兵文件原样保留；其余骨架文件一个都没写
    expect(readFileSync(sentinelAbs, 'utf8')).toBe('SENTINEL-CONTENT')
    const rest = readdirSync(target, { recursive: true }).filter((name) => String(name) !== sentinelRel)
    expect(rest).toEqual([])
  })

  it('force 覆盖成功：冲突文件被骨架内容替换', () => {
    const root = makeScratch()
    const target = path.join(root, 'site')
    mkdirSync(target, { recursive: true })
    writeFileSync(path.join(target, 'index.md'), 'OLD-CONTENT', 'utf8')
    const result = initProject({ targetDir: target, force: true })
    expect(result.createdFiles).toHaveLength(7)
    expect(readFileSync(path.join(target, 'index.md'), 'utf8')).toContain('# 欢迎')
  })

  it('特殊 --title 生成的 markdown frontmatter 可被 parseFrontmatter 解析且原样保留', () => {
    const root = makeScratch()
    const target = path.join(root, 'site')
    const title = `标题: 带冒号 #v2 "引号" ${'${'}template}`
    initProject({ targetDir: target, title })
    const source = readFileSync(path.join(target, 'index.md'), 'utf8')
    const { data } = parseFrontmatter(source)
    expect(data.title).toBe('介绍') // index.md 的 title 固定为「介绍」
    // title 注入 description：特殊字符经 YAML 双引号标量解析后 roundtrip 原样
    expect(data.description).toBe(`${title} 欢迎页`)
    expect(readFileSync(path.join(target, 'guide', 'getting-started.md'), 'utf8')).not.toContain(title)
  })
})
