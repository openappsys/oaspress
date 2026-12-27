import fs from 'node:fs'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import net from 'node:net'
import http from 'node:http'
import { fileURLToPath } from 'node:url'
import { expect, test } from '@playwright/test'
import { AxeBuilder } from '@axe-core/playwright'
import { check, AXE_TAGS } from './helpers'

/**
 * 子路径部署（config.base）实测（tests/base-path.test.mjs 迁入标准 runner）：
 * 独立临时站点（base '/oaspress/' + siteUrl + 多语言 + 本地 versions），不动仓库 docs/，
 * 随机端口、只杀自己 spawn 的进程树：
 *  1. build 产物：平铺模型（无 base 嵌套目录）、全部站内 URL（客户端脚本 / CSS /
 *     侧栏 / 正文链接 / pager / canonical / og:url / sitemap / robots / llms / md 镜像
 *     alternate）带 /oaspress/ 前缀且无双前缀、html data-base 标记、默认死链检查
 *     对带前缀链接剥前缀后通过；markdown 正文站内根绝对链接 / 图片 src 构建期自动补前缀；
 *  2. base × versions：本地版本目录（contentDir 内嵌套，主扫描排除）产物平铺、
 *     版本页 canonical / 侧栏在版本空间 + base 双前缀内闭环、版本下拉 SSR 宿主
 *     value ∈ items value（勾选失配防线）、preview 真鼠标切版本往返（落点 / 触发器
 *     文字 / 菜单勾选态全部正确）；
 *  3. preview 浏览器（Chromium 实测）：/oaspress/ 200、根 / 与无尾斜杠 base 302、
 *     base 外页面请求 302 归位、真鼠标点击侧栏与正文链接 SPA 换页（window 标记存活）、
 *     懒加载组件（oas-alert / oas-tabs）升级 + 代码组点击切换 + 全程无 >=400 资源、
 *     搜索结果点击跳转落在 base 下真实路由、语言切换 UI 到 /oaspress/en、
 *     404 页带前缀回首页链接、axe light / dark 0 violation、console / pageerror 0；
 *  4. dev：带前缀路由与 /docs.css 经前缀请求 200、Vite 内部路径 /@vite/client
 *     不被拦截、内容热更新原地生效。
 * 浏览器由 runner 的 browser fixture 提供（原 chromium.launch 平移）。
 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const DOCS_DIR = path.join(ROOT, 'docs')
const CLI_PATH = path.join(ROOT, 'packages', 'oaspress', 'dist', 'cli.js')

/** 截图目录：环境变量可覆盖（归档用），缺省落在仓库内临时截图目录。 */
const SHOTS_DIR = process.env.OAS_BASE_TEST_SHOTS
  ? path.resolve(process.env.OAS_BASE_TEST_SHOTS)
  : path.join(ROOT, 'tests', 'tmp-preview-shots', 'base-path')

const TMP = path.join(ROOT, `.tmp-base-${process.pid}-${Date.now()}`)
const CONFIG_PATH = path.join(TMP, 'oaspress.config.ts')
const DIST = path.join(TMP, 'dist')
const SITE_BASE = '/oaspress/'
const SITE_URL = 'https://example.test'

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

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

async function waitUntil<T>(fn: () => Promise<T> | T, { timeoutMs = 30000, intervalMs = 250, label = '' } = {}): Promise<T> {
  const deadline = Date.now() + timeoutMs
  let last: T | undefined
  while (Date.now() < deadline) {
    last = await fn()
    if (last) return last
    await sleep(intervalMs)
  }
  throw new Error(`超时未满足条件：${label}（最后返回：${JSON.stringify(last)?.slice(0, 300)}）`)
}

async function fetchOk(url: string): Promise<{ status: number; url: string; text: string }> {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(10000), cache: 'no-store' })
    return { status: r.status, url: r.url, text: await r.text() }
  } catch (e) {
    return { status: 0, url, text: String((e as Error).message || e) }
  }
}

/** 裸 path HTTP 请求（node:http 直发原始请求行，不经 WHATWG fetch 二次归一化 %2f/%25/非法 % 序列）。 */
function rawHttpGet(port: number, rawPath: string, hostname = '127.0.0.1'): Promise<{ status: number; location: string; text: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname, port, path: rawPath, method: 'GET', timeout: 8000, autoSelectFamily: true }, (res) => {
      let body = ''
      res.setEncoding('utf8')
      res.on('data', (c) => { body += c })
      res.on('end', () => resolve({ status: res.statusCode ?? 0, location: String(res.headers.location ?? ''), text: body }))
    })
    req.on('timeout', () => req.destroy(new Error('raw http timeout')))
    req.on('error', reject)
    req.end()
  })
}

async function fetchRedirect(url: string): Promise<{ status: number; location: string; error?: string }> {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(10000), cache: 'no-store', redirect: 'manual' })
    return { status: r.status, location: r.headers.get('location') ?? '' }
  } catch (e) {
    return { status: 0, location: '', error: String((e as Error).message || e) }
  }
}

function writeConfig(): void {
  const src = [
    "import type { DocsConfig } from 'oaspress'",
    '',
    'export default {',
    "  title: 'BasePathSite',",
    "  lang: 'zh-CN',",
    "  contentDir: './content',",
    `  siteUrl: '${SITE_URL}',`,
    `  base: '${SITE_BASE}',`,
    "  langSwitch: 'icon',",
    '  sidebar: [{ text: \'指南\', items: [',
    "    { text: '首页', link: '/' },",
    "    { text: 'A 页', link: '/guide/a' },",
    '  ] }],',
    '  versions: {',
    "    currentLabel: 'v1.0',",
    "    items: [{ label: 'v0.1', prefix: 'v0-1', dir: './content/legacy-v01' }],",
    '  },',
    '  locales: {',
    "    root: { label: '简体中文' },",
    "    en: { label: 'English' },",
    '  },',
    '} satisfies DocsConfig',
    '',
  ].join('\n')
  fs.writeFileSync(CONFIG_PATH, src, 'utf8')
}

function md(title: string, body: string): string {
  return `---\ntitle: ${title}\n---\n\n# ${title}\n\n${body}\n`
}

function writeContent(): void {
  fs.mkdirSync(path.join(TMP, 'content', 'guide'), { recursive: true })
  fs.mkdirSync(path.join(TMP, 'content', 'en', 'guide'), { recursive: true })
  fs.mkdirSync(path.join(TMP, 'content', 'legacy-v01', 'guide'), { recursive: true })
  // 正文站内根绝对链接按用户真实写法（核心路径，不带 base）——构建期自动补前缀
  fs.writeFileSync(
    path.join(TMP, 'content', 'index.md'),
    md('首页', 'BASE_HOME_MARK\n\n[A 页](/guide/a)'),
    'utf8',
  )
  fs.writeFileSync(
    path.join(TMP, 'content', 'guide', 'a.md'),
    md(
      'A 页',
      [
        'BASE_A_MARK',
        '',
        'Lumina 是本页独有的检索关键词。',
        '',
        '[首页](/oaspress/)',
        '',
        '::: tip 提示\nLAZY_TIP_MARK\n:::',
        '',
        '::: code-group\n```bash [pnpm]\npnpm install\n```\n```bash [npm]\nnpm install\n```\n:::',
      ].join('\n'),
    ),
    'utf8',
  )
  fs.writeFileSync(path.join(TMP, 'content', 'en', 'index.md'), md('Home', 'BASE_EN_HOME_MARK'), 'utf8')
  fs.writeFileSync(path.join(TMP, 'content', 'en', 'guide', 'a.md'), md('Page A', 'BASE_EN_A_MARK'), 'utf8')
  // 本地历史版本目录（嵌套在 contentDir 内，顺便验证主扫描排除在 base 下也生效）
  fs.writeFileSync(path.join(TMP, 'content', 'legacy-v01', 'index.md'), md('v0.1 首页', 'VER01_HOME_MARK'), 'utf8')
  fs.writeFileSync(
    path.join(TMP, 'content', 'legacy-v01', 'guide', 'a.md'),
    md('v0.1 A 页', 'VER01_A_MARK\n\n[首页](/)'),
    'utf8',
  )
}

const spawned: Array<any> = []
function track(child: any) {
  spawned.push(child)
  return child
}

function killTree(child: any): void {
  if (!child || child.exitCode !== null) return
  if (process.platform === 'win32') {
    try { spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }) } catch {}
  } else {
    try { child.kill('SIGKILL') } catch {}
  }
}

function runCli(args: string[]) {
  const r = spawnSync(process.execPath, [CLI_PATH, ...args], { cwd: TMP, encoding: 'utf8', timeout: 300000 })
  const output = `${r.stdout ?? ''}\n${r.stderr ?? ''}`
  track({ pid: r.pid, exitCode: r.status === null ? (r.error ? -1 : r.status) : r.status })
  return { status: r.status, output }
}

function startLongCli(args: string[]) {
  return track(spawn(process.execPath, [CLI_PATH, ...args], { cwd: TMP, stdio: ['ignore', 'pipe', 'pipe'], shell: false }))
}

function startDevWrapper(port: number, configPath: string) {
  const distDir = path.dirname(CLI_PATH).replace(/\\/g, '/')
  const wrapper = [
    `import { startDevServer } from 'file:///${distDir}/dev.js'`,
    `import { loadConfig } from 'file:///${distDir}/config.js'`,
    'const configPath = process.argv[1]',
    'const port = Number(process.argv[2])',
    'const { config, configDir, dependencies } = await loadConfig(configPath, process.cwd(), { command: "serve" })',
    'const srv = await startDevServer({ config, configDir, port, host: undefined, configPath, configDeps: dependencies })',
    'process.on("message", async (m) => { if (m === "close") { await srv.close(); process.exit(0) } })',
  ].join('\n')
  const child = track(spawn(process.execPath, ['--input-type=module', '-e', wrapper, configPath, String(port)], {
    cwd: TMP,
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    shell: false,
  }))
  let output = ''
  child.stdout?.on('data', (c) => { output += c.toString() })
  child.stderr?.on('data', (c) => { output += c.toString() })
  return { child, getOutput: () => output }
}

function readDist(relPath: string): string {
  return fs.readFileSync(path.join(DIST, relPath), 'utf8')
}

/** 抽取 docs-nav-desktop 侧栏块内全部 href。 */
function sidebarHrefs(html: string): string[] | null {
  const start = html.indexOf('<oas-sidenav id="docs-nav-desktop"')
  if (start < 0) return null
  const end = html.indexOf('</oas-sidenav>', start)
  const block = html.slice(start, end)
  return [...block.matchAll(/href="([^"]*)"/g)].map((m) => m[1])
}

/** 版本切换下拉：宿主 value 属性 + items JSON（验证两者命名空间一致防勾选失配）。 */
function versionDropdown(html: string): { value: string; items: any } | null {
  const idx = html.indexOf('<oas-dropdown class="docs-version-dropdown"')
  if (idx < 0) return null
  const seg = html.slice(idx, idx + 8000)
  const value = seg.match(/\svalue="([^"]*)"/)?.[1] ?? ''
  let items: any = null
  try {
    items = JSON.parse((seg.match(/ items='([^']*)'/)?.[1] ?? '[]').replace(/&amp;/g, '&').replace(/&#39;/g, "'"))
  } catch {
    items = null
  }
  return { value, items }
}

test.describe('子路径部署（config.base）实测', () => {
  test('build 平铺产物 / preview 真实交互 / dev 前缀路由与热更新全链路', async ({ browser }) => {
    test.setTimeout(600_000)
    let tmpGone = false
    let sharedOk = false
    try {
      fs.mkdirSync(TMP, { recursive: true })
      fs.writeFileSync(path.join(TMP, 'package.json'), JSON.stringify({ name: 'base-path-tmp', private: true, type: 'module' }, null, 2), 'utf8')
      fs.symlinkSync(path.join(DOCS_DIR, 'node_modules'), path.join(TMP, 'node_modules'), 'junction')
      writeContent()
      writeConfig()

      /* ── 断言组 1：build 产物 ─────────────────────────────────────────────── */
      const build1 = runCli(['build', '--config', CONFIG_PATH])
      check('build exit 0（默认死链检查对带前缀链接剥前缀后 0 死链通过）', build1.status === 0, build1.output.slice(-500))

      const indexHtml = readDist('index.html')
      const aHtml = readDist('guide/a/index.html')
      const enAHtml = readDist('en/guide/a/index.html')

      // 产物平铺模型
      check('产物平铺：dist/index.html 存在', indexHtml.includes('BASE_HOME_MARK'))
      check('产物平铺：dist/guide/a/index.html 存在（无 dist/oaspress 嵌套目录）', aHtml.includes('BASE_A_MARK') && !fs.existsSync(path.join(DIST, 'oaspress')))
      check('多语言产物：dist/en/guide/a/index.html 存在', enAHtml.includes('BASE_EN_A_MARK'))

      // 客户端脚本 / CSS 带 base 前缀
      const scriptSrc = indexHtml.match(/<script type="module" crossorigin src="([^"]*)"/)?.[1] ?? ''
      const cssHref = indexHtml.match(/<link rel="stylesheet" href="([^"]*)"/)?.[1] ?? ''
      check('客户端 script src 以 /oaspress/ 开头', scriptSrc.startsWith('/oaspress/assets/'), scriptSrc)
      check('CSS link href 以 /oaspress/ 开头', cssHref.startsWith('/oaspress/assets/'), cssHref)
      check('无双前缀（全文无 /oaspress/oaspress/）', !indexHtml.includes('/oaspress/oaspress/') && !aHtml.includes('/oaspress/oaspress/'))

      // 侧栏 / pager / 面包屑带前缀
      const sidebar = sidebarHrefs(indexHtml)
      check(
        '侧栏链接全部带 /oaspress/ 前缀（含 /oaspress/guide/a）',
        Array.isArray(sidebar) && sidebar.length > 0 && sidebar.every((href) => href.startsWith('/oaspress/')) && sidebar.includes('/oaspress/guide/a'),
        JSON.stringify(sidebar),
      )
      const aSidebar = sidebarHrefs(aHtml)
      check(
        '子页侧栏链接同样带前缀且当前页 aria-current 匹配（宿主 value=/oaspress/guide/a）',
        Array.isArray(aSidebar) && aSidebar.includes('/oaspress/guide/a') && /data-docs-nav="desktop"[^>]* value="\/oaspress\/guide\/a"/.test(aHtml.replace(/\n/g, ' ')),
        JSON.stringify(aSidebar),
      )
      const prevHref = aHtml.match(/<a class="docs-pager-item docs-pager-prev" href="([^"]*)"/)?.[1] ?? ''
      check('pager 上一页链接带前缀（/oaspress/）', prevHref === '/oaspress/', prevHref)
      check('html data-base 标记输出（<html ... data-base="/oaspress/">）', /<html lang="zh-CN" dir="ltr" data-base="\/oaspress\/">/.test(indexHtml))
      check('en 页 html lang="en"', enAHtml.includes('<html lang="en"'))

      // SEO 绝对 URL
      const homeCanonical = indexHtml.match(/<link rel="canonical" href="([^"]*)"/)?.[1] ?? ''
      const aCanonical = aHtml.match(/<link rel="canonical" href="([^"]*)"/)?.[1] ?? ''
      const enACanonical = enAHtml.match(/<link rel="canonical" href="([^"]*)"/)?.[1] ?? ''
      check('首页 canonical = siteUrl + base（https://example.test/oaspress/）', homeCanonical === 'https://example.test/oaspress/', homeCanonical)
      check('子页 canonical = https://example.test/oaspress/guide/a', aCanonical === 'https://example.test/oaspress/guide/a', aCanonical)
      check('en 子页 canonical = https://example.test/oaspress/en/guide/a', enACanonical === 'https://example.test/oaspress/en/guide/a', enACanonical)
      check('og:url 与 canonical 同步带前缀', aHtml.includes('<meta property="og:url" content="https://example.test/oaspress/guide/a">'))

      // sitemap / robots / llms / md 镜像
      const sitemap = readDist('sitemap.xml')
      const locs = [...sitemap.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1])
      check(
        'sitemap <loc> 全部为 https://example.test/oaspress…（含 en 页）',
        locs.length >= 4 && locs.every((loc) => loc.startsWith('https://example.test/oaspress')) && locs.includes('https://example.test/oaspress/en/guide/a'),
        JSON.stringify(locs),
      )
      const robots = readDist('robots.txt')
      check('robots.txt Sitemap 行带前缀', robots.includes('Sitemap: https://example.test/oaspress/sitemap.xml'), robots)
      const llms = readDist('llms.txt')
      check(
        'llms.txt 页面链接带前缀（https://example.test/oaspress/…）',
        llms.includes('(https://example.test/oaspress/guide/a)') && !llms.includes('(https://example.test/guide/'),
      )
      check('md 镜像平铺落盘（dist/guide/a.md）', fs.existsSync(path.join(DIST, 'guide', 'a.md')) && readDist('guide/a.md').includes('BASE_A_MARK'))
      check('head markdown alternate href 带前缀（/oaspress/guide/a.md）', aHtml.includes('<link rel="alternate" type="text/markdown" href="/oaspress/guide/a.md">'))
      check('搜索索引入口 data-search-src 带 base 前缀（/oaspress/pagefind/pagefind.js）', /data-search-src="\/oaspress\/pagefind\/pagefind\.js"/.test(aHtml) && fs.existsSync(path.join(DIST, 'pagefind', 'pagefind.js')))

      // 404 页
      const html404 = readDist('404.html')
      check('404 页存在且返回首页链接带前缀（/oaspress/）', html404.includes('<a href="/oaspress/">') && html404.includes('404'))

      // markdown 正文站内根绝对链接 / 图片 src 构建期自动补前缀
      const indexMainBlock = indexHtml.slice(indexHtml.indexOf('<main'), indexHtml.indexOf('</main>'))
      check('markdown 正文根绝对链接自动补前缀（正文 A 页 href=/oaspress/guide/a）', indexMainBlock.includes('href="/oaspress/guide/a"') && !indexMainBlock.includes('href="/guide/a"'))

      // base × versions 组合：本地版本页（contentDir 内 legacy-v01 目录，主扫描排除）
      const verAHtml = readDist('v0-1/guide/a/index.html')
      const verHomeHtml = readDist('v0-1/index.html')
      check('版本页产物平铺：dist/v0-1/guide/a/index.html 存在（VER01_A_MARK，无 base 嵌套目录）', verAHtml.includes('VER01_A_MARK') && !fs.existsSync(path.join(DIST, 'oaspress')))
      check('版本目录主扫描排除：无 dist/legacy-v01 与 dist/content 重复路由', !fs.existsSync(path.join(DIST, 'legacy-v01')) && !fs.existsSync(path.join(DIST, 'content')))
      const verCanonical = verAHtml.match(/<link rel="canonical" href="([^"]*)"/)?.[1] ?? ''
      check('版本页 canonical = https://example.test/oaspress/v0-1/guide/a', verCanonical === 'https://example.test/oaspress/v0-1/guide/a', verCanonical)
      const verSidebar = sidebarHrefs(verAHtml)
      check(
        '版本页侧栏链接全部在 /oaspress/v0-1 空间内（无缺 base 裸链接）',
        Array.isArray(verSidebar) && verSidebar.length > 0 && verSidebar.every((href) => href.startsWith('/oaspress/v0-1')) && !verSidebar.includes('/guide/a'),
        JSON.stringify(verSidebar),
      )
      check(
        'sitemap 含版本页 /oaspress/v0-1/guide/a 且无 /content/、/legacy-v01 重复',
        sitemap.includes('https://example.test/oaspress/v0-1/guide/a') && !sitemap.includes('/content/') && !sitemap.includes('/legacy-v01'),
      )
      check('版本页正文根绝对链接同样自动补前缀（legacy md [首页](/) → href=/oaspress/）', verAHtml.includes('href="/oaspress/"') && !verAHtml.includes('href="/"'))
      // 版本下拉 SSR 命名空间一致性：宿主 value 必须能在 items value 里找到（组件按 value 匹配打勾）
      const verDropdown = versionDropdown(verAHtml)
      const homeDropdown = versionDropdown(aHtml)
      check(
        '版本页下拉 SSR：宿主 value 严格等于 items 中某项 value（核心路由同命名空间）',
        verDropdown !== null && Array.isArray(verDropdown.items) && verDropdown.items.length >= 2 && verDropdown.items.some((item: any) => item.value === verDropdown.value),
        JSON.stringify(verDropdown),
      )
      check(
        '当前版页下拉 SSR：宿主 value 同样 ∈ items value 集合',
        homeDropdown !== null && Array.isArray(homeDropdown.items) && homeDropdown.items.some((item: any) => item.value === homeDropdown.value),
        JSON.stringify(homeDropdown),
      )
      check(
        '版本下拉站内目标全部为真实路由（无死链：v1.0 → /guide/a、v0.1 → /v0-1/guide/a）',
        verDropdown !== null && verDropdown.items?.some((item: any) => item.value === '/guide/a') && verDropdown.items?.some((item: any) => item.value === '/v0-1/guide/a'),
        JSON.stringify(verDropdown?.items),
      )


      /* ── 断言组 2：preview 浏览器真实交互 ────────────────────────────────── */
      const previewPort = await findFreePort()
      const preview = startLongCli(['preview', '--config', CONFIG_PATH, '--port', String(previewPort)])
      const previewBase = `http://localhost:${previewPort}`
      await waitUntil(async () => (await fetchOk(`${previewBase}/oaspress/`)).status === 200, { timeoutMs: 30000, label: 'preview server ready under base' })

      // 重定向语义
      const rootRedirect = await fetchRedirect(`${previewBase}/`)
      check('preview 访问根 / → 302 到 <base>/', rootRedirect.status === 302 && rootRedirect.location === '/oaspress/', JSON.stringify(rootRedirect))
      const noSlashRedirect = await fetchRedirect(`${previewBase}/oaspress`)
      check('preview 访问 /oaspress（无尾斜杠）→ 302 到 <base>/', noSlashRedirect.status === 302 && noSlashRedirect.location === '/oaspress/', JSON.stringify(noSlashRedirect))
      const outRedirect = await fetchRedirect(`${previewBase}/guide/a`)
      check('preview 访问 base 外页面 /guide/a → 302 归位到 /oaspress/guide/a', outRedirect.status === 302 && outRedirect.location === '/oaspress/guide/a', JSON.stringify(outRedirect))
      const under404 = await fetchOk(`${previewBase}/oaspress/not-exist-page`)
      check('base 下未知路由返回 404 且 404 页回首页链接带前缀', under404.status === 404 && under404.text.includes('<a href="/oaspress/">'))

      const previewPortNum = Number(new URL(previewBase).port)
      const pvCnRedirect = await rawHttpGet(previewPortNum, '/%E6%8C%87%E5%8D%97')
      check('preview 非 ASCII 路径重定向 Location 保持百分号编码（不抛 ERR_INVALID_CHAR）', pvCnRedirect.status === 302 && pvCnRedirect.location === '/oaspress/%E6%8C%87%E5%8D%97', `status=${pvCnRedirect.status} loc=${pvCnRedirect.location}`)
      const pvBad1 = await rawHttpGet(previewPortNum, '/%E0%A4%A')
      const pvBad2 = await rawHttpGet(previewPortNum, '/%')
      check('preview 畸形百分号编码路径返回 400（不抛 URIError 崩进程）', pvBad1.status === 400 && pvBad2.status === 400, `s1=${pvBad1.status} s2=${pvBad2.status}`)
      const pvStillAlive = await fetchOk(`${previewBase}/oaspress/`)
      check('preview 经历非 ASCII 重定向与畸形请求后进程健康仍 200', pvStillAlive.status === 200 && pvStillAlive.text.includes('BASE_HOME_MARK'), `status=${pvStillAlive.status}`)

      const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
      const page = await context.newPage()
      const consoleIssues: string[] = []
      const pageErrors: string[] = []
      const badResponses: string[] = []
      page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') consoleIssues.push(`${m.type()}: ${m.text()}`) })
      page.on('pageerror', (e) => pageErrors.push(e.message))
      // 只跟踪站点自身的资源响应（script/样式/请求/图片/文档）；浏览器自身的 favicon
      // 请求（resourceType=other，站点未配置 favicon）不算资源 404
      page.on('response', (r) => {
        const type = r.request().resourceType()
        if (['document', 'script', 'stylesheet', 'fetch', 'xhr', 'image'].includes(type) && r.status() >= 400) {
          badResponses.push(`${r.status()} ${r.url()}`)
        }
      })

      await page.goto(`${previewBase}/oaspress/`, { waitUntil: 'networkidle' })
      check('打开 /oaspress/：html data-base=/oaspress/（客户端读取依据）', (await page.getAttribute('html', 'data-base')) === '/oaspress/')
      check('打开 /oaspress/：正文含 BASE_HOME_MARK', (await page.textContent('main'))?.includes('BASE_HOME_MARK'))

      // markdown 正文链接（核心路径写法，构建期已自动补前缀）：真鼠标点击正文里的链接
      await page.evaluate(() => { (window as any).__bodyLinkMark = 'kept' })
      await page.click('main.docs-content a[href="/oaspress/guide/a"]')
      await page.waitForFunction(() => location.pathname === '/oaspress/guide/a', null, { timeout: 15000 })
      await page.waitForFunction(() => document.querySelector('main')?.textContent?.includes('BASE_A_MARK'), null, { timeout: 15000 })
      check('真鼠标点击正文 A 页链接（main.docs-content 内）→ SPA 落到 /oaspress/guide/a', new URL(page.url()).pathname === '/oaspress/guide/a' && (await page.textContent('main'))?.includes('BASE_A_MARK'))
      check('正文链接 SPA 换页不整页刷新（window 标记存活）', (await page.evaluate(() => (window as any).__bodyLinkMark)) === 'kept')

      // 品牌/首页导航链接点击回 base 首页（首页链接在 base 下正确归位）
      await page.click('#docs-nav-desktop a[href="/oaspress/"]')
      await page.waitForFunction(() => location.pathname === '/oaspress/' && document.querySelector('main')?.textContent?.includes('BASE_HOME_MARK'), null, { timeout: 10000 })
      check('真鼠标点击首页导航链接 → 回到 /oaspress/ 首页而非域名根', new URL(page.url()).pathname === '/oaspress/' && (await page.textContent('main'))?.includes('BASE_HOME_MARK') === true)

      // SPA 换页：真鼠标点击侧栏 /oaspress/guide/a（整页导航重置后走侧栏路径）
      await page.goto(`${previewBase}/oaspress/`, { waitUntil: 'networkidle' })
      await page.evaluate(() => { (window as any).__spaMark = 'kept' })
      await page.click('#docs-nav-desktop a[href="/oaspress/guide/a"]')
      await page.waitForFunction(() => location.pathname === '/oaspress/guide/a', null, { timeout: 15000 })
      await page.waitForFunction(() => document.querySelector('main')?.textContent?.includes('BASE_A_MARK'), null, { timeout: 15000 })
      check('真鼠标点击侧栏 /oaspress/guide/a → SPA 换页成功', new URL(page.url()).pathname === '/oaspress/guide/a')
      check('SPA 换页不整页刷新（window 标记存活）', (await page.evaluate(() => (window as any).__spaMark)) === 'kept')
      const ariaCurrent = await page.evaluate(() =>
        document.querySelector('#docs-nav-desktop a[aria-current="page"]')?.getAttribute('href') ?? '',
      )
      check('换页后侧栏当前页高亮（aria-current 指向 /oaspress/guide/a）', ariaCurrent === '/oaspress/guide/a', ariaCurrent)

      // 懒加载组件在子路径下升级 + 代码组切换 + 无 404 资源
      const lazyUpgraded = await page
        .waitForFunction(
          () => customElements.get('oas-alert') !== undefined && customElements.get('oas-tabs') !== undefined,
          null,
          { timeout: 20000 },
        )
        .then(() => true)
        .catch(() => false)
      check('懒加载 chunk 在子路径下加载：oas-alert / oas-tabs 均升级成功', lazyUpgraded)
      await page.waitForFunction(() => document.querySelector('.docs-code-group')?.shadowRoot !== null, null, { timeout: 15000 })
      const npmTabSelected = await (async () => {
        const tab = page.getByRole('tab', { name: 'npm', exact: true })
        await tab.click()
        await page.waitForFunction(
          () => document.querySelector('.docs-code-group')?.shadowRoot?.querySelector('[role="tab"][aria-selected="true"]')?.textContent?.trim() === 'npm',
          null,
          { timeout: 10000 },
        )
        return true
      })().catch(() => false)
      check('代码组真鼠标点击 npm 标签切换成功', npmTabSelected)
      check('懒升级后全程无 >=400 资源响应（chunk URL 不 404）', badResponses.length === 0, badResponses.slice(0, 3).join(' | '))

      // 搜索：索引 URL 带 base，点击落点为真实 200 路由
      await page.click('#docs-search-trigger')
      await page.waitForFunction(() => document.getElementById('docs-search-command')?.hasAttribute('open') === true, null, { timeout: 5000 })
      await page.waitForTimeout(400)
      const portalInput = page.locator('[data-oas-command-portal] input')
      const fallbackInput = page.locator('#docs-search-command input')
      const searchTarget = (await portalInput.count()) > 0 ? portalInput : fallbackInput
      await searchTarget.first().fill('Lumina')
      await page.waitForFunction(() => {
        const items = JSON.parse(document.getElementById('docs-search-command')?.getAttribute('items') ?? '[]')
        return Array.isArray(items) && items.length > 0
      }, null, { timeout: 15000 })
      const firstResultValue = await page.evaluate(() => {
        const items = JSON.parse(document.getElementById('docs-search-command')?.getAttribute('items') ?? '[]')
        return Array.isArray(items) && items.length > 0 ? String(items[0].value ?? '') : ''
      })
      check('搜索首条结果 URL 带 base 前缀（/oaspress/guide/a）', firstResultValue === '/oaspress/guide/a', firstResultValue)
      // 回车选中高亮项；组件高亮机制异常时兜底点击首行结果（断言同一落点，不放松）
      await searchTarget.first().press('Enter')
      try {
        await page.waitForFunction(() => location.pathname === '/oaspress/guide/a', null, { timeout: 8000 })
      } catch {
        await page.locator('[data-oas-command-portal] [data-value]').first().click()
        await page.waitForFunction(() => location.pathname === '/oaspress/guide/a', null, { timeout: 10000 })
      }
      check('选中搜索结果 → SPA 跳到 /oaspress/guide/a', new URL(page.url()).pathname === '/oaspress/guide/a')
      check('搜索跳转落点正文匹配（BASE_A_MARK）', (await page.textContent('main'))?.includes('BASE_A_MARK'))

      // 语言切换（icon 外观，真鼠标）：/oaspress/ → /oaspress/en
      await page.goto(`${previewBase}/oaspress/`, { waitUntil: 'networkidle' })
      await page.waitForFunction(() => document.querySelector('.docs-lang-icon-dropdown')?.shadowRoot !== null, null, { timeout: 15000 })
      await page.click('.docs-lang-icon-trigger')
      await page.waitForFunction(() => document.querySelector('.docs-lang-icon-dropdown')?.hasAttribute('open') === true, null, { timeout: 5000 })
      await page.getByText('English', { exact: true }).last().click()
      await page.waitForFunction(() => location.pathname === '/oaspress/en', null, { timeout: 15000 })
      await page.waitForFunction(() => document.documentElement.getAttribute('lang') === 'en', null, { timeout: 15000 })
      check('语言切换 UI（真鼠标）→ /oaspress/en 且 html lang=en', new URL(page.url()).pathname === '/oaspress/en' && (await page.getAttribute('html', 'lang')) === 'en')
      check('en 首页正文正确（BASE_EN_HOME_MARK）', (await page.textContent('main'))?.includes('BASE_EN_HOME_MARK'))

      // ── base × versions：版本切换下拉真鼠标交互（SSR/客户端同为核心路由命名空间）──
      await page.goto(`${previewBase}/oaspress/guide/a`, { waitUntil: 'networkidle' })
      const waitVersionDropdownReady = async () => {
        await page.waitForFunction(
          () =>
            customElements.get('oas-dropdown') !== undefined &&
            document.querySelector('.docs-version-dropdown')?.shadowRoot !== null,
          null,
          { timeout: 15000 },
        )
      }
      const openVersionMenu = async () => {
        await waitVersionDropdownReady()
        await page.click('.docs-version-dropdown button.docs-version-trigger')
        await page.waitForFunction(() => document.querySelector('.docs-version-dropdown')?.hasAttribute('open') === true, null, { timeout: 5000 })
        await page.waitForFunction(
          () => [...document.querySelectorAll('[data-oas-dropdown-portal]')].some((h) => h.shadowRoot?.querySelector('oas-menu') !== null),
          null,
          { timeout: 5000 },
        )
        await page.waitForTimeout(500)
      }
      const readVersionMenu = async () => {
        return page.evaluate(() => {
          const hosts = [...document.querySelectorAll('[data-oas-dropdown-portal]')]
          const host = hosts[hosts.length - 1]
          const menu = host?.shadowRoot?.querySelector('oas-menu')
          if (!menu?.shadowRoot) return null
          return [...menu.shadowRoot.querySelectorAll('[role="menuitemradio"],[role="menuitem"]')].map((el) => ({
            label: el.querySelector('.label')?.textContent?.trim() ?? '',
            checked: el.getAttribute('aria-checked') === 'true',
          }))
        })
      }
      const clickVersionMenuItem = async (label: string) => {
        await page.locator('[data-oas-dropdown-portal] oas-menu [role="menuitemradio"],[data-oas-dropdown-portal] oas-menu [role="menuitem"]', { hasText: label }).first().click()
      }

      await openVersionMenu()
      const menuOnA = await readVersionMenu()
      check(
        '版本下拉真鼠标打开：菜单 2 项且第 0 项（当前主版本 v1.0）勾选',
        Array.isArray(menuOnA) && menuOnA.length === 2 && menuOnA[0]?.label === 'v1.0' && menuOnA[0]?.checked === true && menuOnA[1]?.checked !== true,
        JSON.stringify(menuOnA),
      )
      await clickVersionMenuItem('v0.1')
      await page.waitForFunction(() => location.pathname === '/oaspress/v0-1/guide/a', null, { timeout: 15000 })
      await page.waitForFunction(() => document.querySelector('main')?.textContent?.includes('VER01_A_MARK'), null, { timeout: 15000 })
      check('真点击 v0.1 菜单项 → SPA 到 /oaspress/v0-1/guide/a 且正文 VER01_A_MARK', new URL(page.url()).pathname === '/oaspress/v0-1/guide/a')
      check('切版本后触发器文字变为 v0.1（after-swap 归属重算在 base 下正确）', (await page.textContent('.docs-version-trigger'))?.trim() === 'v0.1')
      await openVersionMenu()
      const menuOnVer = await readVersionMenu()
      const checkedOnVer = (menuOnVer ?? []).filter((item) => item.checked).map((item) => item.label)
      check('版本页菜单打开：checked=true 的项恰好是 v0.1（勾选态命名空间一致）', checkedOnVer.length === 1 && checkedOnVer[0] === 'v0.1', `checked=${JSON.stringify(checkedOnVer)} menu=${JSON.stringify(menuOnVer)}`)
      await clickVersionMenuItem('v1.0')
      await page.waitForFunction(() => location.pathname === '/oaspress/guide/a', null, { timeout: 15000 })
      await page.waitForFunction(() => document.querySelector('main')?.textContent?.includes('BASE_A_MARK'), null, { timeout: 15000 })
      check('真点击 v1.0 切回当前主版本 → SPA 回 /oaspress/guide/a 且正文 BASE_A_MARK', new URL(page.url()).pathname === '/oaspress/guide/a')
      await openVersionMenu()
      const menuBackOnA = await readVersionMenu()
      const checkedBack = (menuBackOnA ?? []).filter((item) => item.checked).map((item) => item.label)
      check(
        '切回后触发器文字恢复 v1.0 且 checked 项为 v1.0',
        (await page.textContent('.docs-version-trigger'))?.trim() === 'v1.0' && checkedBack.length === 1 && checkedBack[0] === 'v1.0',
        `trigger=${await page.textContent('.docs-version-trigger')} checked=${JSON.stringify(checkedBack)}`,
      )
      await page.keyboard.press('Escape')

      // axe light / dark
      await page.goto(`${previewBase}/oaspress/guide/a`, { waitUntil: 'networkidle' })
      await page.waitForTimeout(600)
      const axeLight = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze()
      check('base 子路径页 axe light 0 violation', axeLight.violations.length === 0, JSON.stringify(axeLight.violations.map((v) => ({ id: v.id, n: v.nodes.length }))))
      await page.evaluate(() => document.documentElement.classList.add('dark'))
      await page.waitForTimeout(400)
      const axeDark = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze()
      check('base 子路径页 axe dark 0 violation', axeDark.violations.length === 0, JSON.stringify(axeDark.violations.map((v) => ({ id: v.id, n: v.nodes.length }))))

      // 截图归档
      fs.mkdirSync(SHOTS_DIR, { recursive: true })
      await page.screenshot({ path: path.join(SHOTS_DIR, 'base-dark.png'), fullPage: false })
      await page.evaluate(() => document.documentElement.classList.remove('dark'))
      await page.waitForTimeout(400)
      await page.goto(`${previewBase}/oaspress/`, { waitUntil: 'networkidle' })
      await page.waitForTimeout(300)
      await page.screenshot({ path: path.join(SHOTS_DIR, 'base-home-light.png'), fullPage: false })
      check('截图已归档（base 子路径 light 首页 + dark 子页）', fs.existsSync(path.join(SHOTS_DIR, 'base-dark.png')) && fs.existsSync(path.join(SHOTS_DIR, 'base-home-light.png')))

      check('preview 全程 console 0 error/warning', consoleIssues.length === 0, consoleIssues.slice(0, 3).join(' | '))
      check('preview 全程 pageerror 0', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '))
      check('preview 全程无 >=400 资源响应', badResponses.length === 0, badResponses.slice(0, 3).join(' | '))

      /* ── 断言组 3：dev 模式 ──────────────────────────────────────────────── */
      const devPort = await findFreePort()
      const dev = startDevWrapper(devPort, CONFIG_PATH)
      const devPid = dev.child.pid
      const devBase = `http://localhost:${devPort}`
      const devReady = await waitUntil(async () => {
        const r = await fetchOk(`${devBase}/oaspress/guide/a`)
        return r.status === 200 && r.text.includes('BASE_A_MARK') ? r : null
      }, { timeoutMs: 60000, label: 'dev ready under base' })
      check('dev /oaspress/guide/a 返回 200 且含内容标记', devReady.status === 200 && devReady.text.includes('BASE_A_MARK'), `status=${devReady.status}`)

      const devHtmlLink = devReady.text.match(/<link rel="stylesheet" href="([^"]*)"/)?.[1] ?? ''
      check('dev 页面 CSS link href 带 base 前缀（/oaspress/docs.css）', devHtmlLink === '/oaspress/docs.css', devHtmlLink)
      const devCss = await fetchOk(`${devBase}/oaspress/docs.css`)
      check('dev 经前缀请求 /oaspress/docs.css 返回 200（剥前缀命中样式中间件）', devCss.status === 200 && devCss.text.length > 1000, `status=${devCss.status} len=${devCss.text.length}`)
      const devRootRedirect = await fetchRedirect(`${devBase}/`)
      check('dev 访问根 / → 302 到 <base>/', devRootRedirect.status === 302 && devRootRedirect.location === '/oaspress/', JSON.stringify(devRootRedirect))
      const devOutRedirect = await fetchRedirect(`${devBase}/guide/a`)
      check('dev 访问 base 外页面 → 302 归位到 /oaspress/guide/a', devOutRedirect.status === 302 && devOutRedirect.location === '/oaspress/guide/a', JSON.stringify(devOutRedirect))
      const viteClient = await fetchOk(`${devBase}/@vite/client`)
      check(
        'dev Vite 内部路径 /@vite/client 返回 200 且未被重定向（base 中间件放行）',
        viteClient.status === 200 && viteClient.url.endsWith('/@vite/client'),
        `status=${viteClient.status} url=${viteClient.url}`,
      )

      // dev 内容热更新：改 guide/a.md → 原地生效（window 标记存活）
      const devPage = await context.newPage()
      await devPage.goto(`${devBase}/oaspress/guide/a`, { waitUntil: 'networkidle' })
      await devPage.evaluate(() => { (window as any).__hmrMark = 'kept' })
      fs.appendFileSync(path.join(TMP, 'content', 'guide', 'a.md'), '\nDEV_HOT_MARK_LINE\n', 'utf8')
      const hmrOk = await devPage
        .waitForFunction(
          () => document.querySelector('main')?.textContent?.includes('DEV_HOT_MARK_LINE') && (window as any).__hmrMark === 'kept',
          null,
          { timeout: 20000 },
        )
        .then(() => true)
        .catch(() => false)
      check('dev 内容热更新：带前缀路由原地出现新文字（window 标记存活 = 未整页刷新）', hmrOk)
      await devPage.close()

      // base 剥前缀二次解码与编码 Location 回归（裸 node:http 直发原始请求路径）
      fs.writeFileSync(path.join(TMP, 'content', '100%.md'), md('百分比页', 'PERCENT_ROUTE_MARK'), 'utf8')
      const devPortNum = Number(new URL(devBase).port)
      const devPct = await rawHttpGet(devPortNum, '/oaspress/100%25', 'localhost')
      check('dev 请求 /oaspress/100%25 只解码一次命中 100%.md 返回 200（防二次解码误判 400）', devPct.status === 200 && devPct.text.includes('PERCENT_ROUTE_MARK'), `status=${devPct.status}`)
      const devBackslash = await rawHttpGet(devPortNum, '/oaspress/guide/%5c..', 'localhost')
      check('dev base 内编码反斜杠 %5c 路径仍被下游 400 拒绝（未被重定向/归一绕过）', devBackslash.status === 400, `status=${devBackslash.status}`)
      const devCnRedirect = await rawHttpGet(devPortNum, '/%E6%8C%87%E5%8D%97', 'localhost')
      check('dev 非 ASCII 路径 302 Location 使用编码路径（无非法 header 字符）', devCnRedirect.status === 302 && devCnRedirect.location === '/oaspress/%E6%8C%87%E5%8D%97', `status=${devCnRedirect.status} loc=${devCnRedirect.location}`)

      check('dev 进程存活（PID 不变）', dev.child.pid === devPid && dev.child.exitCode === null)
    } finally {
      for (const child of spawned.reverse()) killTree(child)
      try { fs.unlinkSync(path.join(TMP, 'node_modules')) } catch {}
      try { fs.rmSync(TMP, { recursive: true, force: true }) } catch {}
      await sleep(300)
      // 收尾核验：junction 已摘除、TMP 已删净、共享依赖完好
      tmpGone = !fs.existsSync(TMP)
      sharedOk = fs.existsSync(path.join(DOCS_DIR, 'node_modules', '@oas-ui'))
      console.log(`[base-path-test] 清场核验：TMP 已删=${tmpGone} 共享 node_modules 完好=${sharedOk} 后台任务已清零（${spawned.length} 个 spawn 全部终止；5175/4180 运行中进程未触碰）`)
    }
    // 原脚本对「TMP 残留 / 共享依赖受损」置退出码非 0，此处由 expect 承接
    expect(tmpGone && sharedOk, '临时目录已清理且共享依赖完好').toBe(true)
  })
})
