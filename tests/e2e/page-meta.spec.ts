import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { expect, test, type Page } from '@playwright/test'
import { AxeBuilder } from '@axe-core/playwright'
import { check, AXE_TAGS } from './helpers'

/**
 * 页面级 / 站点级文档元信息回归（tests/page-meta.test.mjs 迁入标准 runner；
 * frontmatter 与配置新字段全量实测）：
 *  1. 临时站点（junction 依赖 + 独立 git 仓，不污染外层仓库）先 build 后 preview
 *     跑产物断言，再起 dev 跑内容热更新断言；
 *  2. 覆盖：titleTemplate 三态 / head（站点级 + 页级，含 SPA script 安全规则）/
 *     prev·next 三种形态 / outline 三种形态（含前导 h3 提升）/ sidebar / footer /
 *     layout: home（hero + features）/ socialLinks / editLink / lastUpdated（git）；
 *  3. SPA 双向切换：body data 属性、自定义 head meta、pager / footer / 页面元信息
 *     全部同步且全程 marker 保留（非整页刷新）、站点级 script 计数恒为 1；
 *  4. dev 内容热更新改 frontmatter（footer false→true）原地生效；
 *  5. 两种骨架（sidebar-first / topbar）网格几何 + axe 扫描（light/dark）0 violation
 *     + 截图留档（归档目录不随临时目录清理）。
 * 浏览器由 runner 的 browser fixture 提供（原 chromium.launch 平移）。
 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const DIST = path.join(ROOT, 'packages', 'oaspress', 'dist')
const CLI = path.join(DIST, 'cli.js')
const TMP = path.join(ROOT, `.tmp-page-meta-${process.pid}`)
const CONTENT = path.join(TMP, 'content')
const OUT_DIR = path.join(TMP, 'dist')
const TOPBAR_OUT_DIR = path.join(TMP, 'dist-topbar')
/** 截图留档目录（系统临时目录下，独立于本套件 TMP；可用环境变量覆盖）。 */
const SHOTS_DIR = process.env.PAGE_META_SHOTS_DIR || path.join(os.tmpdir(), 'oaspress-page-meta-shots')
/**
 * 示例站站点根（= docs/oaspress.config.ts 的 siteUrl）：该配置支持
 * OASPRESS_SITE_URL 环境变量注入，SEO 期望值必须全部由本常量派生，
 * 注入自定义域（CI / 部署环境）时套件不误红。
 */
const SITE_ORIGIN = (process.env.OASPRESS_SITE_URL ?? 'https://oaspress.dev').replace(/\/+$/, '')

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer()
    srv.once('error', reject)
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address() as net.AddressInfo
      srv.close(() => resolve(port))
    })
  })
}

async function fetchOk(url: string): Promise<{ status: number; text: string }> {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(15000), cache: 'no-store' })
    return { status: r.status, text: await r.text() }
  } catch (error) {
    return { status: 0, text: String(error) }
  }
}

function spawnNode(args: string[], cwd: string, label: string) {
  const child = spawn(process.execPath, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] })
  let output = ''
  child.stdout?.on('data', (c) => { output += c })
  child.stderr?.on('data', (c) => { output += c })
  liveChildren.push(child)
  void label
  return { child, getOut: () => output }
}

/** 全部自起子进程（模块级登记，异常路径 finally 统一强杀，不留后台进程）。 */
const liveChildren: Array<any> = []

async function stopChild(proc: { child: any }): Promise<void> {
  const { child } = proc
  const index = liveChildren.indexOf(child)
  if (index >= 0) liveChildren.splice(index, 1)
  if (child.exitCode !== null) return
  const exited = new Promise<void>((r) => child.once('exit', r))
  child.kill()
  await Promise.race([exited, sleep(4000)])
  if (child.exitCode === null) {
    if (process.platform === 'win32') {
      try { spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', shell: false }) } catch { /* 尽力强杀 */ }
    } else {
      try { child.kill('SIGKILL') } catch { /* 尽力强杀 */ }
    }
    await Promise.race([exited, sleep(2000)])
  }
}

async function stopAllLive(): Promise<void> {
  for (const child of [...liveChildren]) {
    if (child.exitCode !== null) continue
    const exited = new Promise<void>((r) => child.once('exit', r))
    child.kill()
    await Promise.race([exited, sleep(4000)])
    if (child.exitCode === null) {
      if (process.platform === 'win32') {
        try { spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', shell: false }) } catch { /* 尽力强杀 */ }
      } else {
        try { child.kill('SIGKILL') } catch { /* 尽力强杀 */ }
      }
      await Promise.race([exited, sleep(2000)])
    }
  }
  liveChildren.length = 0
}

/** 独立 git 环境：不读系统 / 全局配置，不触碰外层仓库（TMP 创建后调用）。 */
let gitIgnoreFile = ''
function gitEnv() {
  if (gitIgnoreFile === '') {
    gitIgnoreFile = path.join(TMP, 'git-config-ignore')
    fs.writeFileSync(gitIgnoreFile, '')
  }
  return { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: gitIgnoreFile }
}

function git(args: string): string {
  const r = spawnSync(`git ${args}`, { encoding: 'utf8', shell: true, cwd: TMP, env: gitEnv(), timeout: 30_000 })
  if (r.status !== 0) throw new Error(`git ${args} 失败：${(r.stderr || r.stdout).slice(0, 200)}`)
  return r.stdout
}

/** 站点文件与配置（contentDir = ./content，editLink 相对路径带 content/ 前缀）。 */
function writeSiteFiles(): void {
  fs.mkdirSync(path.join(CONTENT, 'guide'), { recursive: true })
  fs.writeFileSync(path.join(TMP, 'package.json'), JSON.stringify({ name: 'page-meta-tmp', private: true, type: 'module' }, null, 2), 'utf8')
  fs.writeFileSync(
    path.join(TMP, 'oaspress.config.ts'),
    [
      "import type { DocsConfig } from 'oaspress'",
      '',
      'export default {',
      "  title: '元信息站',",
      "  lang: 'zh-CN',",
      "  contentDir: './content',",
      `  outDir: ${JSON.stringify(OUT_DIR.replace(/\\/g, '/'))},`,
      "  titleTemplate: '%s · 后缀站',",
      "  shellLayout: 'sidebar-first',",
      '  head: [',
      "    ['meta', { name: 'cfg-verify', content: 'global-ok' }],",
      "    ['script', { 'data-cfg-script': '1' }, 'window.__cfgScriptRan = (window.__cfgScriptRan || 0) + 1'],",
      '  ],',
      '  socialLinks: [',
      "    { icon: 'github', text: 'GitHub', label: '仓库主页', link: 'https://example.com/repo' },",
      "    { text: '社区', link: 'https://example.com/community' },",
      '  ],',
      "  editLink: { pattern: 'https://example.com/edit/main/:path', text: '去编辑' },",
      '  lastUpdated: true,',
      '  sidebar: [',
      '    {',
      "      text: '指南',",
      '      items: [',
      "        { text: '介绍', link: '/' },",
      "        { text: '自定义页', link: '/custom' },",
      "        { text: '范围页', link: '/outline-range' },",
      "        { text: '层级页', link: '/outline-number' },",
      '      ],',
      '    },',
      '  ],',
      "  footer: { text: '测试站版权页脚' },",
      '} satisfies DocsConfig',
      '',
    ].join('\n'),
    'utf8',
  )

  fs.writeFileSync(
    path.join(CONTENT, 'index.md'),
    [
      '---',
      'title: 欢迎',
      'layout: home',
      'hero:',
      '  name: 元信息站',
      '  text: 一站式内容站框架',
      '  tagline: 写 markdown，得到带完整壳层的静态站点',
      '  actions:',
      '    - text: 看自定义页',
      '      link: /custom',
      '    - text: 了解更多',
      '      link: /outline-range',
      '      theme: alt',
      'features:',
      '  - title: 真前端框架解析',
      '    icon: ⚡',
      '    details: frontmatter 走标准 YAML 解析，支持嵌套配置',
      '    link: /custom',
      '  - title: 按需分包',
      '    icon: 📦',
      '    details: 首屏只加载壳层必需件，组件按 DOM 出现情况升级',
      '  - title: 全站搜索',
      '    icon: 🔍',
      '    details: 构建期生成静态索引，客户端动态加载',
      '---',
      '',
      '首页正文补充段落，出现在 Hero 与特性卡片之后。',
    ].join('\n'),
    'utf8',
  )

  fs.writeFileSync(
    path.join(CONTENT, 'custom.md'),
    [
      '---',
      'title: 自定义页',
      'titleTemplate: false',
      'head:',
      '  - - meta',
      '    - name: page-verify',
      '      content: page-ok',
      'prev: false',
      'next:',
      '  text: 跳到范围页',
      '  link: /outline-range',
      'outline: false',
      'sidebar: false',
      'footer: false',
      '---',
      '',
      '## 第一节',
      '',
      '自定义页正文内容。',
      '',
      '## 第二节',
      '',
      '更多内容验证目录隐藏。',
    ].join('\n'),
    'utf8',
  )

  fs.writeFileSync(
    path.join(CONTENT, 'outline-range.md'),
    [
      '---',
      'title: 范围页',
      "outline: [2, 3]",
      "prev: '/custom'",
      '---',
      '',
      '## 二级标题甲',
      '',
      '内容。',
      '',
      '### 三级标题乙',
      '',
      '内容。',
      '',
      '## 二级标题丙',
      '',
      '内容。',
      '',
      '#### 四级标题丁（不应进目录）',
      '',
      '内容。',
    ].join('\n'),
    'utf8',
  )

  fs.writeFileSync(
    path.join(CONTENT, 'outline-number.md'),
    [
      '---',
      'title: 层级页',
      'outline: 3',
      '---',
      '',
      '### 前导三级标题',
      '',
      '内容（本页没有二级标题，前导 h3 应提升为目录顶层）。',
      '',
      '### 后续三级标题',
      '',
      '内容。',
      '',
      '## 二级标题（不进目录）',
    ].join('\n'),
    'utf8',
  )

  // 短正文「仅关目录但保留侧栏」页（不进 sidebar，避免改变其它页默认上下页推导）：
  // 专门回归 ① 仅 outline:false 时正文吃掉原目录轨道宽（右侧不留空沟）；
  // ② 短内容页 .docs-app-layout 显式 width:100% 不按 fit-content 收缩居中。
  fs.writeFileSync(
    path.join(CONTENT, 'only-no-toc.md'),
    ['---', 'title: 仅关目录短页', 'outline: false', '---', '', '短正文一句。', ''].join('\n'),
    'utf8',
  )
}

/** axe 扫描（与旧 a11y 门禁同规则集），light / dark 各一次。
 * 加 dark 类后主题背景有 0.15s 过渡，先等过渡完成再取样（避免 axe 取到
 * 过渡中间帧的合成色产生假对比度违规——实测中间帧数值每次漂移）。 */
async function axeScan(page: any, label: string): Promise<void> {
  const light = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze()
  check(`${label} axe light 0 violation`, light.violations.length === 0, light.violations.map((v) => `${v.id}(${v.nodes.length})`).join(',').slice(0, 200))
  await page.evaluate(() => document.documentElement.classList.add('dark'))
  await page.waitForTimeout(400)
  const dark = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze()
  await page.evaluate(() => document.documentElement.classList.remove('dark'))
  await page.waitForTimeout(400)
  check(`${label} axe dark 0 violation`, dark.violations.length === 0, dark.violations.map((v) => `${v.id}(${v.nodes.length})`).join(',').slice(0, 200))
}

async function noHorizontalOverflow(page: any, label: string): Promise<void> {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  check(`${label} 无横向溢出`, overflow <= 0, `overflow=${overflow}px`)
}

test.describe('页面级 / 站点级文档元信息回归', () => {
  test('frontmatter 与配置新字段全量实测（build → preview → dev → topbar 变体）', async ({ browser }) => {
    test.setTimeout(600_000)
    let cleaned = false
    let sharedIntact = false
    try {
      fs.mkdirSync(SHOTS_DIR, { recursive: true })
      writeSiteFiles()
      fs.symlinkSync(path.join(ROOT, 'docs', 'node_modules'), path.join(TMP, 'node_modules'), 'junction')
      // 独立 git 仓（lastUpdated 取真实提交时间）
      git('init')
      git('add -A')
      git('-c user.name=test -c user.email=test@example.com commit -m init')

      // ── 1. build 产物断言 ──
      const { loadConfig } = await import(pathToFileURL(path.join(DIST, 'config.js')).href)
      const { buildSite } = await import(pathToFileURL(path.join(DIST, 'ssg.js')).href)
      const loaded = await loadConfig(path.join(TMP, 'oaspress.config.ts'), TMP, { command: 'build' })
      check('loadConfig：新配置字段归一（socialLinks 2 / editLink / titleTemplate / head / lastUpdated）',
        loaded.config.socialLinks?.length === 2 && loaded.config.editLink?.pattern === 'https://example.com/edit/main/:path' &&
        loaded.config.titleTemplate === '%s · 后缀站' && Array.isArray(loaded.config.head) && loaded.config.lastUpdated === true,
        JSON.stringify({ s: loaded.config.socialLinks?.length, e: loaded.config.editLink, t: loaded.config.titleTemplate, h: loaded.config.head?.length, lu: loaded.config.lastUpdated }))
      await buildSite({ config: loaded.config, configDir: TMP })

      const homeHtml = fs.readFileSync(path.join(OUT_DIR, 'index.html'), 'utf8')
      const customHtml = fs.readFileSync(path.join(OUT_DIR, 'custom', 'index.html'), 'utf8')
      const rangeHtml = fs.readFileSync(path.join(OUT_DIR, 'outline-range', 'index.html'), 'utf8')
      const numberHtml = fs.readFileSync(path.join(OUT_DIR, 'outline-number', 'index.html'), 'utf8')

      check('build 首页 title 走模板（欢迎 · 后缀站）', homeHtml.includes('<title>欢迎 · 后缀站</title>'), (homeHtml.match(/<title>[^<]*<\/title>/) || [''])[0])
      check('build custom title 仅页面标题（titleTemplate:false）', customHtml.includes('<title>自定义页</title>'), (customHtml.match(/<title>[^<]*<\/title>/) || [''])[0])
      check('build outline-range title 走模板（范围页 · 后缀站）', rangeHtml.includes('<title>范围页 · 后缀站</title>'), (rangeHtml.match(/<title>[^<]*<\/title>/) || [''])[0])
      check('build custom 三属性（sidebar/toc/footer off）且无 data-layout',
        customHtml.includes('data-sidebar="off"') && customHtml.includes('data-toc="off"') && customHtml.includes('data-footer="off"') && !customHtml.includes('data-layout='))
      check('build 首页 data-layout=home + data-toc=off', homeHtml.includes('data-layout="home"') && homeHtml.includes('data-toc="off"'))
      check('build 首页无面包屑（home 无 crumbs）', !homeHtml.includes('docs-breadcrumb'))
      check('build 首页 pager 为空节点（:empty 隐藏）', homeHtml.includes('<nav class="docs-pager" aria-label="上一页 / 下一页"></nav>'))
      check('build custom pager 无 prev、next 对象覆写生效', !customHtml.includes('docs-pager-prev') && customHtml.includes('docs-pager-next') && customHtml.includes('跳到范围页') && customHtml.includes('href="/outline-range"'))
      check('build outline-range prev 字符串覆写（href /custom）', rangeHtml.includes('href="/custom"') && rangeHtml.includes('docs-pager-prev'), '')
      check('build 首页含站点级 head（cfg-verify meta + script 双标记）', homeHtml.includes('cfg-verify') && homeHtml.includes('data-oas-head-config') && homeHtml.includes('data-oas-head'))
      check('build custom 含页级 head（page-verify + data-oas-head-page）', customHtml.includes('page-verify') && customHtml.includes('data-oas-head-page'))
      check('build custom editLink href（相对 configDir 的 content/ 前缀路径）', customHtml.includes('href="https://example.com/edit/main/content/custom.md"'), (customHtml.match(/docs-edit-link[^>]*href="[^"]*"/) || [''])[0])
      check('build custom lastUpdated time（datetime 非空）', /<time datetime="[^"]+"/.test(customHtml), (customHtml.match(/<time[^>]*>/) || [''])[0])
      check('build 首页 social 2 链接（github svg + 文字、aria-label 正确）',
        (homeHtml.match(/class="docs-social-link/g) || []).length === 2 && homeHtml.includes('aria-label="仓库主页"') && homeHtml.includes('aria-label="社区"') && homeHtml.includes('docs-social-text'))
      check('build 首页恰好 1 个 h1（hero 主标题）', (homeHtml.match(/<h1/g) || []).length === 1, String((homeHtml.match(/<h1/g) || []).length))
      check('build 首页 features 3 卡片（icon/details/link 渲染）', (homeHtml.match(/docs-feature-card/g) || []).length === 3 && homeHtml.includes('docs-feature-icon') && homeHtml.includes('docs-feature-link'))
      check('build 首页 hero action alt 形态 + 外链安全', homeHtml.includes('data-theme="alt"') && !homeHtml.includes('href="/outline-range" target'))
      check('build outline-range TOC 只含 [2,3] 层级（h3 挂 h2 下、h4 不出现）', (() => {
        const m = rangeHtml.match(/<oas-anchor class="docs-anchor" items='([^']*)'/)
        if (!m) return false
        const items = JSON.parse(m[1])
        const all = items.flatMap((item: any) => [item.title, ...(item.children ?? []).map((child: any) => child.title)])
        return all.includes('二级标题甲') && all.includes('三级标题乙') && all.includes('二级标题丙') && !all.some((title: string) => title.includes('四级标题丁'))
      })(), '')
      check('build outline-number 前导 h3 提升顶层（后续 h3 挂其下、h2 不进目录）', (() => {
        const m = numberHtml.match(/<oas-anchor class="docs-anchor" items='([^']*)'/)
        if (!m) return false
        const items = JSON.parse(m[1])
        return items.length === 1 && items[0].title.includes('前导三级标题') && items[0].children?.length === 1 && items[0].children[0].title.includes('后续三级标题')
      })(), '')

      // ── 2. preview：视觉 / SPA / axe / 截图 ──
      const previewPort = await findFreePort()
      const preview = spawnNode([CLI, 'preview', '--port', String(previewPort), '--host', '127.0.0.1'], TMP, 'preview')
      let previewReady: { status: number; text: string } | null = null
      for (let i = 0; i < 60 && previewReady === null; i++) {
        const r = await fetchOk(`http://127.0.0.1:${previewPort}/`)
        if (r.status === 200) previewReady = r
        else await sleep(300)
      }
      check('preview 服务器就绪', previewReady !== null)
      try {
        const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } })
        const page = await ctx.newPage()
        const consoleErrors: string[] = []
        page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`))
        page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') consoleErrors.push(`${m.type()}: ${m.text()}`) })

        await page.goto(`http://127.0.0.1:${previewPort}/`, { waitUntil: 'networkidle' })
        const homeState = await page.evaluate(() => {
          const shell = document.querySelector('.docs-shell')?.getBoundingClientRect()
          return {
            shellH: shell?.height ?? 0,
            bg: getComputedStyle(document.body).backgroundColor,
            h1: document.querySelector('h1')?.textContent ?? '',
            tagline: document.querySelector('.docs-hero-tagline')?.textContent ?? '',
            cards: document.querySelectorAll('.docs-feature-card').length,
            crumbs: document.querySelectorAll('.docs-breadcrumb').length,
            pagerChildren: document.querySelector('.docs-pager')?.childElementCount ?? -1,
          }
        })
        check('preview 首页壳层布局生效（高度>200、背景非透明）', homeState.shellH > 200 && !['', 'rgba(0, 0, 0, 0)', 'transparent'].includes(homeState.bg), JSON.stringify(homeState))
        check('preview 首页 hero 文本与 3 卡片渲染', homeState.h1 === '一站式内容站框架' && homeState.tagline.includes('写 markdown') && homeState.cards === 3, JSON.stringify({ h1: homeState.h1, cards: homeState.cards }))
        check('preview 首页无面包屑节点、pager 无子项', homeState.crumbs === 0 && homeState.pagerChildren === 0, JSON.stringify({ crumbs: homeState.crumbs, pager: homeState.pagerChildren }))
        await noHorizontalOverflow(page, '首页 1280')

        // hero 第一个 action 真鼠标点击 → /custom（SPA）
        await page.click('.docs-hero-actions a:first-child')
        await page.waitForFunction(() => location.pathname === '/custom', null, { timeout: 15000 })
        check('首页 hero action 真点击到达 /custom', true)
        await page.waitForTimeout(400)
        await noHorizontalOverflow(page, 'custom 1280')

        // axe：home 与 custom（light + dark）
        await page.goto(`http://127.0.0.1:${previewPort}/`, { waitUntil: 'networkidle' })
        await axeScan(page, '首页(home)')
        await page.screenshot({ path: path.join(SHOTS_DIR, 'home-light.png'), fullPage: true })
        await page.evaluate(() => document.documentElement.classList.add('dark'))
        await page.screenshot({ path: path.join(SHOTS_DIR, 'home-dark.png'), fullPage: true })
        await page.evaluate(() => document.documentElement.classList.remove('dark'))

        await page.goto(`http://127.0.0.1:${previewPort}/custom`, { waitUntil: 'networkidle' })
        const customState = await page.evaluate(() => {
          const display = (sel: string) => {
            const el = document.querySelector(sel)
            return el === null ? 'missing' : getComputedStyle(el).display
          }
          return {
            sidebar: display('.docs-sidebar-col'),
            toc: display('.docs-toc'),
            footer: display('.docs-footer'),
            prev: document.querySelectorAll('.docs-pager-prev').length,
            pageMeta: document.querySelector('.docs-page-meta')?.textContent ?? '',
            editHref: document.querySelector('.docs-edit-link')?.getAttribute('href') ?? '',
            timeDatetime: document.querySelector('.docs-last-updated time')?.getAttribute('datetime') ?? '',
            socialLabels: [...document.querySelectorAll('.docs-social-link')].map((a) => a.getAttribute('aria-label')),
          }
        })
        check('preview custom 侧栏 / 目录 / 页脚 computed 全部隐藏', customState.sidebar === 'none' && customState.toc === 'none' && customState.footer === 'none', JSON.stringify(customState))
        check('preview custom 无 prev（prev:false）且 editLink href 正确', customState.prev === 0 && customState.editHref === 'https://example.com/edit/main/content/custom.md', JSON.stringify({ prev: customState.prev, edit: customState.editHref }))
        check('preview custom lastUpdated time datetime 非空 + 页面元信息含「去编辑」', customState.timeDatetime !== '' && customState.pageMeta.includes('去编辑'), JSON.stringify({ time: customState.timeDatetime }))
        check('preview social aria-label（仓库主页 / 社区）', customState.socialLabels.length === 2 && customState.socialLabels[0] === '仓库主页' && customState.socialLabels[1] === '社区', JSON.stringify(customState.socialLabels))
        await axeScan(page, '自定义页(custom)')
        await page.screenshot({ path: path.join(SHOTS_DIR, 'custom-sidebar-first-light.png'), fullPage: true })

        await page.goto(`http://127.0.0.1:${previewPort}/outline-range`, { waitUntil: 'networkidle' })
        const rangeState = await page.evaluate(() => {
          const display = (sel: string) => {
            const el = document.querySelector(sel)
            return el === null ? 'missing' : getComputedStyle(el).display
          }
          return { sidebar: display('.docs-sidebar-col'), footer: display('.docs-footer'), toc: display('.docs-toc'), footerText: document.querySelector('.docs-footer')?.textContent?.trim() ?? '' }
        })
        check('preview outline-range 侧栏 / 页脚可见（默认页不受其他页影响且含真实页脚文案）', rangeState.sidebar !== 'none' && rangeState.footer !== 'none' && rangeState.footerText.includes('测试站版权页脚'), JSON.stringify(rangeState))
        await page.screenshot({ path: path.join(SHOTS_DIR, 'outline-range-light.png'), fullPage: true })

        // 回归固化（sidebar-first）：仅关目录保留侧栏 + 短正文页面
        await page.goto(`http://127.0.0.1:${previewPort}/only-no-toc`, { waitUntil: 'networkidle' })
        const onlyTocGeom = await page.evaluate(() => {
          const app = document.querySelector('.docs-app-layout').getBoundingClientRect()
          const main = document.querySelector('.docs-main-col').getBoundingClientRect()
          const shell = document.querySelector('.docs-right-col .docs-shell').getBoundingClientRect()
          return { appWidth: app.width, vw: window.innerWidth, mainWidth: main.width, shellGapRight: shell.right - main.right, sideVisible: document.querySelector('.docs-sidebar-col').getBoundingClientRect().width > 0 }
        })
        check('回归：短内容页 .docs-app-layout 铺满版心不因 fit-content 收缩', onlyTocGeom.appWidth >= onlyTocGeom.vw - 2, JSON.stringify(onlyTocGeom))
        check('回归：sidebar-first 仅关目录时侧栏保留且正文吃掉原目录轨道宽（右侧无空沟）', onlyTocGeom.sideVisible && onlyTocGeom.mainWidth > 800 && onlyTocGeom.shellGapRight < 40, JSON.stringify(onlyTocGeom))
        const emptyFooterDisplay = await page.evaluate(() => {
          const f = document.createElement('footer')
          f.className = 'docs-footer'
          document.body.append(f)
          const d = getComputedStyle(f).display
          f.remove()
          return d
        })
        check('回归：未配置页脚时 :empty 空页脚外壳隐藏（不画空横线）', emptyFooterDisplay === 'none', `display=${emptyFooterDisplay}`)

        // ── SPA 双向切换 ──
        await page.goto(`http://127.0.0.1:${previewPort}/`, { waitUntil: 'networkidle' })
        await page.evaluate(() => { (window as any).__spaKeep = '1' })
        // SPA home→custom：等 URL 与 body data-layout 同步都完成（View Transition 的
        // DOM 替换异步于 pushState，需等替换落地再断言，非整页刷新由 marker 验证）
        await page.click('#docs-nav-desktop a.oas-sidenav-link[href="/custom"]')
        await page.waitForFunction(() => location.pathname === '/custom' && document.body.getAttribute('data-layout') === null, null, { timeout: 15000 })
        const spaCustom = await page.evaluate(() => ({
          keep: (window as any).__spaKeep,
          layout: document.body.getAttribute('data-layout'),
          sidebar: document.body.getAttribute('data-sidebar'),
          toc: document.body.getAttribute('data-toc'),
          footer: document.body.getAttribute('data-footer'),
          pageVerify: document.head.querySelector('meta[name="page-verify"]')?.getAttribute('content') ?? null,
          cfgVerify: document.head.querySelector('meta[name="cfg-verify"]')?.getAttribute('content') ?? null,
        }))
        check('SPA home→custom：marker 保留（非整页刷新）+ body 属性同步', spaCustom.keep === '1' && spaCustom.layout === null && spaCustom.sidebar === 'off' && spaCustom.toc === 'off' && spaCustom.footer === 'off', JSON.stringify(spaCustom))
        check('SPA home→custom：页级 meta 出现、站点级 meta 保留', spaCustom.pageVerify === 'page-ok' && spaCustom.cfgVerify === 'global-ok', JSON.stringify({ page: spaCustom.pageVerify, cfg: spaCustom.cfgVerify }))

        // custom 页侧栏隐藏（sidebar:false），从这里跳 /outline-range 走页面内可见的
        // 下一页 pager 链接（next 对象覆写渲染的链接）
        await page.click('a.docs-pager-next')
        await page.waitForFunction(() => location.pathname === '/outline-range' && document.body.getAttribute('data-sidebar') === null, null, { timeout: 15000 })
        const spaRange = await page.evaluate(() => ({
          keep: (window as any).__spaKeep,
          sidebar: document.body.getAttribute('data-sidebar'),
          toc: document.body.getAttribute('data-toc'),
          footer: document.body.getAttribute('data-footer'),
          sidebarVisible: getComputedStyle(document.querySelector('.docs-sidebar-col')).display,
          footerVisible: getComputedStyle(document.querySelector('.docs-footer')).display,
          pageVerify: document.head.querySelector('meta[name="page-verify"]') !== null,
          cfgVerify: document.head.querySelector('meta[name="cfg-verify"]')?.getAttribute('content') ?? null,
          cfgScriptRan: (window as any).__cfgScriptRan,
        }))
        check('SPA custom→range：body 三属性移除、侧栏页脚恢复可见', spaRange.keep === '1' && spaRange.sidebar === null && spaRange.toc === null && spaRange.footer === null && spaRange.sidebarVisible !== 'none' && spaRange.footerVisible !== 'none', JSON.stringify(spaRange))
        check('SPA custom→range：页级 meta 移除、站点级 meta 保留', spaRange.pageVerify === false && spaRange.cfgVerify === 'global-ok', JSON.stringify({ page: spaRange.pageVerify, cfg: spaRange.cfgVerify }))
        check('SPA 全程站点级 script 只执行一次（不重复注入）+ marker 保留', spaRange.cfgScriptRan === 1 && spaRange.keep === '1', `cfgScriptRan=${spaRange.cfgScriptRan}`)
        check('SPA 全程 console 零告警 + 无 pageerror', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '))
        await ctx.close()

        // 移动 390：home 无横向溢出 + 截图
        const mobile = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
        await mobile.goto(`http://127.0.0.1:${previewPort}/`, { waitUntil: 'networkidle' })
        await noHorizontalOverflow(mobile, '首页 390')
        await mobile.screenshot({ path: path.join(SHOTS_DIR, 'home-mobile-390.png'), fullPage: true })
        await mobile.close()
      } finally {
        await stopChild(preview)
      }

      // ── 3. dev：内容热更新改 frontmatter（footer false→true 原地生效）──
      const devPort = await findFreePort()
      const dev = spawnNode([CLI, 'dev', '--port', String(devPort), '--host', '127.0.0.1'], TMP, 'dev')
      let devReady: { status: number; text: string } | null = null
      for (let i = 0; i < 80 && devReady === null; i++) {
        const r = await fetchOk(`http://127.0.0.1:${devPort}/custom`)
        if (r.status === 200 && r.text.includes('docs-edit-link')) devReady = r
        else await sleep(300)
      }
      check('dev 服务器就绪（/custom 200 且含编辑此页）', devReady !== null)
      try {
        const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage()
        const errors: string[] = []
        page.on('pageerror', (e) => errors.push(e.message))
        page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text()}`) })
        await page.goto(`http://127.0.0.1:${devPort}/custom`, { waitUntil: 'networkidle' })
        await page.evaluate(() => { (window as any).__spaKeep = '1' })
        const before = await page.evaluate(() => getComputedStyle(document.querySelector('.docs-footer')).display)
        const customPath = path.join(CONTENT, 'custom.md')
        const original = fs.readFileSync(customPath, 'utf8')
        fs.writeFileSync(customPath, original.replace('footer: false', 'footer: true'), 'utf8')
        try {
          await page.waitForFunction(() => {
            const f = document.querySelector('.docs-footer')
            return f !== null && getComputedStyle(f).display !== 'none' && (f.textContent || '').includes('测试站版权页脚')
          }, null, { timeout: 20000 })
          const afterHmrText = await page.evaluate(() => document.querySelector('.docs-footer')?.textContent?.trim() ?? '')
          const kept = await page.evaluate(() => (window as any).__spaKeep === '1')
          check('dev HMR：frontmatter footer false→true 原地恢复真实页脚内容且不整页刷新', before === 'none' && kept && afterHmrText.includes('测试站版权页脚'), `before=${before} kept=${kept} text=${afterHmrText}`)
          check('dev HMR：全程 console 零告警 + 无 pageerror', errors.length === 0, errors.slice(0, 3).join(' | '))
        } finally {
          fs.writeFileSync(customPath, original, 'utf8')
        }
        await page.close()
      } finally {
        await stopChild(dev)
      }

      // ── 4. topbar 骨架复测（另一 outDir build + preview）──
      const topbarConfigPath = path.join(TMP, 'oaspress.topbar.config.ts')
      const baseConfig = fs.readFileSync(path.join(TMP, 'oaspress.config.ts'), 'utf8')
      // shellLayout 已存在 → 替换值；不存在 → 注入（两种布局都要覆盖断言）
      const topbarConfig = baseConfig.includes('shellLayout:')
        ? baseConfig.replace(/shellLayout:\s*'[^']*'/, "shellLayout: 'topbar'")
        : baseConfig.replace(
            `outDir: ${JSON.stringify(OUT_DIR.replace(/\\/g, '/'))},`,
            `outDir: ${JSON.stringify(TOPBAR_OUT_DIR.replace(/\\/g, '/'))},\n  shellLayout: 'topbar',`,
          )
      fs.writeFileSync(topbarConfigPath, topbarConfig, 'utf8')
      const topbarLoaded = await loadConfig(topbarConfigPath, TMP, { command: 'build' })
      check('topbar 配置加载（shellLayout 热切换口径）', topbarLoaded.config.shellLayout === 'topbar', String(topbarLoaded.config.shellLayout))
      await buildSite({ config: topbarLoaded.config, configDir: TMP })
      const topbarPort = await findFreePort()
      const topbarPreview = spawnNode([CLI, 'preview', '--port', String(topbarPort), '--host', '127.0.0.1'], TMP, 'preview-topbar')
      let topbarReady: { status: number; text: string } | null = null
      for (let i = 0; i < 60 && topbarReady === null; i++) {
        const r = await fetchOk(`http://127.0.0.1:${topbarPort}/custom`)
        if (r.status === 200) topbarReady = r
        else await sleep(300)
      }
      check('topbar preview 服务器就绪', topbarReady !== null)
      try {
        const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
        await page.goto(`http://127.0.0.1:${topbarPort}/custom`, { waitUntil: 'networkidle' })
        const customTopbar = await page.evaluate(() => {
          const main = document.querySelector('.docs-main-col')?.getBoundingClientRect()
          const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth
          return { mainW: Math.round(main?.width ?? 0), overflow }
        })
        check('topbar custom（sidebar/toc off）主列宽 > 500 且无横向溢出', customTopbar.mainW > 500 && customTopbar.overflow <= 0, JSON.stringify(customTopbar))
        await page.screenshot({ path: path.join(SHOTS_DIR, 'custom-topbar-light.png'), fullPage: true })
        await page.goto(`http://127.0.0.1:${topbarPort}/outline-range`, { waitUntil: 'networkidle' })
        const rangeTopbar = await page.evaluate(() => {
          const display = (sel: string) => {
            const el = document.querySelector(sel)
            return el === null ? 'missing' : getComputedStyle(el).display
          }
          const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth
          return { sidebar: display('.docs-sidebar-col'), toc: display('.docs-toc'), overflow, mainW: Math.round(document.querySelector('.docs-main-col')?.getBoundingClientRect().width ?? 0) }
        })
        check('topbar outline-range 侧栏 / 目录可见且无横向溢出', rangeTopbar.sidebar !== 'none' && rangeTopbar.toc !== 'none' && rangeTopbar.overflow <= 0, JSON.stringify(rangeTopbar))
        await page.screenshot({ path: path.join(SHOTS_DIR, 'outline-range-topbar-light.png'), fullPage: true })
        await page.close()
      } finally {
        await stopChild(topbarPreview)
      }
    } finally {
      // 异常路径兜底：先统一强杀全部自起子进程，再做目录清理（避免句柄占用删不掉）
      await stopAllLive()
      // junction 先 unlink，再删目录；截图在归档目录（不在 TMP 内）不随清理删除
      try { fs.unlinkSync(path.join(TMP, 'node_modules')) } catch { /* 可能已清理 */ }
      try { fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 3, retryDelay: 300 }) } catch { /* 尽力清理 */ }
      cleaned = !fs.existsSync(TMP)
      sharedIntact = fs.existsSync(path.join(ROOT, 'docs', 'node_modules', '@oas-ui', 'theme'))
      console.log(`[page-meta] 临时目录清理=${cleaned}，共享依赖完好=${sharedIntact}，截图目录保留=${fs.existsSync(SHOTS_DIR)}`)
    }
    // 原脚本对「TMP 残留 / 共享依赖受损」置退出码非 0，此处由 expect 承接
    expect(cleaned && sharedIntact, '临时目录已清理且共享依赖完好').toBe(true)
  })
})

/**
 * 示例站 SEO 产物族（共享 preview 4199 · docs/ 示例站已配 ogImage=/og-image.jpg、
 * siteUrl=SITE_ORIGIN 派生（默认 https://oaspress.dev，可被 OASPRESS_SITE_URL 注入）、
 * zh/en/ar 三语言）：审计 B 裸奔面补测——
 * og:image / twitter:image / twitter:card、hreflang alternates、JSON-LD 在
 * build 静态 head 的真实产物值，以及 SPA 换页后 canonical / og:url / hreflang /
 * JSON-LD 随新页同步（router syncHeadMeta，此前实现存在但失效不红灯）。
 * 首次 goto 的 head = preview 服务的静态 HTML（构建产物，非 JS 注入）。
 */
test.describe('示例站 SEO 产物（og:image · hreflang · JSON-LD · SPA 换页同步）', () => {
  /** hreflang 集合期望值（与实际读取同口径：按 hreflang 字段排序后比较）。 */
  const hreflangSet = (entries: Array<{ lang: string; href: string }>): string =>
    JSON.stringify([...entries].sort((a, b) => a.lang.localeCompare(b.lang)))

  test('build head 产物值 + SPA 换页 canonical / og:url / hreflang / JSON-LD 同步', async ({ page }) => {
    type SeoHead = Awaited<ReturnType<typeof readSeoHead>>

    /** 读取当前 head 的 SEO 关键字段（SPA 换页同步后的实时 DOM 同一入口读取）。 */
    async function readSeoHead() {
      return page.evaluate(() => {
        const meta = (sel: string) =>
          document.head.querySelector<HTMLMetaElement>(sel)?.getAttribute('content') ?? null
        const canonical =
          document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.getAttribute('href') ?? null
        const hreflangs = [...document.head.querySelectorAll('link[rel="alternate"][hreflang]')]
          .map((link) => ({ lang: link.getAttribute('hreflang') ?? '', href: link.getAttribute('href') ?? '' }))
          .sort((a, b) => a.lang.localeCompare(b.lang))
        const ldText =
          document.head.querySelector('script[type="application/ld+json"]')?.textContent ?? ''
        let ld: any = null
        try {
          ld = JSON.parse(ldText)
        } catch {
          ld = null
        }
        return {
          title: document.title,
          description: meta('meta[name="description"]'),
          canonical,
          hreflangs,
          ogUrl: meta('meta[property="og:url"]'),
          ogTitle: meta('meta[property="og:title"]'),
          ogDescription: meta('meta[property="og:description"]'),
          ogImage: meta('meta[property="og:image"]'),
          ogImageCount: document.head.querySelectorAll('meta[property="og:image"]').length,
          ogLocale: meta('meta[property="og:locale"]'),
          ogLocaleAlternates: Array.from(
            document.head.querySelectorAll('meta[property="og:locale:alternate"]'),
          ).map((el) => el.getAttribute('content')),
          twitterImage: meta('meta[name="twitter:image"]'),
          twitterCard: meta('meta[name="twitter:card"]'),
          mdMirror:
            document.head.querySelector<HTMLLinkElement>('link[rel="alternate"][type="text/markdown"]')
              ?.getAttribute('href') ?? null,
          ldScriptCount: document.head.querySelectorAll('script[type="application/ld+json"]').length,
          ld,
        }
      })
    }

    /** JSON-LD @graph 中指定 @type 的节点（ld 解析失败时返回空数组）。 */
    const ldNodes = (head: SeoHead, type: string): Array<Record<string, any>> =>
      head.ld && Array.isArray(head.ld['@graph'])
        ? (head.ld['@graph'] as Array<Record<string, any>>).filter((node) => node['@type'] === type)
        : []

    const consoleIssues: string[] = []
    page.on('pageerror', (e) => consoleIssues.push(`pageerror: ${e.message}`))
    page.on('console', (m) => {
      if (m.type() === 'error' || m.type() === 'warning') consoleIssues.push(`${m.type()}: ${m.text()}`)
    })

    /** 展开桌面侧栏全部分组（oas-sidenav 组件接管：折叠分组面板带 inert，链接不可点；真实用户路径 = 先点开分组）。 */
    const expandSidebarGroups = async (): Promise<void> => {
      for (let i = 0; i < 6; i++) {
        const collapsed = page.locator('#docs-nav-desktop .oas-sidenav-group-btn[aria-expanded="false"]')
        if ((await collapsed.count()) === 0) return
        await collapsed.first().click()
        await page.waitForTimeout(120)
      }
    }

    /* ── zh 首页：og:image / twitter:card / canonical / hreflang / JSON-LD ── */
    await page.goto('/', { waitUntil: 'networkidle' })
    const home = await readSeoHead()
    check(
      'zh 首页 og:image = siteUrl + ogImage 绝对 URL（站内路径自动拼装、恰好 1 条）',
      home.ogImage === `${SITE_ORIGIN}/og-image.jpg` && home.ogImageCount === 1,
      `og:image=${home.ogImage} count=${home.ogImageCount}`,
    )
    check(
      'zh 首页 twitter:image 与 og:image 同值',
      home.twitterImage === home.ogImage,
      `twitter:image=${home.twitterImage}`,
    )
    check(
      'zh 首页 twitter:card = summary_large_image（配图升级大图卡）',
      home.twitterCard === 'summary_large_image',
      `card=${home.twitterCard}`,
    )
    check(
      'zh 首页 og:locale = zh_CN（OG 协议下划线形态）+ og:locale:alternate 恰 en/ar 两条',
      home.ogLocale === 'zh_CN' &&
        home.ogLocaleAlternates.length === 2 &&
        home.ogLocaleAlternates.includes('en') &&
        home.ogLocaleAlternates.includes('ar'),
      `og:locale=${home.ogLocale} alternates=${JSON.stringify(home.ogLocaleAlternates)}`,
    )
    check(
      'zh 首页 canonical 与 og:url 同为站点根绝对 URL',
      home.canonical === `${SITE_ORIGIN}/` && home.ogUrl === `${SITE_ORIGIN}/`,
      `canonical=${home.canonical} og:url=${home.ogUrl}`,
    )
    check(
      'zh 首页 og:title / og:description 与页面 title / meta description 一致',
      home.ogTitle === home.title &&
        home.title === 'OASPress' &&
        home.ogDescription === home.description &&
        (home.description ?? '') !== '',
      JSON.stringify({ ogTitle: home.ogTitle, title: home.title, descSame: home.ogDescription === home.description }),
    )
    check(
      'zh 首页 hreflang 恰好 en/ar 两条绝对 URL（默认语言页自身走 canonical、无 x-default）',
      hreflangSet(home.hreflangs) ===
        hreflangSet([
          { lang: 'en', href: `${SITE_ORIGIN}/en` },
          { lang: 'ar', href: `${SITE_ORIGIN}/ar` },
        ]),
      JSON.stringify(home.hreflangs),
    )
    const homeWebsite = ldNodes(home, 'WebSite')
    const homeWebpage = ldNodes(home, 'WebPage')
    check(
      'zh 首页 JSON-LD：单脚本可解析、@graph 含 WebSite（url=siteUrl、name=站名）+ WebPage（url=canonical、name=页面标题、isPartOf 指向 WebSite）',
      home.ldScriptCount === 1 &&
        home.ld?.['@context'] === 'https://schema.org' &&
        homeWebsite.length === 1 &&
        homeWebsite[0]!.url === `${SITE_ORIGIN}` &&
        homeWebsite[0]!.name === 'OASPress' &&
        homeWebpage.length === 1 &&
        homeWebpage[0]!.url === home.canonical &&
        homeWebpage[0]!.name === home.title &&
        homeWebpage[0]!.isPartOf?.['@id'] === homeWebsite[0]!['@id'],
      JSON.stringify({
        scripts: home.ldScriptCount,
        context: home.ld?.['@context'],
        website: homeWebsite.length,
        webpageUrl: homeWebpage[0]?.url,
        webpageName: homeWebpage[0]?.name,
      }),
    )

    /* ── zh 深页：canonical / hreflang 随路由变化 + 面包屑进 JSON-LD ── */
    await page.goto('/guide/introduction', { waitUntil: 'networkidle' })
    const intro = await readSeoHead()
    check(
      'zh 深页 canonical / og:url = siteUrl + 路由（无尾斜杠）',
      intro.canonical === `${SITE_ORIGIN}/guide/introduction` && intro.ogUrl === intro.canonical,
      `canonical=${intro.canonical} og:url=${intro.ogUrl}`,
    )
    check(
      'zh 深页 hreflang 恰好 en/ar 两条且指向各语言同内容页',
      hreflangSet(intro.hreflangs) ===
        hreflangSet([
          { lang: 'en', href: `${SITE_ORIGIN}/en/guide/introduction` },
          { lang: 'ar', href: `${SITE_ORIGIN}/ar/guide/introduction` },
        ]),
      JSON.stringify(intro.hreflangs),
    )
    const introCrumbs = ldNodes(intro, 'BreadcrumbList')
    const introWebpage = ldNodes(intro, 'WebPage')
    check(
      'zh 深页 JSON-LD：WebPage.url=canonical、name=<title>，有面包屑页追加 BreadcrumbList（3 项）',
      introWebpage.length === 1 &&
        introWebpage[0]!.url === intro.canonical &&
        introWebpage[0]!.name === intro.title &&
        introCrumbs.length === 1 &&
        Array.isArray(introCrumbs[0]!.itemListElement) &&
        introCrumbs[0]!.itemListElement.length === 3,
      JSON.stringify({ webpageUrl: introWebpage[0]?.url, crumbs: introCrumbs[0]?.itemListElement?.length }),
    )
    check(
      'zh 深页 md 镜像 alternate 指向真实镜像路径',
      intro.mdMirror === '/guide/introduction.md',
      `mdMirror=${intro.mdMirror}`,
    )

    /* ── en 首页：x-default 指向默认语言（root）版本 ── */
    await page.goto('/en', { waitUntil: 'networkidle' })
    const enHome = await readSeoHead()
    check(
      'en 首页 canonical / og:url = siteUrl + /en',
      enHome.canonical === `${SITE_ORIGIN}/en` && enHome.ogUrl === enHome.canonical,
      `canonical=${enHome.canonical}`,
    )
    check(
      'en 首页 hreflang = ar/x-default/zh-CN 三条，x-default 指向默认语言版本',
      hreflangSet(enHome.hreflangs) ===
        hreflangSet([
          { lang: 'zh-CN', href: `${SITE_ORIGIN}/` },
          { lang: 'ar', href: `${SITE_ORIGIN}/ar` },
          { lang: 'x-default', href: `${SITE_ORIGIN}/` },
        ]),
      JSON.stringify(enHome.hreflangs),
    )
    check(
      'en 首页 JSON-LD：WebPage.url=/en 绝对 URL 且 name=页面标题',
      ldNodes(enHome, 'WebPage').length === 1 &&
        ldNodes(enHome, 'WebPage')[0]!.url === `${SITE_ORIGIN}/en` &&
        ldNodes(enHome, 'WebPage')[0]!.name === enHome.title,
      JSON.stringify({ url: ldNodes(enHome, 'WebPage')[0]?.url, name: ldNodes(enHome, 'WebPage')[0]?.name }),
    )

    /* ── ar 深页：en + zh-CN + x-default 三条（存在翻译的语言逐条输出）── */
    await page.goto('/ar/guide/introduction', { waitUntil: 'networkidle' })
    const arIntro = await readSeoHead()
    check(
      'ar 深页 hreflang = en/x-default/zh-CN 三条，x-default 指向默认语言版本',
      hreflangSet(arIntro.hreflangs) ===
        hreflangSet([
          { lang: 'zh-CN', href: `${SITE_ORIGIN}/guide/introduction` },
          { lang: 'en', href: `${SITE_ORIGIN}/en/guide/introduction` },
          { lang: 'x-default', href: `${SITE_ORIGIN}/guide/introduction` },
        ]),
      JSON.stringify(arIntro.hreflangs),
    )
    check(
      'ar 深页 canonical / og:url = siteUrl + /ar 路由',
      arIntro.canonical === `${SITE_ORIGIN}/ar/guide/introduction` &&
        arIntro.ogUrl === arIntro.canonical,
      `canonical=${arIntro.canonical}`,
    )

    /* ── SPA 换页：canonical / og:url / hreflang / JSON-LD 随新页同步、无旧页残留 ──
     * introduction 页 hreflang = {en, ar}，authoring 页 = {en, ar}（ar 已补齐镜像页）——
     * 换页后集合必须精确重建：旧页 zh-CN 条目不得残留。 */
    await page.goto('/guide/introduction', { waitUntil: 'networkidle' })
    await page.evaluate(() => {
      ;(window as any).__seoSpaKeep = '1'
    })
    await expandSidebarGroups()
    await page.click('#docs-nav-desktop a.oas-sidenav-link[href="/guide/authoring"]')
    // 同步门：等 canonical 落新值（head 同步异步于 pushState，不能只等 URL 变化；
    // 期望值经 arg 传入——waitForFunction 序列化进浏览器，闭包不携带外层变量）
    await page.waitForFunction(
      (origin) =>
        document.head.querySelector('link[rel="canonical"]')?.getAttribute('href') ===
        `${origin}/guide/authoring`,
      SITE_ORIGIN,
      { timeout: 15000 },
    )
    const spaKeep = await page.evaluate(() => (window as any).__seoSpaKeep === '1')
    const demo = await readSeoHead()
    check(
      'SPA introduction→authoring：canonical / og:url 随新页更新且非整页刷新（marker 存活）',
      demo.canonical === `${SITE_ORIGIN}/guide/authoring` &&
        demo.ogUrl === demo.canonical &&
        spaKeep,
      `canonical=${demo.canonical} og:url=${demo.ogUrl} keep=${spaKeep}`,
    )
    check(
      'SPA introduction→authoring：hreflang 随新页重建（en + ar 两条，旧页 zh-CN 条目移除无残留）',
      hreflangSet(demo.hreflangs) ===
        hreflangSet([
          { lang: 'en', href: `${SITE_ORIGIN}/en/guide/authoring` },
          { lang: 'ar', href: `${SITE_ORIGIN}/ar/guide/authoring` },
        ]),
      JSON.stringify(demo.hreflangs),
    )
    const demoWebpage = ldNodes(demo, 'WebPage')
    check(
      'SPA introduction→authoring：JSON-LD 单脚本、WebPage url / name 随新页更新',
      demo.ldScriptCount === 1 &&
        demoWebpage.length === 1 &&
        demoWebpage[0]!.url === demo.canonical &&
        demoWebpage[0]!.name === demo.title,
      JSON.stringify({ url: demoWebpage[0]?.url, name: demoWebpage[0]?.name, scripts: demo.ldScriptCount }),
    )
    check(
      'SPA introduction→authoring：og:image / twitter:image / twitter:card 保持站点级不变',
      demo.ogImage === `${SITE_ORIGIN}/og-image.jpg` &&
        demo.twitterImage === demo.ogImage &&
        demo.twitterCard === 'summary_large_image',
      `og:image=${demo.ogImage} twitter:image=${demo.twitterImage} card=${demo.twitterCard}`,
    )

    // 往返：旧页 hreflang 集合恢复（{en, ar}，无丢失）、canonical 复位
    await expandSidebarGroups()
    await page.click('#docs-nav-desktop a.oas-sidenav-link[href="/guide/introduction"]')
    await page.waitForFunction(
      (origin) =>
        document.head.querySelector('link[rel="canonical"]')?.getAttribute('href') ===
        `${origin}/guide/introduction`,
      SITE_ORIGIN,
      { timeout: 15000 },
    )
    const back = await readSeoHead()
    check(
      'SPA demo→introduction 往返：hreflang 恢复 en/ar 两条（无丢失）且 canonical 复位',
      hreflangSet(back.hreflangs) ===
        hreflangSet([
          { lang: 'en', href: `${SITE_ORIGIN}/en/guide/introduction` },
          { lang: 'ar', href: `${SITE_ORIGIN}/ar/guide/introduction` },
        ]) &&
        back.canonical === `${SITE_ORIGIN}/guide/introduction`,
      JSON.stringify({ hreflangs: back.hreflangs, canonical: back.canonical }),
    )
    check(
      'SEO 全程 console 零告警 + 无 pageerror',
      consoleIssues.length === 0,
      consoleIssues.slice(0, 3).join(' | '),
    )
  })
})
