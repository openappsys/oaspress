import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, test, type Browser, type ChildProcess, type Page } from '@playwright/test'
import { AxeBuilder } from '@axe-core/playwright'
import { AXE_TAGS, check } from './helpers'

/**
 * 品牌图标（config.logo）全链路实测：独立临时站点 × 4（不动仓库 docs/），随机端口、
 * 只杀自己 spawn 的进程树（断言组 1~4 共 65 条实质断言调用点）：
 *  1. 未配 logo 对照组（两个骨架站点）：build exit 0；sidebar-first 产物 .docs-brand
 *     存在、不含 <img、类名与历史逐字节一致；topbar 产物 app-bar 块不含 slot="title"；
 *  2. sidebar-first + logo + base '/oaspress/'：产物 .docs-brand 含 <img>（class
 *     docs-brand-has-logo、src 带 base 前缀、alt=""、28×28）、href 带 base；全文无未带
 *     前缀 / 双前缀 logo src；link rel=icon 带 base；preview 浏览器 logo naturalWidth>0
 *     可见、favicon 请求 200；真鼠标点击侧栏 SPA 往返 + goBack 后 logo 不丢（专抓
 *     syncShell 覆盖子节点丢失）；axe light / dark 0 violation、console / pageerror 0；
 *  3. topbar 骨架 + logo（无 base）：产物 app-bar 块含 slot="title" 富标题与
 *     src="/logo.svg" img、heading 属性保留；preview 浏览器 logo 可见、组件 shadow
 *     [part="title"] 隐藏（用户只见一份标题文本，light+shadow 可见计数恰为 1）；
 *     SPA 点击导航往返后插槽 logo 仍在、标题仍 1 份；axe light / dark 0、console 0；
 *  4. 仓库静态资源：favicon.svg 与 logo.svg 字节一致且含品牌渐变色、CNAME 内容、
 *     og-image.png 尺寸 1200×630、示例站配置已开启 logo。
 *
 * 原 tests/brand-logo.test.mjs 原样包成标准 runner spec：自建临时站点与 preview 流程
 * 不变，清场（browser / spawn 进程树 / junction / TMP）移入 finally；清场核验失败在
 * 清理完成后单独抛错（不吞原始异常）。
 */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const DOCS_DIR = path.join(ROOT, 'docs')
const CLI_PATH = path.join(ROOT, 'packages', 'oaspress', 'dist', 'cli.js')

/** 截图目录：环境变量可覆盖（归档用），缺省写 tests/tmp-preview-shots/brand-logo/。 */
const SHOTS_DIR = process.env.OAS_LOGO_TEST_SHOTS
  ? path.resolve(process.env.OAS_LOGO_TEST_SHOTS)
  : path.join(ROOT, 'tests', 'tmp-preview-shots', 'brand-logo')

const TMP = path.join(ROOT, `.tmp-logo-${process.pid}`)
const SITE_URL = 'https://example.test'

function findFreePort() {
  return new Promise<number>((resolve, reject) => {
    const srv = net.createServer()
    srv.once('error', reject)
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address() as net.AddressInfo
      srv.close(() => resolve(port))
    })
  })
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function waitUntil<T>(fn: () => T | Promise<T>, { timeoutMs = 30000, intervalMs = 250, label = '' } = {}) {
  const deadline = Date.now() + timeoutMs
  let last: T | undefined
  while (Date.now() < deadline) {
    last = await fn()
    if (last) return last
    await sleep(intervalMs)
  }
  throw new Error(`超时未满足条件：${label}（最后返回：${JSON.stringify(last)?.slice(0, 300)}）`)
}

async function fetchOk(url: string) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(10000), cache: 'no-store' })
    return { status: r.status, url: r.url, text: await r.text() }
  } catch (e) {
    return { status: 0, url, text: String((e as Error).message || e) }
  }
}

function md(title: string, body: string) {
  return `---\ntitle: ${title}\n---\n\n# ${title}\n\n${body}\n`
}

/** 品牌渐变色 SVG（与仓库 docs/public/logo.svg 同源内容，供临时站点 public/ 使用）。 */
const LOGO_SVG = fs.readFileSync(path.join(ROOT, 'docs', 'public', 'logo.svg'), 'utf8')

/** 临时站点脚手架：package.json + node_modules junction + content + public + config。 */
function scaffoldSite(name: string, configLines: { logo: string, shellLayout: string, nav: string }, { withLogo = false, withBase = false } = {}) {
  const dir = path.join(TMP, name)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({ name, private: true, type: 'module' }, null, 2),
    'utf8',
  )
  fs.symlinkSync(path.join(DOCS_DIR, 'node_modules'), path.join(dir, 'node_modules'), 'junction')
  fs.mkdirSync(path.join(dir, 'content', 'guide'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'content', 'index.md'), md('首页', 'HOME_MARK'), 'utf8')
  fs.writeFileSync(path.join(dir, 'content', 'guide', 'a.md'), md('A 页', 'A_MARK'), 'utf8')
  if (withLogo) {
    // public/ 是内容目录下的静态资源约定（Vite publicDir = <contentDir>/public），
    // 构建期原样拷贝进产物根（walkContent 扫描时跳过该目录）
    fs.mkdirSync(path.join(dir, 'content', 'public'), { recursive: true })
    fs.writeFileSync(path.join(dir, 'content', 'public', 'logo.svg'), LOGO_SVG, 'utf8')
    fs.writeFileSync(path.join(dir, 'content', 'public', 'favicon.svg'), LOGO_SVG, 'utf8')
  }
  const baseLine = withBase ? `  base: '/oaspress/',` : ''
  const faviconLine = withLogo ? `  favicon: '/favicon.svg',` : ''
  const src = [
    "import type { DocsConfig } from 'oaspress'",
    '',
    'export default {',
    `  title: '${name}',`,
    "  lang: 'zh-CN',",
    "  contentDir: './content',",
    `  siteUrl: '${SITE_URL}',`,
    baseLine,
    faviconLine,
    `  logo: ${configLines.logo},`,
    `  shellLayout: '${configLines.shellLayout}',`,
    '  nav: [' + configLines.nav + '],',
    '  sidebar: [{ text: \'指南\', items: [',
    "    { text: '首页', link: '/' },",
    "    { text: 'A 页', link: '/guide/a' },",
    '  ] }],',
    '} satisfies DocsConfig',
    '',
  ].filter((line) => line !== '').join('\n')
  fs.writeFileSync(path.join(dir, 'oaspress.config.ts'), src, 'utf8')
  return { dir, configPath: path.join(dir, 'oaspress.config.ts'), dist: path.join(dir, 'dist') }
}

const spawned: ChildProcess[] = []
function track(child: ChildProcess) {
  spawned.push(child)
  return child
}

function killTree(child: ChildProcess | { pid?: number, exitCode: number | null }) {
  if (!child || child.exitCode !== null) return
  if (process.platform === 'win32') {
    try { spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }) } catch {}
  } else {
    try { (child as ChildProcess).kill('SIGKILL') } catch {}
  }
}

function runCli(configPath: string, args: string[]) {
  const r = spawnSync(process.execPath, [CLI_PATH, ...args, '--config', configPath], { encoding: 'utf8', timeout: 300000 })
  const output = `${r.stdout ?? ''}\n${r.stderr ?? ''}`
  track({ pid: r.pid, exitCode: r.status === null ? (r.error ? -1 : r.status) : r.status } as ChildProcess)
  return { status: r.status, output }
}

function startLongCli(configPath: string, args: string[]) {
  return track(spawn(process.execPath, [CLI_PATH, ...args, '--config', configPath], { stdio: ['ignore', 'pipe', 'pipe'], shell: false }))
}

function readDist(dist: string, relPath: string) {
  return fs.readFileSync(path.join(dist, relPath), 'utf8')
}

/** 从产物 HTML 抽取 .docs-brand 链接标签（sidebar-first 骨架品牌区）。 */
function brandAnchor(html: string) {
  const start = html.indexOf('<a class="docs-brand')
  if (start < 0) return null
  const end = html.indexOf('</a>', start)
  return html.slice(start, end + 4)
}

/** 从产物 HTML 抽取顶栏 app-bar 标签块。 */
function topbarBlock(html: string) {
  const start = html.indexOf('<oas-app-bar class="docs-topbar"')
  if (start < 0) return null
  const end = html.indexOf('</oas-app-bar>', start)
  return html.slice(start, end + 14)
}

/**
 * 统计页面上用户可见的「站点标题文本元素」份数：body 内 light DOM + .docs-topbar
 * shadowRoot 一并统计（head 内 title / script 等非渲染文本不计入）；隐藏（hidden /
 * display:none / 尺寸 0）元素不计——组件隐藏机制失效时 shadow 内 heading part 会计入
 * 导致计数 > 1。返回计数与匹配明细（FAIL 时用于定位多出的来源）。
 */
type TitleRow = { scope: string, tag: string, cls: string, hidden: boolean, rect: string, text: string }

function visibleTitleCounter(page: Page, siteTitle: string) {
  return page.evaluate((title): { count: number, rows: TitleRow[] } => {
    const scan = (root: ParentNode, scope: string): { n: number, rows: TitleRow[] } => {
      const rows: TitleRow[] = []
      let n = 0
      for (const el of root.querySelectorAll('*')) {
        const direct = Array.from(el.childNodes)
          .filter((c) => c.nodeType === 3)
          .map((c) => c.textContent)
          .join('')
        if (!direct.includes(title)) continue
        const rect = el.getBoundingClientRect()
        const visible = rect.width > 0 && rect.height > 0
        rows.push({ scope, tag: el.tagName, cls: (el.getAttribute('class') || '').slice(0, 50), hidden: el.hidden, rect: rect.width + 'x' + rect.height, text: direct.trim().slice(0, 30) })
        if (visible) n++
      }
      return { n, rows }
    }
    const bodyPart = document.body ? scan(document.body, 'body') : { n: 0, rows: [] as TitleRow[] }
    const bar = document.querySelector('.docs-topbar') as (HTMLElement & { shadowRoot: ShadowRoot | null }) | null
    const shadowPart = bar?.shadowRoot ? scan(bar.shadowRoot, 'shadow') : { n: 0, rows: [] as TitleRow[] }
    return { count: bodyPart.n + shadowPart.n, rows: [...bodyPart.rows, ...shadowPart.rows] }
  }, siteTitle)
}

test.use({ viewport: { width: 1280, height: 900 } })

test.describe('品牌图标（config.logo）全链路', () => {
  test('对照组 / sidebar-first+base / topbar / 静态资源 四组断言', async () => {
    test.setTimeout(900_000)
    fs.mkdirSync(TMP, { recursive: true })
    let browser: Browser | null = null
    let cleanupOk = true

    try {
      // 四个临时站点：对照组（两骨架、无 logo）与 logo 组（sidebar-first + base / topbar）
      const plainSide = scaffoldSite('no-logo-side', { logo: 'undefined', shellLayout: 'sidebar-first', nav: "{ text: 'A 页', link: '/guide/a' }" })
      const plainTop = scaffoldSite('no-logo-top', { logo: 'undefined', shellLayout: 'topbar', nav: "{ text: 'A 页', link: '/guide/a' }" })
      const sideSite = scaffoldSite('side-logo', { logo: "'/logo.svg'", shellLayout: 'sidebar-first', nav: "{ text: 'A 页', link: '/guide/a' }" }, { withLogo: true, withBase: true })
      const topSite = scaffoldSite('top-logo', { logo: "'/logo.svg'", shellLayout: 'topbar', nav: "{ text: '首页', link: '/' }, { text: 'A 页', link: '/guide/a' }" }, { withLogo: true })

      /* ── 断言组 1：未配 logo 对照组（两个骨架，行为逐字节不变） ───────────── */
      const buildSide = runCli(plainSide.configPath, ['build'])
      check('组1 sidebar-first 无 logo：build exit 0', buildSide.status === 0, buildSide.output.slice(-400))
      const plainSideHtml = readDist(plainSide.dist, 'index.html')
      const plainBrand = brandAnchor(plainSideHtml)
      check('组1 sidebar-first 无 logo：.docs-brand 存在', plainBrand !== null)
      check('组1 对照组品牌区不含 <img>（无 logo 不渲染图标）', plainBrand !== null && !plainBrand.includes('<img'))
      check(
        '组1 对照组品牌区与历史逐字节一致（class 恰为 docs-brand、纯文字内容、无 docs-brand-has-logo）',
        plainBrand === '<a class="docs-brand" href="/">no-logo-side</a>',
        plainBrand ?? '',
      )
      check('组1 sidebar-first 无 logo：全文无 docs-brand-logo / docs-brand-has-logo 类', !plainSideHtml.includes('docs-brand-logo') && !plainSideHtml.includes('docs-brand-has-logo'))

      const buildTop = runCli(plainTop.configPath, ['build'])
      check('组1 topbar 无 logo：build exit 0', buildTop.status === 0, buildTop.output.slice(-400))
      const plainTopHtml = readDist(plainTop.dist, 'index.html')
      const plainTopbar = topbarBlock(plainTopHtml)
      check('组1 topbar 无 logo：oas-app-bar.docs-topbar 存在', plainTopbar !== null)
      check('组1 topbar 无 logo：app-bar 块不含 slot="title"（不插富标题插槽）', plainTopbar !== null && !plainTopbar.includes('slot="title"'))
      check('组1 topbar 无 logo：heading 属性保留且无 docs-topbar-brand', plainTopbar !== null && plainTopbar.includes('heading="no-logo-top"') && !plainTopbar.includes('docs-topbar-brand'))

      /* ── 断言组 2：sidebar-first + logo + base '/oaspress/' ─────────────── */
      const buildSideLogo = runCli(sideSite.configPath, ['build'])
      check('组2 sidebar-first + logo + base：build exit 0（默认死链检查通过）', buildSideLogo.status === 0, buildSideLogo.output.slice(-400))
      const sideHome = readDist(sideSite.dist, 'index.html')
      const sideA = readDist(sideSite.dist, 'guide/a/index.html')
      const sideBrand = brandAnchor(sideHome)
      check('组2 产物 .docs-brand 含 <img>（品牌区升级为图标 + 文字）', sideBrand !== null && sideBrand.includes('<img'))
      check(
        '组2 品牌链接 class="docs-brand docs-brand-has-logo"',
        sideBrand !== null && sideBrand.startsWith('<a class="docs-brand docs-brand-has-logo"'),
        sideBrand?.slice(0, 60) ?? '',
      )
      check('组2 logo src 带 base 前缀（src="/oaspress/logo.svg"）', sideBrand !== null && sideBrand.includes('src="/oaspress/logo.svg"'), sideBrand ?? '')
      check(
        '组2 img 输出 alt="" 与 28×28 尺寸属性（装饰性图标）',
        sideBrand !== null && /<img class="docs-brand-logo" src="\/oaspress\/logo\.svg" alt="" width="28" height="28">/.test(sideBrand),
        sideBrand ?? '',
      )
      check('组2 品牌链接 href 带 base（href="/oaspress/"）', sideBrand !== null && sideBrand.includes('href="/oaspress/"'), sideBrand ?? '')
      check('组2 全文无未带前缀的 logo src（src="/logo.svg" 0 命中，两页）', !sideHome.includes('src="/logo.svg"') && !sideA.includes('src="/logo.svg"'))
      check('组2 全文无双前缀（无 /oaspress/oaspress/logo.svg）', !sideHome.includes('/oaspress/oaspress/logo.svg') && !sideA.includes('/oaspress/oaspress/logo.svg'))
      check('组2 link rel=icon 带 base（/oaspress/favicon.svg）', sideHome.includes('<link rel="icon" href="/oaspress/favicon.svg">'), sideHome.match(/<link rel="icon"[^>]*>/)?.[0] ?? '')
      check('组2 子页品牌区同样含 logo img（每页壳层一致）', brandAnchor(sideA)?.includes('src="/oaspress/logo.svg"') === true)

      const portSide = await findFreePort()
      const previewSide = startLongCli(sideSite.configPath, ['preview', '--port', String(portSide)])
      const baseSide = `http://127.0.0.1:${portSide}`
      await waitUntil(async () => (await fetchOk(`${baseSide}/oaspress/`)).status === 200, { timeoutMs: 30000, label: 'side preview ready' })

      browser = browser ?? (await chromium.launch())
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } })
      const page = await ctx.newPage()
      const consoleIssues: string[] = []
      const pageErrors: string[] = []
      page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') consoleIssues.push(`${m.type()}: ${m.text()}`) })
      page.on('pageerror', (e) => pageErrors.push(e.message))

      await page.goto(`${baseSide}/oaspress/`, { waitUntil: 'networkidle' })
      check('组2 打开 /oaspress/：html data-base 正确', (await page.getAttribute('html', 'data-base')) === '/oaspress/')
      const sideLogoInfo = await page.evaluate(() => {
        const img = document.querySelector('.docs-brand img.docs-brand-logo')
        if (!img) return null
        return { src: img.getAttribute('src'), nw: (img as HTMLImageElement).naturalWidth, ow: (img as HTMLElement).offsetWidth, oh: (img as HTMLElement).offsetHeight }
      })
      check('组2 首页 .docs-brand img.docs-brand-logo 存在', sideLogoInfo !== null)
      check(
        '组2 首页 logo 图加载成功且可见（naturalWidth>0、28×28）',
        sideLogoInfo !== null && sideLogoInfo.nw > 0 && sideLogoInfo.ow === 28 && sideLogoInfo.oh === 28,
        JSON.stringify(sideLogoInfo),
      )
      const iconStatus = await fetchOk(`${baseSide}/oaspress/favicon.svg`)
      check('组2 <link rel="icon"> 目标请求 200（/oaspress/favicon.svg）', iconStatus.status === 200, `status=${iconStatus.status}`)

      // SPA 往返：真鼠标点击侧栏内链 → A 页 → 点击回首页 → goBack，logo 不丢（syncShell 覆盖子节点回归）
      await page.evaluate(() => { (window as unknown as Record<string, string>).__logoSpaMark = 'kept' })
      await page.click('#docs-nav-desktop a[href="/oaspress/guide/a"]')
      await page.waitForFunction(() => location.pathname === '/oaspress/guide/a', null, { timeout: 15000 })
      await page.waitForFunction(() => document.querySelector('main')?.textContent?.includes('A_MARK'), null, { timeout: 15000 })
      check('组2 真鼠标点击侧栏 → SPA 落到 /oaspress/guide/a', new URL(page.url()).pathname === '/oaspress/guide/a')
      const logoOnA = await page.evaluate(() => {
        const img = document.querySelector('.docs-brand img.docs-brand-logo')
        return img ? { src: img.getAttribute('src'), nw: (img as HTMLImageElement).naturalWidth } : null
      })
      check('组2 换页后品牌 logo img 仍在（syncShell 未抹掉子节点）', logoOnA !== null, JSON.stringify(logoOnA))
      check('组2 换页后 logo src 不变（/oaspress/logo.svg）', logoOnA?.src === '/oaspress/logo.svg', logoOnA?.src ?? '')
      check('组2 换页后 logo 图仍加载（naturalWidth>0）', (logoOnA?.nw ?? 0) > 0)
      check('组2 SPA 换页未整页刷新（window 标记存活）', (await page.evaluate(() => (window as unknown as Record<string, string>).__logoSpaMark)) === 'kept')

      await page.click('#docs-nav-desktop a[href="/oaspress/"]')
      await page.waitForFunction(() => location.pathname === '/oaspress/' && document.querySelector('main')?.textContent?.includes('HOME_MARK'), null, { timeout: 15000 })
      const logoBackHome = await page.evaluate(() => {
        const img = document.querySelector('.docs-brand img.docs-brand-logo')
        return img ? { src: img.getAttribute('src'), nw: (img as HTMLImageElement).naturalWidth } : null
      })
      check('组2 点击回首页成功且 logo 仍在', logoBackHome !== null && logoBackHome.src === '/oaspress/logo.svg' && logoBackHome.nw > 0, JSON.stringify(logoBackHome))

      await page.goBack()
      await page.waitForFunction(() => location.pathname === '/oaspress/guide/a' && document.querySelector('main')?.textContent?.includes('A_MARK'), null, { timeout: 15000 })
      const logoAfterBack = await page.evaluate(() => {
        const img = document.querySelector('.docs-brand img.docs-brand-logo')
        return img ? { src: img.getAttribute('src'), nw: (img as HTMLImageElement).naturalWidth } : null
      })
      check('组2 goBack() 后 logo 仍在（popstate 路径同样不丢）', logoAfterBack !== null && logoAfterBack.src === '/oaspress/logo.svg' && logoAfterBack.nw > 0, JSON.stringify(logoAfterBack))

      // axe light / dark（A 页）
      await page.waitForTimeout(600)
      const axeSideLight = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze()
      check('组2 axe light 0 violation', axeSideLight.violations.length === 0, JSON.stringify(axeSideLight.violations.map((v) => ({ id: v.id, n: v.nodes.length }))))
      await page.evaluate(() => document.documentElement.classList.add('dark'))
      await page.waitForTimeout(400)
      const axeSideDark = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze()
      check('组2 axe dark 0 violation', axeSideDark.violations.length === 0, JSON.stringify(axeSideDark.violations.map((v) => ({ id: v.id, n: v.nodes.length }))))

      // 截图归档：亮色展开图 + 暗色图
      fs.mkdirSync(SHOTS_DIR, { recursive: true })
      const shotLight = path.join(SHOTS_DIR, 'logo-sidebar-light.png')
      const shotDark = path.join(SHOTS_DIR, 'logo-sidebar-dark.png')
      await page.screenshot({ path: shotDark, fullPage: false })
      await page.evaluate(() => document.documentElement.classList.remove('dark'))
      await page.waitForTimeout(400)
      await page.goto(`${baseSide}/oaspress/`, { waitUntil: 'networkidle' })
      await page.waitForTimeout(300)
      await page.screenshot({ path: shotLight, fullPage: false })
      check('组2 截图已归档（亮色展开图 + 暗色图）', fs.existsSync(shotLight) && fs.existsSync(shotDark))

      check('组2 全程 console 0 error/warning', consoleIssues.length === 0, consoleIssues.slice(0, 3).join(' | '))
      check('组2 全程 pageerror 0', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '))
      await page.close()

      /* ── 断言组 3：topbar 骨架 + logo（无 base） ─────────────────────────── */
      const buildTopLogo = runCli(topSite.configPath, ['build'])
      check('组3 topbar + logo：build exit 0', buildTopLogo.status === 0, buildTopLogo.output.slice(-400))
      const topHome = readDist(topSite.dist, 'index.html')
      const topbar = topbarBlock(topHome)
      check('组3 产物 app-bar 块含 <span slot="title" 富标题插槽', topbar !== null && topbar.includes('<span slot="title"'))
      check('组3 富标题内 img src="/logo.svg"（无 base 原样输出）', topbar !== null && topbar.includes('src="/logo.svg"'))
      check('组3 heading 属性保留（heading="top-logo"）', topbar !== null && topbar.includes('heading="top-logo"'))
      check(
        '组3 富标题结构完整（docs-topbar-title-slot > docs-topbar-brand > img + docs-brand-text）',
        topbar !== null && topbar.includes('class="docs-topbar-title-slot"') && topbar.includes('class="docs-topbar-brand"') && topbar.includes('class="docs-brand-text"'),
        topbar?.slice(0, 200) ?? '',
      )
      check('组3 顶栏骨架导航区不重复插 logo（app-bar 块内 docs-brand-logo img 恰 1 个）', topbar !== null && (topbar.match(/docs-brand-logo/g) ?? []).length === 1)

      const portTop = await findFreePort()
      const previewTop = startLongCli(topSite.configPath, ['preview', '--port', String(portTop)])
      const baseTop = `http://127.0.0.1:${portTop}`
      await waitUntil(async () => (await fetchOk(`${baseTop}/`)).status === 200, { timeoutMs: 30000, label: 'top preview ready' })

      const pageTop = await ctx.newPage()
      const consoleIssuesTop: string[] = []
      const pageErrorsTop: string[] = []
      pageTop.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') consoleIssuesTop.push(`${m.type()}: ${m.text()}`) })
      pageTop.on('pageerror', (e) => pageErrorsTop.push(e.message))

      await pageTop.goto(`${baseTop}/`, { waitUntil: 'networkidle' })
      const topLogoInfo = await pageTop.evaluate(() => {
        const img = document.querySelector('.docs-topbar img.docs-brand-logo')
        if (!img) return null
        return { src: img.getAttribute('src'), nw: (img as HTMLImageElement).naturalWidth, ow: (img as HTMLElement).offsetWidth, oh: (img as HTMLElement).offsetHeight }
      })
      check('组3 首页富标题内 logo img 存在', topLogoInfo !== null)
      check(
        '组3 首页 logo 图加载成功且可见（naturalWidth>0、28×28）',
        topLogoInfo !== null && topLogoInfo.nw > 0 && topLogoInfo.ow === 28 && topLogoInfo.oh === 28,
        JSON.stringify(topLogoInfo),
      )
      const titleHidden = await pageTop.evaluate(() => {
        const bar = document.querySelector('.docs-topbar') as (HTMLElement & { shadowRoot: ShadowRoot | null }) | null
        const title = bar?.shadowRoot?.querySelector('[part="title"]')
        if (!title) return null
        return { hidden: (title as HTMLElement).hidden, rect: (title as HTMLElement).getBoundingClientRect().width + 'x' + (title as HTMLElement).getBoundingClientRect().height }
      })
      check(
        '组3 shadow [part="title"] 隐藏（slot 有内容时 heading 文字 part 不显示）',
        titleHidden !== null && titleHidden.hidden === true,
        JSON.stringify(titleHidden),
      )
      const titleCountHome = await visibleTitleCounter(pageTop, 'top-logo')
      check('组3 首页用户可见的站点标题文本恰 1 份（light+shadow 合并统计）', titleCountHome.count === 1, `count=${titleCountHome.count} rows=${JSON.stringify(titleCountHome.rows)}`)

      // SPA 往返：真鼠标点击导航内链 → A 页 → 回首页，插槽 logo 与标题份数不变
      await pageTop.evaluate(() => { (window as unknown as Record<string, string>).__topSpaMark = 'kept' })
      await pageTop.click('a.docs-nav-link[href="/guide/a"]')
      await pageTop.waitForFunction(() => location.pathname === '/guide/a', null, { timeout: 15000 })
      await pageTop.waitForFunction(() => document.querySelector('main')?.textContent?.includes('A_MARK'), null, { timeout: 15000 })
      check('组3 真鼠标点击导航 → SPA 落到 /guide/a', new URL(pageTop.url()).pathname === '/guide/a')
      const topLogoOnA = await pageTop.evaluate(() => {
        const img = document.querySelector('.docs-topbar img.docs-brand-logo')
        return img ? { src: img.getAttribute('src'), nw: (img as HTMLImageElement).naturalWidth } : null
      })
      check('组3 换页后插槽内 logo img 仍在（replaceChildren 随新文档替换）', topLogoOnA !== null && topLogoOnA.src === '/logo.svg' && topLogoOnA.nw > 0, JSON.stringify(topLogoOnA))
      const titleCountA = await visibleTitleCounter(pageTop, 'top-logo')
      check('组3 换页后可见标题仍恰 1 份', titleCountA.count === 1, `count=${titleCountA.count} rows=${JSON.stringify(titleCountA.rows)}`)
      check('组3 SPA 换页未整页刷新（window 标记存活）', (await pageTop.evaluate(() => (window as unknown as Record<string, string>).__topSpaMark)) === 'kept')

      await pageTop.click('a.docs-nav-link[href="/"]')
      await pageTop.waitForFunction(() => location.pathname === '/' && document.querySelector('main')?.textContent?.includes('HOME_MARK'), null, { timeout: 15000 })
      const topLogoBack = await pageTop.evaluate(() => {
        const img = document.querySelector('.docs-topbar img.docs-brand-logo')
        return img ? { src: img.getAttribute('src'), nw: (img as HTMLImageElement).naturalWidth } : null
      })
      const titleCountBack = await visibleTitleCounter(pageTop, 'top-logo')
      check('组3 点击回首页成功且插槽 logo 仍在', topLogoBack !== null && topLogoBack.src === '/logo.svg' && topLogoBack.nw > 0, JSON.stringify(topLogoBack))
      check('组3 回首页后可见标题仍恰 1 份', titleCountBack.count === 1, `count=${titleCountBack.count} rows=${JSON.stringify(titleCountBack.rows)}`)

      const shotTop = path.join(SHOTS_DIR, 'logo-topbar-light.png')
      await pageTop.waitForTimeout(400)
      await pageTop.screenshot({ path: shotTop, fullPage: false })
      check('组3 截图已归档（topbar 骨架 logo 图）', fs.existsSync(shotTop))

      const axeTopLight = await new AxeBuilder({ page: pageTop }).withTags(AXE_TAGS).analyze()
      check('组3 axe light 0 violation', axeTopLight.violations.length === 0, JSON.stringify(axeTopLight.violations.map((v) => ({ id: v.id, n: v.nodes.length }))))
      await pageTop.evaluate(() => document.documentElement.classList.add('dark'))
      await pageTop.waitForTimeout(400)
      const axeTopDark = await new AxeBuilder({ page: pageTop }).withTags(AXE_TAGS).analyze()
      check('组3 axe dark 0 violation', axeTopDark.violations.length === 0, JSON.stringify(axeTopDark.violations.map((v) => ({ id: v.id, n: v.nodes.length }))))

      check('组3 全程 console 0 error/warning', consoleIssuesTop.length === 0, consoleIssuesTop.slice(0, 3).join(' | '))
      check('组3 全程 pageerror 0', pageErrorsTop.length === 0, pageErrorsTop.slice(0, 3).join(' | '))
      await pageTop.close()
      await ctx.close()

      /* ── 断言组 4：仓库静态资源 ──────────────────────────────────────────── */
      const repoFavicon = fs.readFileSync(path.join(ROOT, 'docs', 'public', 'favicon.svg'), 'utf8')
      const repoLogo = fs.readFileSync(path.join(ROOT, 'docs', 'public', 'logo.svg'), 'utf8')
      check('组4 docs/public/favicon.svg 与 logo.svg 内容一致', repoFavicon === repoLogo)
      check('组4 品牌图标含渐变起点 #508cff（大小写不敏感）', /#508cff/i.test(repoLogo))
      check('组4 品牌图标含渐变终点 #7c5cff（大小写不敏感）', /#7c5cff/i.test(repoLogo))
      const cname = fs.readFileSync(path.join(ROOT, 'docs', 'public', 'CNAME'), 'utf8')
      check("组4 docs/public/CNAME trim() === 'oaspress.dev'", cname.trim() === 'oaspress.dev', JSON.stringify(cname))
      check('组4 CNAME 单行无回车符（LF 结尾、无 BOM）', !cname.includes('\r') && !cname.trim().includes('\n') && cname.charCodeAt(0) !== 0xfeff)
      const ogJpg = fs.readFileSync(path.join(ROOT, 'docs', 'public', 'og-image.jpg'))
      check('组4 og-image.jpg 为 JPEG（SOI 魔数 FFD8）', ogJpg.length > 4 && ogJpg[0] === 0xff && ogJpg[1] === 0xd8)
      // JPEG 尺寸解析：扫描 SOF0-SOF15 标记段（大端 uint16 高/宽）； og 图为 1200×630
      const jpegSize = (buf: Buffer): { w: number; h: number } | null => {
        for (let i = 2; i + 9 < buf.length; i++) {
          if (buf[i] !== 0xff) continue
          const marker = buf[i + 1]!
          if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
            return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) }
          }
        }
        return null
      }
      const ogSize = jpegSize(ogJpg)
      check('组4 og-image.jpg 宽 1200', ogSize?.w === 1200, JSON.stringify(ogSize))
      check('组4 og-image.jpg 高 630', ogSize?.h === 630, JSON.stringify(ogSize))
      const exampleConfig = fs.readFileSync(path.join(ROOT, 'docs', 'oaspress.config.ts'), 'utf8')
      check("组4 示例站配置含 logo: '/logo.svg'（dogfood 开启）", exampleConfig.includes("logo: '/logo.svg'"))
    } finally {
      try { if (browser) await browser.close() } catch {}
      for (const child of spawned.reverse()) killTree(child)
      // 先逐站点摘除 node_modules junction，再删 TMP（不伤共享依赖本体）
      for (const name of ['no-logo-side', 'no-logo-top', 'side-logo', 'top-logo']) {
        try { fs.unlinkSync(path.join(TMP, name, 'node_modules')) } catch {}
      }
      try { fs.rmSync(TMP, { recursive: true, force: true }) } catch {}
      await sleep(300)
      // 收尾核验：junction 已摘除、TMP 已删净、共享依赖完好
      const tmpGone = !fs.existsSync(TMP)
      const sharedOk = fs.existsSync(path.join(ROOT, 'docs', 'node_modules', '@oas-ui', 'theme'))
      console.log(`[brand-logo-test] 清场核验：TMP 已删=${tmpGone} 共享依赖完好=${sharedOk} 后台任务已清零（${spawned.length} 个 spawn 全部终止；5175/4180 运行中进程未触碰）`)
      if (!tmpGone || !sharedOk) cleanupOk = false
    }

    // 清场核验裁决（finally 之后：不吞原始异常）
    if (!cleanupOk) throw new Error('[brand-logo-test] 清场核验失败：TMP 未删净或共享依赖受损')
  })
})
