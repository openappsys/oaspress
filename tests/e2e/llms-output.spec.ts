import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { expect, test } from '@playwright/test'
import { check } from './helpers'

/**
 * llms 发现性产出正向对账（审计 B 裸奔面补测；临时站点型，参照 base-path 的
 * 自建自清范式）：小型多语言站点（3 页 + en locale；junction 共享 docs 依赖，
 * 不动仓库 docs/；每用例独立 TMP，finally 摘 junction → 删目录 → 断言清理成功）：
 *  1. llms.txt / llms-full.txt 正向对账：条目恰好覆盖全部主站页面（数目 / 标题 /
 *     描述与对应产物页 <title>、meta description 逐条一致），链接 = siteUrl + 路由；
 *     多语言按 locale 分节（root 在前、条目不串节）；llms-full 含每页正文样本串、
 *     剥离 frontmatter、带 Source 来源行、顺序先默认语言后其余语言；
 *  2. 每页 .md 镜像：内容与源 markdown 剥 frontmatter 后逐字节一致；全站 .md
 *     镜像数量恰好等于页面数；head alternate type="text/markdown" 与镜像一一对应；
 *  3. `llms: false`：无 llms.txt / llms-full.txt / .md 镜像、head 无 markdown
 *     alternate，构建（含死链门禁）exit 0；`llms` 对象自定义头标题 / 描述落入
 *     llms.txt 与 llms-full.txt 头部。
 * 本套件全部断言在构建产物文件层（无浏览器交互），不依赖 preview / dev server。
 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const DOCS_DIR = path.join(ROOT, 'docs')
const CLI_PATH = path.join(ROOT, 'packages', 'oaspress', 'dist', 'cli.js')

const SITE_TITLE = 'LlmsSite'
const SITE_DESC = 'Llms 正向对账站点描述'
const SITE_URL = 'https://llms.test'

interface SitePaths {
  tmp: string
  content: string
}

/** 建临时站点（package.json + junction 依赖 + 3 页内容；配置按用例单独写）。 */
function makeSite(tag: string): SitePaths {
  const tmp = path.join(ROOT, `.tmp-llms-${process.pid}-${Date.now()}-${tag}`)
  const content = path.join(tmp, 'content')
  fs.mkdirSync(path.join(content, 'guide'), { recursive: true })
  fs.mkdirSync(path.join(content, 'en'), { recursive: true })
  fs.writeFileSync(
    path.join(tmp, 'package.json'),
    JSON.stringify({ name: `llms-tmp-${tag}`, private: true, type: 'module' }, null, 2),
    'utf8',
  )
  // junction 共享 docs 依赖（win32 目录 junction 免管理员权限；卸载时先 unlink）
  fs.symlinkSync(path.join(DOCS_DIR, 'node_modules'), path.join(tmp, 'node_modules'), 'junction')

  const md = (title: string, description: string, body: string): string =>
    `---\ntitle: ${title}\ndescription: "${description}"\n---\n\n# ${title}\n\n${body}\n`
  fs.writeFileSync(
    path.join(content, 'index.md'),
    md('首页', '首页描述：llms 对账验证', 'LLMS_BODY_HOME\n\n首页正文，覆盖全站发现性收录。'),
    'utf8',
  )
  fs.writeFileSync(
    path.join(content, 'guide', 'a.md'),
    md('A 页', 'A 页描述：条目一致性验证', 'LLMS_BODY_A\n\nA 页正文，含站内链接 [首页](/) 供死链门禁实测。'),
    'utf8',
  )
  fs.writeFileSync(
    path.join(content, 'en', 'index.md'),
    md('Home', 'Home description: llms audit', 'LLMS_BODY_EN\n\nHome body.'),
    'utf8',
  )
  return { tmp, content }
}

/** 写站点配置（llms 行由用例注入：默认开启注释 / llms:false / llms 对象）。 */
function writeConfig(site: SitePaths, tag: string, llmsLine: string): string {
  const configPath = path.join(site.tmp, `oaspress.${tag}.config.ts`)
  const outDir = path.join(site.tmp, `dist-${tag}`)
  const src = [
    "import type { DocsConfig } from 'oaspress'",
    '',
    'export default {',
    `  title: '${SITE_TITLE}',`,
    `  description: '${SITE_DESC}',`,
    "  lang: 'zh-CN',",
    "  contentDir: './content',",
    `  siteUrl: '${SITE_URL}',`,
    `  outDir: '${outDir.replace(/\\/g, '/')}',`,
    llmsLine,
    "  sidebar: [{ text: '指南', items: [",
    "    { text: '首页', link: '/' },",
    "    { text: 'A 页', link: '/guide/a' },",
    '  ] }],',
    '  locales: {',
    "    root: { label: '简体中文' },",
    '    en: { label: \'English\', sidebar: [{ text: \'Guide\', items: [{ text: \'Home\', link: \'/\' }] }] },',
    '  },',
    '} satisfies DocsConfig',
    '',
  ].join('\n')
  fs.writeFileSync(configPath, src, 'utf8')
  return configPath
}

/** 同步构建（spawnSync 等待退出，无长驻子进程）。 */
function runBuild(configPath: string, cwd: string): { status: number | null; output: string } {
  const r = spawnSync(process.execPath, [CLI_PATH, 'build', '--config', configPath], {
    cwd,
    encoding: 'utf8',
    timeout: 300_000,
  })
  return { status: r.status, output: `${r.stdout ?? ''}\n${r.stderr ?? ''}` }
}

/** 源 markdown 剥 frontmatter（与构建产物镜像对账的期望值）。 */
function stripFrontmatter(src: string): string {
  const m = src.match(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/)
  return m ? src.slice(m[0].length) : src
}

/** 递归收集目录下全部 .md 文件（相对 dist 的 posix 路径，排序后比较）。 */
function mdFiles(dir: string): string[] {
  const out: string[] = []
  const walk = (cur: string): void => {
    for (const entry of fs.readdirSync(cur, { withFileTypes: true })) {
      const full = path.join(cur, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (entry.name.endsWith('.md')) out.push(path.relative(dir, full).replace(/\\/g, '/'))
    }
  }
  if (fs.existsSync(dir)) walk(dir)
  return out.sort()
}

/** 解析 llms.txt 条目行：`- [标题](链接): 描述`。 */
function parseLlmsEntries(text: string): Array<{ title: string; url: string; desc: string }> {
  return [...text.matchAll(/^- \[(.+?)\]\((.+?)\): (.*)$/gm)].map((m) => ({
    title: m[1] ?? '',
    url: m[2] ?? '',
    desc: m[3] ?? '',
  }))
}

/** 从产物 HTML 抽 <title> 与 meta description。 */
function pageTitleDesc(html: string): { title: string; description: string } {
  return {
    title: html.match(/<title>([^<]*)<\/title>/)?.[1] ?? '',
    description: html.match(/<meta name="description" content="([^"]*)">/)?.[1] ?? '',
  }
}

/** 用例清场：摘 junction → 删 TMP。清理成功与否由调用方 expect 承接。 */
function cleanupSite(site: SitePaths): boolean {
  try {
    fs.unlinkSync(path.join(site.tmp, 'node_modules'))
  } catch {
    /* 可能已摘除 */
  }
  try {
    fs.rmSync(site.tmp, { recursive: true, force: true, maxRetries: 3, retryDelay: 300 })
  } catch {
    /* 尽力清理 */
  }
  return !fs.existsSync(site.tmp)
}

/** 共享依赖完好性（junction 目标不得受损）。 */
function sharedIntact(): boolean {
  return fs.existsSync(path.join(DOCS_DIR, 'node_modules', '@oas-ui', 'theme'))
}

test.describe('llms 发现性产出（临时站点 · 正向对账）', () => {
  test('llms.txt / llms-full.txt 正向对账：条目与页面一致 + locale 分节', async () => {
    const site = makeSite('main')
    let cleaned = false
    try {
      const configPath = writeConfig(site, 'main', '  // llms 默认开启')
      const build = runBuild(configPath, site.tmp)
      check('build exit 0（llms 正向对账站点）', build.status === 0, build.output.slice(-400))

      /* ── llms.txt：头部 / 条目完整性 / 条目元信息与页面一致 ── */
      const llms = fs.readFileSync(path.join(site.tmp, 'dist-main', 'llms.txt'), 'utf8')
      check(
        'llms.txt 首行 = 站点标题、头部含站点描述',
        llms.startsWith(`# ${SITE_TITLE}\n`) && llms.includes(`> ${SITE_DESC}`),
        JSON.stringify(llms.slice(0, 80)),
      )
      const entries = parseLlmsEntries(llms)
      check(
        'llms.txt 条目恰好 3 条 = 全部主站页面（无遗漏无多余）',
        entries.length === 3,
        JSON.stringify(entries.map((entry) => entry.url)),
      )
      check(
        'llms.txt 条目链接 = siteUrl + 路由（/、/guide/a、/en 全覆盖）',
        JSON.stringify(entries.map((entry) => entry.url).sort()) ===
          JSON.stringify([`${SITE_URL}/`, `${SITE_URL}/en`, `${SITE_URL}/guide/a`]),
        JSON.stringify(entries.map((entry) => entry.url)),
      )
      const urlToFile: Record<string, string> = {
        [`${SITE_URL}/`]: 'index.html',
        [`${SITE_URL}/guide/a`]: 'guide/a/index.html',
        [`${SITE_URL}/en`]: 'en/index.html',
      }
      for (const entry of entries) {
        const file = urlToFile[entry.url]
        const pageMeta = pageTitleDesc(fs.readFileSync(path.join(site.tmp, 'dist-main', file ?? ''), 'utf8'))
        check(
          `llms 条目「${entry.title}」与页面一致（页面 <title> = 条目标题 + 模板后缀；meta description = 条目描述非空）`,
          file !== undefined &&
            pageMeta.title === `${entry.title} · ${SITE_TITLE}` &&
            pageMeta.description === entry.desc &&
            entry.desc !== '',
          JSON.stringify({ entryDesc: entry.desc, pageTitle: pageMeta.title, pageDesc: pageMeta.description }),
        )
      }

      /* ── locale 分节：root 在前、条目不串节 ── */
      const zhIdx = llms.indexOf('## 简体中文 (zh-CN)')
      const enIdx = llms.indexOf('## English (en)')
      check(
        '多语言分节：root 节标题在前、en 节标题在后（两节齐全）',
        zhIdx >= 0 && enIdx > zhIdx,
        `zh=${zhIdx} en=${enIdx}`,
      )
      const homeIdx = llms.indexOf(`- [首页](${SITE_URL}/)`)
      const aIdx = llms.indexOf(`- [A 页](${SITE_URL}/guide/a)`)
      const enEntryIdx = llms.indexOf(`- [Home](${SITE_URL}/en)`)
      check(
        'zh 条目落在 zh 节内、en 条目落在 en 节内（分节正确不串节，en 节组标题为该语言 sidebar）',
        homeIdx > zhIdx && homeIdx < enIdx && aIdx > zhIdx && aIdx < enIdx && enEntryIdx > enIdx && llms.includes('### Guide'),
        `home=${homeIdx} a=${aIdx} en=${enEntryIdx}（sections ${zhIdx}/${enIdx}）guideGroup=${llms.includes('### Guide')}`,
      )

      /* ── llms-full.txt：正文 / frontmatter 剥离 / 来源行 / 语言顺序 ── */
      const full = fs.readFileSync(path.join(site.tmp, 'dist-main', 'llms-full.txt'), 'utf8')
      check(
        'llms-full.txt 首行 = 站点标题、头部含站点描述',
        full.startsWith(`# ${SITE_TITLE}\n`) && full.includes(`> ${SITE_DESC}`),
        JSON.stringify(full.slice(0, 80)),
      )
      const marks = ['LLMS_BODY_HOME', 'LLMS_BODY_A', 'LLMS_BODY_EN']
      check(
        'llms-full 含全部 3 页正文样本串',
        marks.every((mark) => full.includes(mark)),
        JSON.stringify(marks.filter((mark) => !full.includes(mark))),
      )
      check(
        'llms-full 已剥离 frontmatter（无 title: / description: 键残留）',
        !/^title: /m.test(full) && !/^description: /m.test(full),
        JSON.stringify(full.match(/^.*(title|description): .*$/gm)?.slice(0, 3) ?? []),
      )
      check(
        'llms-full 每页带 Source 来源行且链接与 llms.txt 一致',
        [`${SITE_URL}/`, `${SITE_URL}/guide/a`, `${SITE_URL}/en`].every((url) => full.includes(`Source: ${url}`)),
        JSON.stringify([`${SITE_URL}/`, `${SITE_URL}/guide/a`, `${SITE_URL}/en`].filter((url) => !full.includes(`Source: ${url}`))),
      )
      check(
        'llms-full 顺序先默认语言后其余语言（首页正文在 en 正文之前）',
        full.indexOf('LLMS_BODY_HOME') >= 0 &&
          full.indexOf('LLMS_BODY_HOME') < full.indexOf('LLMS_BODY_EN'),
        `home=${full.indexOf('LLMS_BODY_HOME')} en=${full.indexOf('LLMS_BODY_EN')}`,
      )
    } finally {
      cleaned = cleanupSite(site)
      console.log(`[llms-output] 临时目录清理=${cleaned}，共享依赖完好=${sharedIntact()}，后台进程=0（spawnSync 同步等待）`)
    }
    expect(cleaned && sharedIntact(), '临时目录已清理且共享依赖完好').toBe(true)
  })

  test('每页 .md 镜像与源文件一致 + head alternate 对应', async () => {
    const site = makeSite('mirror')
    let cleaned = false
    try {
      const configPath = writeConfig(site, 'mirror', '  // llms 默认开启（镜像随 llms 产出）')
      const build = runBuild(configPath, site.tmp)
      check('build exit 0（镜像对账站点）', build.status === 0, build.output.slice(-400))
      const dist = path.join(site.tmp, 'dist-mirror')

      const pairs = [
        { src: 'index.md', mirror: 'index.md', routeHtml: 'index.html', altHref: '/index.md' },
        { src: 'guide/a.md', mirror: 'guide/a.md', routeHtml: 'guide/a/index.html', altHref: '/guide/a.md' },
        { src: 'en/index.md', mirror: 'en/index.md', routeHtml: 'en/index.html', altHref: '/en/index.md' },
      ]
      for (const pair of pairs) {
        const source = fs.readFileSync(path.join(site.content, pair.src), 'utf8')
        const mirrorPath = path.join(dist, pair.mirror)
        const mirrorExists = fs.existsSync(mirrorPath)
        const mirror = mirrorExists ? fs.readFileSync(mirrorPath, 'utf8') : ''
        const expected = stripFrontmatter(source)
        check(
          `镜像 ${pair.mirror}：内容与源 markdown 剥 frontmatter 后逐字节一致`,
          mirrorExists && mirror === expected,
          mirrorExists
            ? `got=${JSON.stringify(mirror.slice(0, 60))} expected=${JSON.stringify(expected.slice(0, 60))}`
            : '镜像文件不存在',
        )
        const html = fs.readFileSync(path.join(dist, pair.routeHtml), 'utf8')
        // link 标签按属性顺序无关方式解析（不做精确字符串绑定）：筛出
        // rel=alternate 且 type=text/markdown 的 link 标签，收集 href 对账
        const mdAlternateTags = [...html.matchAll(/<link\b[^>]*>/gi)]
          .map((m) => m[0])
          .filter((tag) =>
            /\brel\s*=\s*["']?alternate["']?/i.test(tag) &&
            /\btype\s*=\s*["']?text\/markdown["']?/i.test(tag),
          )
        const mdAlternateHrefs = mdAlternateTags
          .map((tag) => /\bhref\s*=\s*["']([^"']*)["']/i.exec(tag)?.[1] ?? null)
        check(
          `页面 ${pair.routeHtml} head alternate type=text/markdown 指向对应镜像（恰 1 条、属性顺序无关）`,
          mdAlternateHrefs.length === 1 && mdAlternateHrefs[0] === pair.altHref,
          mdAlternateTags.length > 0 ? mdAlternateTags.join(' | ') : 'alternate 缺失',
        )
      }
      check(
        '全站 .md 镜像恰好 3 个（无多余产物）',
        JSON.stringify(mdFiles(dist)) === JSON.stringify(['en/index.md', 'guide/a.md', 'index.md']),
        JSON.stringify(mdFiles(dist)),
      )
    } finally {
      cleaned = cleanupSite(site)
      console.log(`[llms-output] 临时目录清理=${cleaned}，共享依赖完好=${sharedIntact()}，后台进程=0（spawnSync 同步等待）`)
    }
    expect(cleaned && sharedIntact(), '临时目录已清理且共享依赖完好').toBe(true)
  })

  test('llms:false 关闭后无产物且构建通过；llms 对象自定义头文案生效', async () => {
    const site = makeSite('off')
    let cleaned = false
    try {
      /* ── llms:false：产物三件套全无 + 构建门禁通过 ── */
      const offConfig = writeConfig(site, 'off', '  llms: false,')
      const offBuild = runBuild(offConfig, site.tmp)
      check(
        'llms:false build exit 0（死链门禁在无 llms 产物下仍通过——不报死链）',
        offBuild.status === 0,
        offBuild.output.slice(-400),
      )
      const offDist = path.join(site.tmp, 'dist-off')
      check(
        'llms:false 无 llms.txt / llms-full.txt',
        !fs.existsSync(path.join(offDist, 'llms.txt')) && !fs.existsSync(path.join(offDist, 'llms-full.txt')),
        JSON.stringify({ llms: fs.existsSync(path.join(offDist, 'llms.txt')), full: fs.existsSync(path.join(offDist, 'llms-full.txt')) }),
      )
      check(
        'llms:false 无任何 .md 镜像',
        mdFiles(offDist).length === 0,
        JSON.stringify(mdFiles(offDist)),
      )
      const offHtml = fs.readFileSync(path.join(offDist, 'index.html'), 'utf8')
      check(
        'llms:false head 无 markdown alternate，canonical 等其余 SEO 产物完好',
        !offHtml.includes('type="text/markdown"') && offHtml.includes('rel="canonical"'),
        JSON.stringify({ mdAlternate: offHtml.includes('type="text/markdown"'), canonical: offHtml.includes('rel="canonical"') }),
      )

      /* ── llms 对象：自定义头标题 / 描述落产物头部 ── */
      const customConfig = writeConfig(
        site,
        'custom',
        "  llms: { title: 'Llms 自定义头标题', description: '自定义 Llms 头描述' },",
      )
      const customBuild = runBuild(customConfig, site.tmp)
      check('llms 对象 build exit 0', customBuild.status === 0, customBuild.output.slice(-400))
      const customLlms = fs.readFileSync(path.join(site.tmp, 'dist-custom', 'llms.txt'), 'utf8')
      check(
        'llms.txt 头部用自定义标题 / 描述覆盖站点默认（条目仍 3 条）',
        customLlms.startsWith('# Llms 自定义头标题\n') &&
          customLlms.includes('> 自定义 Llms 头描述') &&
          parseLlmsEntries(customLlms).length === 3,
        JSON.stringify(customLlms.slice(0, 120)),
      )
      const customFull = fs.readFileSync(path.join(site.tmp, 'dist-custom', 'llms-full.txt'), 'utf8')
      check(
        'llms-full.txt 同步自定义头标题 / 描述',
        customFull.startsWith('# Llms 自定义头标题\n') && customFull.includes('> 自定义 Llms 头描述'),
        JSON.stringify(customFull.slice(0, 120)),
      )
    } finally {
      cleaned = cleanupSite(site)
      console.log(`[llms-output] 临时目录清理=${cleaned}，共享依赖完好=${sharedIntact()}，后台进程=0（spawnSync 同步等待）`)
    }
    expect(cleaned && sharedIntact(), '临时目录已清理且共享依赖完好').toBe(true)
  })
})
