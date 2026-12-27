import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import { spawn, spawnSync } from 'node:child_process'
import net from 'node:net'
import { fileURLToPath } from 'node:url'
import { expect, test } from '@playwright/test'
import { AxeBuilder } from '@axe-core/playwright'
import { check, AXE_TAGS } from './helpers'

/**
 * 多版本文档（versions）实测（tests/versions.test.mjs 迁入标准 runner）：
 * 独立临时站点，不动仓库 docs/，只杀自己 spawn 的进程树，
 * 随机端口（不碰 5175 / 4180 运行中进程）：
 *  1. build 产物：版本页路由（版本前缀在语言前缀之后）、主扫描排除嵌套版本目录（无双份路由）、
 *     sitemap / canonical / og:url 覆盖版本页、版本页侧栏 / 上下页 / 面包屑在版本空间内闭环、
 *     llms 与 .md 镜像不收录版本内容、版本切换下拉 SSR（5 项菜单 / 外链项排最前 / 勾选态）、
 *     版本 prefix 与主内容顶层段同名冲突 build 明确报错；
 *  2. preview 浏览器：真鼠标点击切换版本（SPA 换页 / 回退版本首页 / 外链新窗口捕获）、
 *     多语言组合路由（en 页切版本回退 root 语言首页 / 命中 en 版本页）、
 *     外链项在前时版本页触发器 / 宿主 value / 菜单勾选都落在正确版本（不下标错位）、
 *     菜单全部站内目标 fetch 200（零死链）、axe light / dark 0 violation、console 0 告警、截图；
 *  3. dev：版本路由访问、版本目录内容热更新原地生效（window 标记存活 = 未整页刷新）、
 *     配置热重载新增版本自动生效（PID 不变）、冲突配置热重载保留旧服务并告警、
 *     版本页增删实时反映到下拉路由集、版本目录穿越编码路径不泄露内容、
 *     .md 镜像一致（版本路由 .md 不服务）、dev sitemap / llms 与 build 同口径。
 * 浏览器由 runner 的 browser fixture 提供（原 chromium.launch 平移）。
 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const DOCS_DIR = path.join(ROOT, 'docs')
const CLI_PATH = path.join(ROOT, 'packages', 'oaspress', 'dist', 'cli.js')

const SHOTS_DIR = path.join(ROOT, 'tests', 'tmp-preview-shots', 'versions')

const TMP = path.join(ROOT, `.tmp-versions-${process.pid}-${Date.now()}`)
const CONFIG_PATH = path.join(TMP, 'oaspress.config.ts')
const CONTROL_CONFIG_PATH = path.join(TMP, 'oaspress.control.config.ts')
const CONFLICT_CONFIG_PATH = path.join(TMP, 'oaspress.conflict.config.ts')
const DIST = path.join(TMP, 'dist')
const CONTROL_DIST = path.join(TMP, 'dist-control')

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

async function fetchOk(url: string): Promise<{ status: number; text: string }> {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(10000), cache: 'no-store' })
    return { status: r.status, text: await r.text() }
  } catch (e) {
    return { status: 0, text: String((e as Error).message || e) }
  }
}

/** 生成 versions 站点配置（extraVersionItem 用于配置热重载断言追加新版本）。 */
function writeConfig(extraVersionItem: boolean): void {
  const extra = extraVersionItem
    ? `      { label: 'v0.3', prefix: 'v0-3', dir: './versions/v0-3' },\n`
    : ''
  const src = [
    "import type { DocsConfig } from 'oaspress'",
    '',
    'export default {',
    "  title: 'VersionsSite',",
    "  lang: 'zh-CN',",
    "  contentDir: './content',",
    "  siteUrl: 'https://versions.example.com',",
    '  sidebar: [{ text: \'指南\', items: [',
    "    { text: '首页', link: '/' },",
    "    { text: '开始', link: '/guide/start' },",
    '  ] }],',
    '  locales: {',
    "    root: { label: '简体中文' },",
    "    en: { label: 'English' },",
    '  },',
    "  version: { text: 'v1.0.0' },",
    '  versions: {',
    "    currentLabel: 'v1.0',",
    '    items: [',
    "      { label: '旧版外链', href: 'https://old.example.com/' },",
    "      { label: 'v0.1', prefix: 'v0-1', dir: './versions/v0-1' },",
    "      { label: 'v0.2', prefix: 'v0-2', dir: './versions/v0-2' },",
    "      { label: 'v0.0', prefix: 'v0-0', dir: './content/legacy-v0', sidebar: [{ text: '旧版指南', items: [",
    "        { text: '首页', link: '/' },",
    "        { text: 'X 页', link: '/guide/x' },",
    '      ] }] },',
    extra +
    '    ],',
    '  },',
    '} satisfies DocsConfig',
    '',
  ].join('\n')
  fs.writeFileSync(CONFIG_PATH, src, 'utf8')
}

/**
 * 冲突配置：本地版本 prefix `guide` 与主内容顶层段 `guide/` 同名
 * （其余 items 与主配置一致，prefix 互不重复），dir 指向临时建好的小目录。
 */
function writeConflictConfig(): void {
  const src = [
    "import type { DocsConfig } from 'oaspress'",
    '',
    'export default {',
    "  title: 'VersionsSite',",
    "  lang: 'zh-CN',",
    "  contentDir: './content',",
    "  siteUrl: 'https://versions.example.com',",
    '  sidebar: [{ text: \'指南\', items: [',
    "    { text: '首页', link: '/' },",
    "    { text: '开始', link: '/guide/start' },",
    '  ] }],',
    '  locales: {',
    "    root: { label: '简体中文' },",
    "    en: { label: 'English' },",
    '  },',
    "  version: { text: 'v1.0.0' },",
    '  versions: {',
    "    currentLabel: 'v1.0',",
    '    items: [',
    "      { label: '旧版外链', href: 'https://old.example.com/' },",
    "      { label: 'v0.1', prefix: 'v0-1', dir: './versions/v0-1' },",
    "      { label: 'v0.2', prefix: 'v0-2', dir: './versions/v0-2' },",
    "      { label: 'v0.0', prefix: 'v0-0', dir: './content/legacy-v0' },",
    "      { label: '指南冲突版', prefix: 'guide', dir: './versions/conflict-guide' },",
    '    ],',
    '  },',
    '} satisfies DocsConfig',
    '',
  ].join('\n')
  fs.writeFileSync(CONFLICT_CONFIG_PATH, src, 'utf8')
}

function writeControlConfig(): void {
  const src = [
    "import type { DocsConfig } from 'oaspress'",
    '',
    'export default {',
    "  title: 'VersionsSite',",
    "  lang: 'zh-CN',",
    "  contentDir: './content',",
    "  outDir: 'dist-control',",
    '  sidebar: [{ text: \'指南\', items: [',
    "    { text: '首页', link: '/' },",
    "    { text: '开始', link: '/guide/start' },",
    '  ] }],',
    '  locales: {',
    "    root: { label: '简体中文' },",
    "    en: { label: 'English' },",
    '  },',
    "  version: { text: 'v1.0.0' },",
    '} satisfies DocsConfig',
    '',
  ].join('\n')
  fs.writeFileSync(CONTROL_CONFIG_PATH, src, 'utf8')
}

function md(title: string, mark: string): string {
  return `---\ntitle: ${title}\n---\n\n# ${title}\n\n${mark}\n`
}

function writeContent(): void {
  // 当前主版本内容
  fs.mkdirSync(path.join(TMP, 'content', 'guide'), { recursive: true })
  fs.mkdirSync(path.join(TMP, 'content', 'en', 'guide'), { recursive: true })
  fs.writeFileSync(path.join(TMP, 'content', 'index.md'), md('首页', 'CURRENT_VERSION_HOME_MARK'), 'utf8')
  fs.writeFileSync(path.join(TMP, 'content', 'guide', 'start.md'), md('开始', 'CURRENT_VERSION_MARK'), 'utf8')
  fs.writeFileSync(path.join(TMP, 'content', 'only-current.md'), md('仅当前版', 'ONLY_CURRENT_MARK'), 'utf8')
  fs.writeFileSync(path.join(TMP, 'content', 'en', 'index.md'), md('Home', 'CURRENT_VERSION_HOME_MARK'), 'utf8')
  fs.writeFileSync(path.join(TMP, 'content', 'en', 'guide', 'start.md'), md('Get started', 'CURRENT_VERSION_MARK'), 'utf8')
  // 版本 A（contentDir 外）：只有 / 与 /guide/start，故意缺 only-current、缺 en 目录
  fs.mkdirSync(path.join(TMP, 'versions', 'v0-1', 'guide'), { recursive: true })
  fs.writeFileSync(path.join(TMP, 'versions', 'v0-1', 'index.md'), md('v0.1 首页', 'OLD_V01_HOME_MARK'), 'utf8')
  fs.writeFileSync(path.join(TMP, 'versions', 'v0-1', 'guide', 'start.md'), md('v0.1 开始', 'OLD_V01_START_MARK'), 'utf8')
  // 版本 B（contentDir 外）：root + en 双语
  fs.mkdirSync(path.join(TMP, 'versions', 'v0-2', 'guide', 'en'), { recursive: true })
  fs.mkdirSync(path.join(TMP, 'versions', 'v0-2', 'en', 'guide'), { recursive: true })
  fs.writeFileSync(path.join(TMP, 'versions', 'v0-2', 'index.md'), md('v0.2 首页', 'OLD_V02_HOME_MARK'), 'utf8')
  fs.writeFileSync(path.join(TMP, 'versions', 'v0-2', 'guide', 'start.md'), md('v0.2 开始', 'OLD_V02_START_MARK'), 'utf8')
  fs.writeFileSync(path.join(TMP, 'versions', 'v0-2', 'guide', 'shared-live.md'), md('v0.2 共享页', 'SHARED_LIVE_V02_MARK'), 'utf8')
  fs.writeFileSync(path.join(TMP, 'versions', 'v0-2', 'en', 'index.md'), md('v0.2 Home', 'OLD_V02_HOME_MARK'), 'utf8')
  fs.writeFileSync(path.join(TMP, 'versions', 'v0-2', 'en', 'guide', 'start.md'), md('v0.2 Get started', 'OLD_V02_START_MARK'), 'utf8')
  // 版本 C（嵌套在 contentDir 内部）：验证主扫描排除，不产生 /legacy-v0 双份路由
  fs.mkdirSync(path.join(TMP, 'content', 'legacy-v0', 'guide'), { recursive: true })
  fs.writeFileSync(path.join(TMP, 'content', 'legacy-v0', 'index.md'), md('v0.0 首页', 'OLD_V00_HOME_MARK'), 'utf8')
  fs.writeFileSync(path.join(TMP, 'content', 'legacy-v0', 'guide', 'x.md'), md('v0.0 X', 'OLD_V00_X_MARK'), 'utf8')
  // 冲突版本目录（build / dev 冲突检查的目标目录；冲突报错前不会被扫描）
  fs.mkdirSync(path.join(TMP, 'versions', 'conflict-guide'), { recursive: true })
  fs.writeFileSync(path.join(TMP, 'versions', 'conflict-guide', 'index.md'), md('冲突版本首页', 'CONFLICT_GUIDE_HOME_MARK'), 'utf8')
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

function readDist(relPath: string, base = DIST): string {
  return fs.readFileSync(path.join(base, relPath), 'utf8')
}

/** 解析 HTML 里指定属性锚点后的 JSON 属性（host attr 单引号包裹）。 */
function parseAttrNear(html: string, anchor: string, attr: string): any {
  const idx = html.indexOf(anchor)
  if (idx < 0) return null
  const seg = html.slice(idx, idx + 8000)
  const m = seg.match(new RegExp(`${attr}='([^']*)'`))
  if (!m) return null
  try {
    return JSON.parse(m[1].replace(/&amp;/g, '&').replace(/&#39;/g, "'"))
  } catch {
    return null
  }
}

/** 版本下拉宿主的 value 属性（勾选态依据）。 */
function dropdownHostValue(html: string): string {
  const idx = html.indexOf('<oas-dropdown class="docs-version-dropdown"')
  if (idx < 0) return ''
  const seg = html.slice(idx, idx + 8000)
  return seg.match(/\svalue="([^"]*)"/)?.[1] ?? ''
}

/** 版本切换下拉菜单 items JSON。 */
function dropdownItems(html: string): any {
  return parseAttrNear(html, '<oas-dropdown class="docs-version-dropdown"', 'items')
}

/** 抽取 docs-nav-desktop 侧栏块内全部 href。 */
function sidebarHrefs(html: string): string[] | null {
  const start = html.indexOf('<oas-sidenav id="docs-nav-desktop"')
  if (start < 0) return null
  const end = html.indexOf('</oas-sidenav>', start)
  const block = html.slice(start, end)
  return [...block.matchAll(/href="([^"]*)"/g)].map((m) => m[1])
}

test.describe('多版本文档（versions）实测', () => {
  test('build 产物 / preview 真实交互 / dev 热更新与加固全链路', async ({ browser }) => {
    test.setTimeout(600_000)
    let tmpGone = false
    let sharedOk = false
    try {
      fs.mkdirSync(TMP, { recursive: true })
      fs.writeFileSync(path.join(TMP, 'package.json'), JSON.stringify({ name: 'versions-tmp', private: true, type: 'module' }, null, 2), 'utf8')
      fs.symlinkSync(path.join(DOCS_DIR, 'node_modules'), path.join(TMP, 'node_modules'), 'junction')
      writeContent()
      writeConfig(false)
      writeControlConfig()
      writeConflictConfig()

      /* ── 断言组 1：build 产物与 SEO / sitemap / llms / 死链 ─────────────────── */
      const build1 = runCli(['build', '--config', CONFIG_PATH])
      check('build exit 0（版本页全链路 + 默认死链检查 0 死链通过）', build1.status === 0, build1.output.slice(-500))

      const indexHtml = readDist('index.html')
      const startHtml = readDist('guide/start/index.html')
      const enStartHtml = readDist('en/guide/start/index.html')
      check('当前版首页含 CURRENT_VERSION_HOME_MARK', indexHtml.includes('CURRENT_VERSION_HOME_MARK'))
      check('当前版 /guide/start 含 CURRENT_VERSION_MARK', startHtml.includes('CURRENT_VERSION_MARK'))
      check('当前版 /en/guide/start 含 CURRENT_VERSION_MARK', enStartHtml.includes('CURRENT_VERSION_MARK'))

      const v01Home = readDist('v0-1/index.html')
      const v01Start = readDist('v0-1/guide/start/index.html')
      check('版本 A /v0-1 产物存在且含 OLD_V01_HOME_MARK', v01Home.includes('OLD_V01_HOME_MARK'))
      check('版本 A /v0-1/guide/start 产物存在且含 OLD_V01_START_MARK', v01Start.includes('OLD_V01_START_MARK'))
      check('版本 B /v0-2 产物存在（含 OLD_V02_HOME_MARK）', readDist('v0-2/index.html').includes('OLD_V02_HOME_MARK'))
      check('多语言版本页 /en/v0-2/guide/start 产物存在', readDist('en/v0-2/guide/start/index.html').includes('OLD_V02_START_MARK'))
      check('嵌套版本 C /v0-0 产物存在（含 OLD_V00_HOME_MARK）', readDist('v0-0/index.html').includes('OLD_V00_HOME_MARK'))
      check('主扫描已排除嵌套版本目录（dist/content/legacy-v0 不存在）', !fs.existsSync(path.join(DIST, 'content', 'legacy-v0')))
      check('当前版独有页 /only-current 产物存在', fs.existsSync(path.join(DIST, 'only-current', 'index.html')))

      const sitemap = readDist('sitemap.xml')
      check('sitemap 含版本 A 页 /v0-1/guide/start', sitemap.includes('https://versions.example.com/v0-1/guide/start'))
      check('sitemap 含版本 B 首页 /v0-2', sitemap.includes('https://versions.example.com/v0-2'))
      check('sitemap 含多语言版本页 /en/v0-2/guide/start', sitemap.includes('https://versions.example.com/en/v0-2/guide/start'))
      check('sitemap 不含嵌套版本目录重复 URL（/content/legacy-v0）', !sitemap.includes('/content/legacy-v0'))

      const canonical = v01Start.match(/<link rel="canonical" href="([^"]*)"/)?.[1] ?? ''
      check('版本页 canonical 指向 /v0-1/guide/start', canonical === 'https://versions.example.com/v0-1/guide/start', canonical)
      const ogUrl = v01Start.match(/<meta property="og:url" content="([^"]*)"/)?.[1] ?? ''
      check('版本页 og:url 同步版本路径', ogUrl === 'https://versions.example.com/v0-1/guide/start', ogUrl)
      check('版本页 <title> 正常（页面标题 · 站点标题）', v01Start.includes('<title>v0.1 开始 · VersionsSite</title>'), v01Start.match(/<title>[^<]*<\/title>/)?.[0])

      const v01Sidebar = sidebarHrefs(v01Start)
      check(
        '版本页侧栏链接全部在 /v0-1 空间内（无串版裸链接）',
        Array.isArray(v01Sidebar) && v01Sidebar.length > 0 && v01Sidebar.every((href) => href.startsWith('/v0-1')),
        JSON.stringify(v01Sidebar),
      )
      const prevHref = v01Start.match(/<a class="docs-pager-item docs-pager-prev" href="([^"]*)"/)?.[1] ?? ''
      check('版本页上下页在版本空间内推导（prev=/v0-1）', prevHref === '/v0-1', prevHref)
      const crumbItems = parseAttrNear(v01Start, '<oas-breadcrumb', 'items')
      check(
        '版本页面包屑首项指向版本首页 /v0-1',
        Array.isArray(crumbItems) && crumbItems[0]?.href === '/v0-1',
        JSON.stringify(crumbItems?.[0]),
      )

      const llmsTxt = readDist('llms.txt')
      const llmsFull = readDist('llms-full.txt')
      check('llms.txt 不含版本内容标记（版本页不进 llms）', !llmsTxt.includes('OLD_V01_HOME_MARK') && !llmsTxt.includes('OLD_V02_HOME_MARK'))
      check('llms-full.txt 不含版本内容标记', !llmsFull.includes('OLD_V01_START_MARK') && !llmsFull.includes('OLD_V02_START_MARK'))
      check('版本页不写 .md 镜像（dist/v0-1/guide/start.md 不存在）', !fs.existsSync(path.join(DIST, 'v0-1', 'guide', 'start.md')))
      check('版本页 head 无 markdown 镜像 alternate', !v01Start.includes('type="text/markdown"'))
      check('当前版页 markdown 镜像行为不变（alternate + 落盘镜像都在）', startHtml.includes('href="/guide/start.md"') && fs.existsSync(path.join(DIST, 'guide', 'start.md')))

      // 版本切换下拉 SSR
      const dropdownOnMain = startHtml.includes('<oas-dropdown class="docs-version-dropdown"')
      check('当前版页面渲染版本切换下拉（oas-dropdown.docs-version-dropdown）', dropdownOnMain)
      check('版本下拉带 arrow-point-at-center 与 slot="trailing"', startHtml.includes('arrow-point-at-center') && /class="docs-version-dropdown" slot="trailing"/.test(startHtml))
      const menuItems = dropdownItems(startHtml)
      check(
        '菜单 items 共 5 项（当前主版本 + 3 本地版本 + 1 外链）',
        Array.isArray(menuItems) && menuItems.length === 5,
        JSON.stringify(menuItems?.map((i: any) => i.label)),
      )
      check(
        '菜单第 0 项为当前主版本 v1.0、目标为当前页 /guide/start',
        menuItems?.[0]?.label === 'v1.0' && menuItems?.[0]?.value === '/guide/start',
        JSON.stringify(menuItems?.[0]),
      )
      check('菜单外链项 value 指向 https://old.example.com/', menuItems?.some((i: any) => i.value === 'https://old.example.com/'))
      const hostValueOnMain = dropdownHostValue(startHtml)
      check('当前版页面下拉宿主 value=/guide/start（当前主版本项勾选）', hostValueOnMain === '/guide/start', hostValueOnMain)

      const itemsOnOnly = dropdownItems(readDist('only-current/index.html'))
      const onlyMap = Object.fromEntries((itemsOnOnly ?? []).map((i: any) => [i.label, i.value]))
      check(
        '目标版本缺对应页回退版本首页（/only-current 页 v0.1 项 → /v0-1）',
        onlyMap['v0.1'] === '/v0-1' && onlyMap['v0.0'] === '/v0-0',
        JSON.stringify(onlyMap),
      )

      const itemsOnEn = dropdownItems(enStartHtml)
      const enMap = Object.fromEntries((itemsOnEn ?? []).map((i: any) => [i.label, i.value]))
      check(
        'en 页切版本回退链：v0.1 无 en 页 → 回退 root 语言首页 /v0-1；v0.2 有 en 对应页 → /en/v0-2/guide/start',
        enMap['v0.1'] === '/v0-1' && enMap['v0.2'] === '/en/v0-2/guide/start',
        JSON.stringify(enMap),
      )
      const itemsOnV01 = dropdownItems(v01Start)
      const v01Map = Object.fromEntries((itemsOnV01 ?? []).map((i: any) => [i.label, i.value]))
      const hostValueOnV01 = dropdownHostValue(v01Start)
      check(
        '版本页下拉勾选归属版本（host value=/v0-1/guide/start、触发器文字 v0.1）',
        hostValueOnV01 === '/v0-1/guide/start' && v01Map['v0.1'] === '/v0-1/guide/start' && v01Map['v1.0'] === '/guide/start',
        `host=${hostValueOnV01} items=${JSON.stringify(v01Map)}`,
      )
      check('版本下拉触发器按钮存在且文本为当前版本名', /<button type="button" class="docs-version docs-version-trigger">v1\.0<\/button>/.test(startHtml))
      const v00Sidebar = sidebarHrefs(readDist('v0-0/guide/x/index.html'))
      const v00Group = readDist('v0-0/guide/x/index.html').includes('旧版指南')
      check(
        '版本专属侧栏（item.sidebar）生效：版本 C 页侧栏链接 /v0-0、/v0-0/guide/x（组名旧版指南）',
        Array.isArray(v00Sidebar) && v00Sidebar.join(',') === '/v0-0,/v0-0/guide/x' && v00Group,
        JSON.stringify(v00Sidebar),
      )

      // 对照站点（未配置 versions）：徽标行为一字不变
      const buildControl = runCli(['build', '--config', CONTROL_CONFIG_PATH])
      check('对照站点（无 versions）build exit 0', buildControl.status === 0, buildControl.output.slice(-300))
      const controlIndex = readDist('index.html', CONTROL_DIST)
      check(
        '未配置 versions：仍渲染原 .docs-version 徽标（文本 pill 形态不变）、无版本下拉',
        /<span class="docs-version" slot="trailing">v1\.0\.0<\/span>/.test(controlIndex) &&
          !controlIndex.includes('docs-version-dropdown'),
      )

      // build 冲突报错：本地版本 prefix 与主内容顶层段同名 → 非零退出 + 清晰中文错误
      const conflictBuild = spawnSync(process.execPath, [CLI_PATH, 'build', '--config', CONFLICT_CONFIG_PATH], {
        cwd: TMP,
        encoding: 'utf8',
        timeout: 120000,
      })
      const conflictOutput = `${conflictBuild.stdout ?? ''}\n${conflictBuild.stderr ?? ''}`
      check(
        'build 版本 prefix 与主内容段同名冲突：非零退出且报错含段名与「冲突」',
        conflictBuild.status !== 0 && conflictOutput.includes('guide') && conflictOutput.includes('冲突'),
        `status=${conflictBuild.status} tail=${conflictOutput.slice(-220).replace(/\n/g, ' | ')}`,
      )

      /* ── 断言组 2：preview 浏览器真实交互 ──────────────────────────────────── */
      const previewPort = await findFreePort()
      const preview = startLongCli(['preview', '--config', CONFIG_PATH, '--port', String(previewPort)])
      const previewBase = `http://localhost:${previewPort}`
      await waitUntil(async () => (await fetchOk(`${previewBase}/guide/start`)).status === 200, { timeoutMs: 30000, label: 'preview server ready' })

      const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
      const page = await context.newPage()
      const consoleIssues: string[] = []
      const pageErrors: string[] = []
      page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') consoleIssues.push(`${m.type()}: ${m.text()}`) })
      page.on('pageerror', (e) => pageErrors.push(e.message))

      const waitDropdownReady = async () => {
        await page.waitForFunction(
          () =>
            customElements.get('oas-dropdown') !== undefined &&
            document.querySelector('.docs-version-dropdown')?.shadowRoot !== null,
          null,
          { timeout: 15000 },
        )
      }
      const openVersionMenu = async () => {
        await waitDropdownReady()
        await page.click('.docs-version-dropdown button.docs-version-trigger')
        await page.waitForFunction(() => document.querySelector('.docs-version-dropdown')?.hasAttribute('open') === true, null, { timeout: 5000 })
        await page.waitForFunction(
          () => [...document.querySelectorAll('[data-oas-dropdown-portal]')].some((h) => h.shadowRoot?.querySelector('oas-menu') !== null),
          null,
          { timeout: 5000 },
        )
        // 与旧 a11y 门禁 openNavDropdown 同口径：面板渲染后等 500ms（开合动画 / token 过渡落定），
        // 否则 axe 对动画中的菜单 label 算对比度会误报 color-contrast
        await page.waitForTimeout(500)
      }
      const clickMenuItem = async (label: string) => {
        await page.locator('[data-oas-dropdown-portal] oas-menu [role="menuitemradio"],[data-oas-dropdown-portal] oas-menu [role="menuitem"]', { hasText: label }).first().click()
      }
      const readMenu = async () => {
        return page.evaluate(() => {
          const hosts = [...document.querySelectorAll('[data-oas-dropdown-portal]')]
          const host = hosts[hosts.length - 1]
          const menu = host?.shadowRoot?.querySelector('oas-menu')
          if (!menu?.shadowRoot) return null
          return [...menu.shadowRoot.querySelectorAll('[role="menuitemradio"],[role="menuitem"]')].map((el) => ({
            label: el.querySelector('.label')?.textContent?.trim() ?? '',
            checked: el.getAttribute('aria-checked') === 'true',
            href: el.getAttribute('href'),
          }))
        })
      }

      await page.goto(`${previewBase}/guide/start`, { waitUntil: 'networkidle' })
      check('打开 /guide/start：版本下拉触发器显示当前版本 v1.0', (await page.textContent('.docs-version-trigger'))?.trim() === 'v1.0')

      await openVersionMenu()
      const menuVisible = await page.evaluate(() => {
        const hosts = [...document.querySelectorAll('[data-oas-dropdown-portal]')]
        const host = hosts[hosts.length - 1]
        const anchor = host?.shadowRoot?.querySelector('.menu-anchor')
        return anchor !== null && !anchor.hasAttribute('hidden') && anchor.getBoundingClientRect().height > 0
      })
      check('真鼠标点击触发器打开菜单（portal 面板可见）', menuVisible)
      const menuRead = await readMenu()
      check(
        '菜单项文案顺序（外链在前不占版本下标）：v1.0 / 旧版外链 / v0.1 / v0.2 / v0.0',
        Array.isArray(menuRead) && menuRead.length === 5 &&
          menuRead.map((i) => i.label).join(',') === 'v1.0,旧版外链,v0.1,v0.2,v0.0',
        JSON.stringify(menuRead),
      )
      check('菜单第 0 项（当前主版本 v1.0）处于勾选态（aria-checked=true）', menuRead?.[0]?.checked === true)

      await page.evaluate(() => { (window as any).__spaMark = 'kept' })
      await clickMenuItem('v0.1')
      await page.waitForFunction(() => location.pathname === '/v0-1/guide/start', null, { timeout: 15000 })
      await page.waitForFunction(() => document.querySelector('main')?.textContent?.includes('OLD_V01_START_MARK'), null, { timeout: 15000 })
      const afterV01ClickPath = new URL(page.url()).pathname
      check('真鼠标点击 v0.1 菜单项 → SPA 换页到 /v0-1/guide/start', afterV01ClickPath === '/v0-1/guide/start', afterV01ClickPath)
      check('换页后正文含 OLD_V01_START_MARK（版本 A 内容）', (await page.textContent('main'))?.includes('OLD_V01_START_MARK'))
      const v01SidebarInBrowser = await page.evaluate(() =>
        [...document.querySelectorAll('#docs-nav-desktop a')].map((a) => a.getAttribute('href')),
      )
      check(
        '换页后侧栏链接全部在 /v0-1 空间内',
        v01SidebarInBrowser.length > 0 && v01SidebarInBrowser.every((href) => href!.startsWith('/v0-1')),
        JSON.stringify(v01SidebarInBrowser),
      )
      check('SPA 换页后版本下拉触发器文字更新为 v0.1', (await page.textContent('.docs-version-trigger'))?.trim() === 'v0.1')
      check('SPA 换页不整页刷新（window 标记存活）', (await page.evaluate(() => (window as any).__spaMark)) === 'kept')
      const checkedAfter = await page.evaluate(() => {
        const dd = document.querySelector('.docs-version-dropdown')
        return { value: dd?.getAttribute('value'), trigger: dd?.querySelector('.docs-version-trigger')?.textContent?.trim() }
      })
      check('换页后宿主 value 勾选 v0.1 项（value=/v0-1/guide/start）', checkedAfter.value === '/v0-1/guide/start', JSON.stringify(checkedAfter))

      // 目标版本缺对应页 → 回退版本首页
      await page.goto(`${previewBase}/only-current`, { waitUntil: 'networkidle' })
      await openVersionMenu()
      const onlyValues = await page.evaluate(() => {
        const hosts = [...document.querySelectorAll('[data-oas-dropdown-portal]')]
        const menu = hosts[hosts.length - 1]?.shadowRoot?.querySelector('oas-menu')
        if (!menu?.shadowRoot) return null
        return [...menu.shadowRoot.querySelectorAll('[role="menuitemradio"]')].map((el) => ({
          label: el.querySelector('.label')?.textContent?.trim() ?? '',
          checked: el.getAttribute('aria-checked') === 'true',
        }))
      })
      check(
        '/only-current 打开菜单：v0.1 / v0.2 / v0.0 均无对应页且未勾选（目标为各版本首页）',
        onlyValues?.filter((i) => i.label !== 'v1.0' && i.label !== '旧版外链').every((i) => !i.checked) === true,
        JSON.stringify(onlyValues),
      )
      await clickMenuItem('v0.1')
      await page.waitForFunction(() => location.pathname === '/v0-1', null, { timeout: 15000 })
      await page.waitForFunction(() => document.querySelector('main')?.textContent?.includes('OLD_V01_HOME_MARK'), null, { timeout: 15000 })
      const afterFallbackUrl = new URL(page.url()).pathname
      const afterFallbackText = (await page.textContent('main')) || ''
      check('缺页回退：/only-current 切 v0.1 → 落到版本首页 /v0-1（含 OLD_V01_HOME_MARK）', afterFallbackUrl === '/v0-1' && afterFallbackText.includes('OLD_V01_HOME_MARK'), afterFallbackUrl)

      // 外链项排在版本项前面时客户端 syncVersionDropdown 不得错位指向外链：
      // 直接打开版本页 → 触发器/宿主 value/勾选项都必须落在 v0.1（旧 bug 会把外链项标 checked）
      await page.goto(`${previewBase}/v0-1/guide/start`, { waitUntil: 'networkidle' })
      await openVersionMenu()
      const v01MenuRead = await readMenu()
      const checkedLabels = (v01MenuRead ?? []).filter((i) => i.checked).map((i) => i.label)
      const v01Trigger = (await page.textContent('.docs-version-trigger'))?.trim()
      const v01HostValue = await page.evaluate(
        () => document.querySelector('.docs-version-dropdown')?.getAttribute('value') ?? '',
      )
      check('直接打开 /v0-1/guide/start：版本下拉触发器文字为 v0.1（非外链 label）', v01Trigger === 'v0.1', `trigger=${v01Trigger}`)
      check('直接打开版本页：宿主 value 以 /v0-1 开头（不是 https://old.example.com/）', v01HostValue.startsWith('/v0-1'), `value=${v01HostValue}`)
      check(
        '打开菜单：checked=true 的项恰好是 v0.1（外链项在前不得误导下标勾选）',
        checkedLabels.length === 1 && checkedLabels[0] === 'v0.1',
        `checked=${JSON.stringify(checkedLabels)} menu=${JSON.stringify(v01MenuRead)}`,
      )
      // 在该页经真实点击菜单切到 v0.2（有对应页 /v0-2/guide/start），覆盖 SPA after-swap 的 syncVersionDropdown
      await clickMenuItem('v0.2')
      await page.waitForFunction(() => location.pathname === '/v0-2/guide/start', null, { timeout: 15000 })
      await page.waitForFunction(() => document.querySelector('main')?.textContent?.includes('OLD_V02_START_MARK'), null, { timeout: 15000 })
      const v02Trigger = (await page.textContent('.docs-version-trigger'))?.trim()
      const v02HostValue = await page.evaluate(
        () => document.querySelector('.docs-version-dropdown')?.getAttribute('value') ?? '',
      )
      check('SPA 切到 v0.2 后触发器文字为 v0.2（after-swap 重算归属版本）', v02Trigger === 'v0.2', `trigger=${v02Trigger}`)
      check('SPA 切到 v0.2 后宿主 value 以 /v0-2 开头', v02HostValue.startsWith('/v0-2'), `value=${v02HostValue}`)

      // 外链版本：菜单点击新窗口打开（捕获 popup，stub 响应不真实访问外网）
      await page.goto(`${previewBase}/`, { waitUntil: 'networkidle' })
      await context.route('https://old.example.com/**', (route) =>
        route.fulfill({ status: 200, contentType: 'text/html', body: '<html><body>stub</body></html>' }),
      )
      await openVersionMenu()
      const popupPromise = context.waitForEvent('page', { timeout: 10000 })
      await clickMenuItem('旧版外链')
      const popup = await popupPromise
      await popup.waitForLoadState('domcontentloaded').catch(() => {})
      check('外链版本菜单点击 → 新窗口打开且 URL 为 https://old.example.com/', popup.url() === 'https://old.example.com/', popup.url())
      await popup.close()

      // 多语言组合路由：/en/guide/start 切版本
      await page.goto(`${previewBase}/en/guide/start`, { waitUntil: 'networkidle' })
      await openVersionMenu()
      const enValues = await readMenu()
      check('en 页菜单打开正常（5 项）', Array.isArray(enValues) && enValues.length === 5, JSON.stringify(enValues))
      // 菜单全部站内目标（en 页视角）逐个 fetch 200：最强零死链保证
      const enItemValues = await page.evaluate(() =>
        JSON.parse(document.querySelector('.docs-version-dropdown')?.getAttribute('items') ?? '[]'),
      )
      const enTargets = (Array.isArray(enItemValues) ? enItemValues : [])
        .filter((i: any) => typeof i.value === 'string' && i.value.startsWith('/'))
        .map((i: any) => i.value)
      const enStatuses: string[] = []
      for (const target of enTargets) {
        const r = await fetchOk(`${previewBase}${target}`)
        enStatuses.push(`${target}:${r.status}`)
      }
      check(
        'en 页下拉全部站内目标 fetch 200（含 /en/v0-2/guide/start 与回退 /v0-1、/v0-0）',
        enStatuses.length >= 4 && enStatuses.every((s) => s.endsWith(':200')),
        enStatuses.join(' '),
      )
      await clickMenuItem('v0.2')
      await page.waitForFunction(() => location.pathname === '/en/v0-2/guide/start', null, { timeout: 15000 })
      await page.waitForFunction(() => document.querySelector('main')?.textContent?.includes('OLD_V02_START_MARK'), null, { timeout: 15000 })
      const afterEnV02Path = new URL(page.url()).pathname
      check('en 页切 v0.2 → 命中同语言版本页 /en/v0-2/guide/start', afterEnV02Path === '/en/v0-2/guide/start', afterEnV02Path)
      const enV02Sidebar = await page.evaluate(() =>
        [...document.querySelectorAll('#docs-nav-desktop a')].map((a) => a.getAttribute('href')),
      )
      check(
        'en 版本页侧栏链接全部在 /en/v0-2 空间内（语言+版本双前缀闭环）',
        enV02Sidebar.length > 0 && enV02Sidebar.every((href) => href!.startsWith('/en/v0-2')),
        JSON.stringify(enV02Sidebar),
      )

      // axe：版本页 light / dark（dark 含下拉打开态）
      const axeLight = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze()
      check('版本页 axe light 0 violation', axeLight.violations.length === 0, JSON.stringify(axeLight.violations.map((v) => ({ id: v.id, n: v.nodes.length }))))
      await page.evaluate(() => document.documentElement.classList.add('dark'))
      await page.waitForTimeout(400)
      await openVersionMenu()
      const axeDark = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze()
      const darkDump = axeDark.violations
        .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' ; ')}`)
        .join(' | ')
      check('版本页 dark + 下拉打开态 axe 0 violation', axeDark.violations.length === 0, darkDump)

      // 截图归档：dark 下拉打开态 + 亮色版本页
      fs.mkdirSync(SHOTS_DIR, { recursive: true })
      await page.screenshot({ path: path.join(SHOTS_DIR, 'version-dropdown-dark-open.png'), fullPage: false })
      await page.keyboard.press('Escape')
      await page.evaluate(() => document.documentElement.classList.remove('dark'))
      await page.waitForTimeout(400)
      await page.goto(`${previewBase}/v0-1/guide/start`, { waitUntil: 'networkidle' })
      await page.waitForTimeout(300)
      await page.screenshot({ path: path.join(SHOTS_DIR, 'version-page-light.png'), fullPage: false })
      check('截图已归档（dark 下拉打开态 + 亮色版本页）', fs.existsSync(path.join(SHOTS_DIR, 'version-dropdown-dark-open.png')) && fs.existsSync(path.join(SHOTS_DIR, 'version-page-light.png')))

      check('preview 全程 console 0 error/warning', consoleIssues.length === 0, consoleIssues.slice(0, 3).join(' | '))
      check('preview 全程 pageerror 0', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '))

      /* ── 断言组 3：dev 模式（版本路由 / 内容热更新 / 配置热重载） ────────────── */
      const devPort = await findFreePort()
      const dev = startDevWrapper(devPort, CONFIG_PATH)
      const devPid = dev.child.pid
      const devBase = `http://localhost:${devPort}`
      const devV01Ready = await waitUntil(async () => {
        const r = await fetchOk(`${devBase}/v0-1/guide/start`)
        return r.status === 200 && r.text.includes('OLD_V01_START_MARK') ? r : null
      }, { timeoutMs: 60000, label: 'dev ready with version routes' })
      check('dev 版本路由 /v0-1/guide/start 返回 200 且含版本内容', devV01Ready.status === 200 && devV01Ready.text.includes('OLD_V01_START_MARK'), `status=${devV01Ready.status}`)

      const devEnV02 = await fetchOk(`${devBase}/en/v0-2/guide/start`)
      check('dev 多语言版本路由 /en/v0-2/guide/start 返回 200', devEnV02.status === 200 && devEnV02.text.includes('OLD_V02_START_MARK'), `status=${devEnV02.status}`)

      const devMdMirror = await fetchOk(`${devBase}/v0-1/guide/start.md`)
      check('dev 版本路由 .md 后缀请求不服务（与 build 无镜像一致）', devMdMirror.status === 404, `status=${devMdMirror.status}`)

      const devSitemap = await fetchOk(`${devBase}/sitemap.xml`)
      check('dev sitemap 含版本路由（与 build 同口径）', devSitemap.status === 200 && devSitemap.text.includes('/v0-1/guide/start') && devSitemap.text.includes('/en/v0-2/guide/start'))
      const devLlms = await fetchOk(`${devBase}/llms.txt`)
      const devLlmsFull = await fetchOk(`${devBase}/llms-full.txt`)
      check('dev llms.txt / llms-full.txt 不含版本内容（与 build 同口径）', !devLlms.text.includes('OLD_V01_HOME_MARK') && !devLlmsFull.text.includes('OLD_V01_START_MARK'))

      const devUnknown = await fetchOk(`${devBase}/v0-1/nonexistent`)
      check('dev 版本空间内未知路由返回 404', devUnknown.status === 404, `status=${devUnknown.status}`)

      // dev 页面 HMR：打开版本页 → 改版本目录内 md → 原地出现新文字且 window 标记存活
      const devPage = await context.newPage()
      await devPage.goto(`${devBase}/v0-1/guide/start`, { waitUntil: 'networkidle' })
      await devPage.evaluate(() => { (window as any).__hmrMark = 'kept' })
      const hotFile = path.join(TMP, 'versions', 'v0-1', 'guide', 'start.md')
      fs.appendFileSync(hotFile, '\nDEV_HOT_MARK_LINE\n', 'utf8')
      await devPage.waitForFunction(
        () => document.querySelector('main')?.textContent?.includes('DEV_HOT_MARK_LINE') && (window as any).__hmrMark === 'kept',
        null,
        { timeout: 20000 },
      )
      const devHmrCheck = await devPage.evaluate(() => ({ hasNew: (document.querySelector('main')?.textContent || '').includes('DEV_HOT_MARK_LINE'), kept: (window as any).__hmrMark === 'kept' }))
      check('dev 版本目录内容热更新：页面原地出现新文字（window 标记存活 = 未整页刷新）', devHmrCheck.hasNew && devHmrCheck.kept, JSON.stringify(devHmrCheck))
      await devPage.close()

      // dev 配置热重载：新增版本目录 + 配置追加 item → /v0-3 自动生效（PID 不变）
      fs.mkdirSync(path.join(TMP, 'versions', 'v0-3'), { recursive: true })
      fs.writeFileSync(path.join(TMP, 'versions', 'v0-3', 'index.md'), md('v0.3 首页', 'OLD_V03_HOME_MARK'), 'utf8')
      writeConfig(true)
      await waitUntil(async () => (await fetchOk(`${devBase}/v0-3`)).status === 200, { timeoutMs: 30000, label: 'dev config reload adds v0-3' })
      const v03Text = (await fetchOk(`${devBase}/v0-3`)).text
      check('dev 配置热重载新增版本：/v0-3 自动生效（含 OLD_V03_HOME_MARK）', v03Text.includes('OLD_V03_HOME_MARK'))
      check('配置热重载同一进程内重建（PID 不变）', dev.child.pid === devPid && dev.child.exitCode === null)
      const reloadDropdown = dropdownItems(v03Text)
      check(
        '热重载后版本下拉菜单含新版本项（6 项）',
        Array.isArray(reloadDropdown) && reloadDropdown.length === 6 && reloadDropdown.some((i: any) => i.label === 'v0.3'),
        JSON.stringify(reloadDropdown?.map((i: any) => i.label)),
      )

      // dev 热重载遇冲突：保留当前运行中的服务（旧 server 不关闭、PID 不变）+ 输出警告
      const configBackup = fs.readFileSync(CONFIG_PATH, 'utf8')
      fs.writeFileSync(CONFIG_PATH, fs.readFileSync(CONFLICT_CONFIG_PATH, 'utf8'), 'utf8')
      await waitUntil(async () => dev.getOutput().includes('冲突'), {
        timeoutMs: 25000,
        intervalMs: 200,
        label: 'dev 冲突警告出现',
      })
      const conflictKeep = await fetchOk(`${devBase}/v0-1/guide/start`)
      check(
        '冲突配置热重载：旧服务保留（/v0-1/guide/start 仍 200 且含版本内容）',
        conflictKeep.status === 200 && conflictKeep.text.includes('OLD_V01_START_MARK'),
        `status=${conflictKeep.status}`,
      )
      check('冲突配置热重载：dev 进程未退出（PID 不变）', dev.child.pid === devPid && dev.child.exitCode === null)
      // 恢复原配置：还原后重读结果与当前生效配置一致 → 走跳过分支，服务无扰动
      fs.writeFileSync(CONFIG_PATH, configBackup, 'utf8')
      await waitUntil(async () => (await fetchOk(`${devBase}/v0-3`)).status === 200, {
        timeoutMs: 30000,
        intervalMs: 200,
        label: '恢复配置后服务仍可用',
      })
      const afterRestoreV03 = await fetchOk(`${devBase}/v0-3`)
      check('冲突恢复：还原原配置后服务继续可用（/v0-3 200）', afterRestoreV03.status === 200, `status=${afterRestoreV03.status}`)

      // dev 版本页增删实时反映到下拉路由集：版本 A 新建与版本 B 同路径页面 → v0.1 项指向真实新页
      fs.writeFileSync(path.join(TMP, 'versions', 'v0-1', 'guide', 'shared-live.md'), md('v0.1 共享页', 'SHARED_LIVE_V01_MARK'), 'utf8')
      let sharedAddedValue: string | null = null
      await waitUntil(async () => {
        const r = await fetchOk(`${devBase}/v0-2/guide/shared-live`)
        if (r.status !== 200) return false
        const items = dropdownItems(r.text)
        const v01 = (items ?? []).find((i: any) => i.label === 'v0.1')
        sharedAddedValue = v01?.value ?? null
        return v01?.value === '/v0-1/guide/shared-live'
      }, { timeoutMs: 15000, intervalMs: 300, label: '新增版本 A 页面后 v0.1 项指向真实对应页' })
      check(
        '新增 /v0-1/guide/shared-live 后：/v0-2/guide/shared-live 下拉 v0.1 项指向真实新页（非回退 /v0-1）',
        sharedAddedValue === '/v0-1/guide/shared-live',
        `value=${sharedAddedValue}`,
      )
      // 删除版本 A 页面 → 清单刷新 → v0.1 项回退 /v0-1
      fs.rmSync(path.join(TMP, 'versions', 'v0-1', 'guide', 'shared-live.md'))
      let sharedRemovedValue: string | null = null
      await waitUntil(async () => {
        const r = await fetchOk(`${devBase}/v0-2/guide/shared-live`)
        if (r.status !== 200) return false
        const items = dropdownItems(r.text)
        const v01 = (items ?? []).find((i: any) => i.label === 'v0.1')
        sharedRemovedValue = v01?.value ?? null
        return v01?.value === '/v0-1'
      }, { timeoutMs: 15000, intervalMs: 300, label: '删除版本 A 页面后 v0.1 项回退 /v0-1' })
      check(
        '删除 /v0-1/guide/shared-live 后：下拉 v0.1 项回退到 /v0-1（版本清单已刷新）',
        sharedRemovedValue === '/v0-1',
        `value=${sharedRemovedValue}`,
      )

      // 目录穿越加固（dev）：版本目录外哨兵文件经编码穿越路径不可达（node:http 裸 path 请求）
      const sentinelFile = path.join(TMP, 'versions', 'outside-v-sentinel.md')
      fs.writeFileSync(sentinelFile, 'VERSION_OUTSIDE_SENTINEL_MARKER', 'utf8')
      const rawGetOn = (hostname: string, rawPath: string) =>
        new Promise<{ status: number; body: string; err?: string }>((resolve) => {
          const req = http.request({ hostname, port: devPort, path: rawPath, method: 'GET', timeout: 8000 }, (res) => {
            let body = ''
            res.on('data', (c) => { body += c.toString() })
            res.on('end', () => resolve({ status: res.statusCode ?? 0, body }))
          })
          req.on('error', (e) => resolve({ status: 0, body: '', err: String(e && e.message ? e.message : e) }))
          req.on('timeout', () => { req.destroy(); resolve({ status: 0, body: '', err: 'timeout' }) })
          req.end()
        })
      // dev 包装进程缺省绑 localhost（本机可能只监听 IPv6 ::1 回环）：按
      // localhost → IPv4 → IPv6 顺序尝试，全部失败时把各栈错误一并报出
      const rawGet = async (rawPath: string) => {
        const attempts: string[] = []
        for (const hostname of ['localhost', '127.0.0.1', '::1']) {
          const r = await rawGetOn(hostname, rawPath)
          if (r.status !== 0) return r
          attempts.push(`${hostname}: ${r.err ?? '?'}`)
        }
        return { status: 0, body: '', err: attempts.join(' | ') }
      }
      // 健康探针：同一通道先请求真实版本页，确认 rawGet 本身连通（排除假绿）
      const sanity = await rawGet('/v0-1/guide/start')
      check(
        'rawGet 通道健康探针：/v0-1/guide/start 200 且含版本内容',
        sanity.status === 200 && sanity.body.includes('OLD_V01_START_MARK'),
        `status=${sanity.status} err=${sanity.err ?? 'none'} len=${sanity.body.length} devExit=${dev.child.exitCode}`,
      )
      const trav1 = await rawGet('/v0-1/..%2foutside-v-sentinel.md')
      const trav2 = await rawGet('/v0-1/%2e%2e%2foutside-v-sentinel')
      check(
        '目录穿越加固：/v0-1/..%2f 与 %2e%2e%2f 编码路径不泄露版本目录外哨兵内容且非 200',
        trav1.status !== 200 && !trav1.body.includes('VERSION_OUTSIDE_SENTINEL') &&
          trav2.status !== 200 && !trav2.body.includes('VERSION_OUTSIDE_SENTINEL'),
        `s1=${trav1.status} s2=${trav2.status} err1=${trav1.err ?? 'none'} err2=${trav2.err ?? 'none'} len1=${trav1.body.length} len2=${trav2.body.length}`,
      )
      fs.rmSync(sentinelFile, { force: true })
    } finally {
      for (const child of spawned.reverse()) killTree(child)
      try { fs.unlinkSync(path.join(TMP, 'node_modules')) } catch {}
      try { fs.rmSync(TMP, { recursive: true, force: true }) } catch {}
      await sleep(300)
      // 收尾核验：junction 已摘除、TMP 已删净、共享依赖完好
      tmpGone = !fs.existsSync(TMP)
      sharedOk = fs.existsSync(path.join(DOCS_DIR, 'node_modules', '@oas-ui'))
      console.log(`[versions-test] 清场核验：TMP 已删=${tmpGone} 共享 node_modules 完好=${sharedOk} 后台任务已清零（${spawned.length} 个 spawn 全部终止；5175/4180 运行中进程未触碰）`)
    }
    // 原脚本对「TMP 残留 / 共享依赖受损」置退出码非 0，此处由 expect 承接
    expect(tmpGone && sharedOk, '临时目录已清理且共享依赖完好').toBe(true)
  })
})
