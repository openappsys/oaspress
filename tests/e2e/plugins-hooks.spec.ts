import fs from 'node:fs'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import net from 'node:net'
import { fileURLToPath } from 'node:url'
import { expect, test } from '@playwright/test'
import { AxeBuilder } from '@axe-core/playwright'
import { check, AXE_TAGS } from './helpers'

/**
 * 站点生命周期插件钩子实测（tests/plugins-hooks.test.mjs 迁入标准 runner；
 * transformHead / transformHtml / buildEnd；独立临时站点，不动仓库 docs/，
 * 只杀自己 spawn 的进程树）：
 *  1. build：插件 head 注入顺序（配置级 < 插件 < 页级）、transformHtml 串行生效、
 *     404 页过钩子、buildEnd 产物落盘、head 白名单清洗、ctx.route 口径、死链检查顺序；
 *  2. preview 浏览器：注入横幅可见、插件 head script 仅执行一次（SPA 换页不重复执行）、
 *     非 script meta 随换页同步、axe light/dark 0 violation、console 0 告警；
 *  3. dev：正常页与 404 响应均过钩子、dev 不触发 buildEnd、改插件函数体热重载生效
 *     （同一进程 PID 内重建 server）；
 *  4. 错误处理：transformHtml / transformHead / buildEnd 抛错 → 构建失败且错误信息
 *     定位到插件名（name 缺省 plugin-<序号> 占位）与原始原因。
 * 浏览器由 runner 的 browser fixture 提供（原 chromium.launch 平移）。
 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const DOCS_DIR = path.join(ROOT, 'docs')
const CLI_PATH = path.join(ROOT, 'packages', 'oaspress', 'dist', 'cli.js')

const TMP = path.join(ROOT, `.tmp-plugins-hooks-${process.pid}-${Date.now()}`)
const CONTENT = path.join(TMP, 'site-content')
const CONFIG_PATH = path.join(TMP, 'oaspress.config.ts')
const DIST = path.join(TMP, 'dist')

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

async function waitUntil<T>(fn: () => Promise<T> | T, { timeoutMs = 25000, intervalMs = 250, label = '' } = {}): Promise<T> {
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

/** 生成配置文件（betaResult 参数化，供热重载断言改函数体后新值生效）。 */
function writeConfig(betaResult: string): void {
  const src = [
    "import fs from 'node:fs'",
    "import path from 'node:path'",
    "import type { DocsConfig, DocsPlugin } from 'oaspress'",
    '',
    'const pluginAlpha: DocsPlugin = {',
    "  name: 'plugin-alpha',",
    '  transformHead(ctx) {',
    '    return [',
    "      ['meta', { name: 'plugin-meta', content: 'alpha-meta' }],",
    "      ['meta', { name: 'plugin-route', content: ctx.route }],",
    "      ['div', { id: 'bad-tag' }],",
    "      ['script', { 'data-alpha-script': '1' }, 'window.__alphaScriptCount=(window.__alphaScriptCount||0)+1'],",
    '    ]',
    '  },',
    '  transformHtml(html, ctx) {',
    '    const banner = `<div id="alpha-banner" data-plugin-route="${ctx.route}">插件横幅 ALPHA<span id="alpha-marker">P_ALPHA</span></div>`',
    "    return html.replace('</main>', banner + '\\n</main>')",
    '  },',
    '}',
    '',
    'const pluginBeta: DocsPlugin = {',
    "  name: 'plugin-beta',",
    '  transformHead() {',
    "    return [['meta', { name: 'plugin-beta', content: 'beta-meta' }]]",
    '  },',
    '  transformHtml(html) {',
    "    return html.split('P_ALPHA').join(" + JSON.stringify(betaResult) + ')',
    '  },',
    '  buildEnd(ctx) {',
    "    fs.writeFileSync(path.join(ctx.outDir, 'custom-feed.json'), JSON.stringify({ count: ctx.pageCount, routes: ctx.routes, title: ctx.config.title }))",
    "    fs.writeFileSync(path.join(ctx.configDir, 'build-end-marker.txt'), 'called')",
    '  },',
    '}',
    '',
    'export default {',
    "  title: 'PluginsSite',",
    "  lang: 'zh-CN',",
    "  contentDir: './site-content',",
    "  head: [['meta', { name: 'config-level', content: 'config-order' }]],",
    '  sidebar: [{ text: \'指南\', items: [',
    "    { text: '首页', link: '/' },",
    "    { text: '指南 A', link: '/guide/a' },",
    "    { text: '指南 B', link: '/guide/b' },",
    '  ] }],',
    '  plugins: [pluginAlpha, pluginBeta],',
    '} satisfies DocsConfig',
    '',
  ].join('\n')
  fs.writeFileSync(CONFIG_PATH, src, 'utf8')
}

function writeContent(): void {
  fs.mkdirSync(path.join(CONTENT, 'guide'), { recursive: true })
  fs.writeFileSync(
    path.join(CONTENT, 'index.md'),
    '---\ntitle: 首页\n---\n\n# 首页\n\n首页正文 PLUGINS_HOME_BODY。\n',
    'utf8',
  )
  fs.writeFileSync(
    path.join(CONTENT, 'guide', 'a.md'),
    '---\ntitle: 指南 A\nhead:\n  - - meta\n    - name: page-level\n      content: page-order\n---\n\n# 指南 A\n\n指南 A 正文。\n',
    'utf8',
  )
  fs.writeFileSync(
    path.join(CONTENT, 'guide', 'b.md'),
    '---\ntitle: 指南 B\n---\n\n# 指南 B\n\n指南 B 正文。\n',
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

test.describe('站点生命周期插件钩子', () => {
  test('transformHead / transformHtml / buildEnd 全链路 + 错误定位（build → preview → dev）', async ({ browser }) => {
    test.setTimeout(600_000)
    let tmpGone = false
    let sharedOk = false
    try {
      fs.mkdirSync(CONTENT, { recursive: true })
      fs.writeFileSync(path.join(TMP, 'package.json'), JSON.stringify({ name: 'plugins-hooks-tmp', private: true, type: 'module' }, null, 2), 'utf8')
      fs.symlinkSync(path.join(DOCS_DIR, 'node_modules'), path.join(TMP, 'node_modules'), 'junction')
      writeContent()
      writeConfig('P_ALPHA_BETA')

      // ── 断言组 1：build + preview ──────────────────────────────────────────
      const build1 = runCli(['build', '--config', CONFIG_PATH])
      check('build exit 0（含插件钩子全链路 + 默认死链检查通过）', build1.status === 0, build1.output.slice(-400))

      const indexHtml = readDist('index.html')
      const guideA = readDist('guide/a/index.html')
      const notFound = readDist('404.html')

      check('首页产物含插件 alpha meta（transformHead 生效）', indexHtml.includes('name="plugin-meta" content="alpha-meta"'))
      check('首页产物含插件 beta meta（多插件按序全部生效）', indexHtml.includes('name="plugin-beta" content="beta-meta"'))
      check('产物含 P_ALPHA_BETA（A 先插入 P_ALPHA、B 后替换，串行顺序得证）', indexHtml.includes('P_ALPHA_BETA') && indexHtml.includes('id="alpha-banner"'))

      const orderConfig = guideA.indexOf('name="config-level"')
      const orderAlpha = guideA.indexOf('name="plugin-meta"')
      const orderBeta = guideA.indexOf('name="plugin-beta"')
      const orderPage = guideA.indexOf('name="page-level"')
      check(
        'head 三处顺序契约：配置级 head < 插件 transformHead < 页级 frontmatter head',
        orderConfig !== -1 && orderConfig < orderAlpha && orderAlpha < orderBeta && orderBeta < orderPage,
        `config=${orderConfig} alpha=${orderAlpha} beta=${orderBeta} page=${orderPage}`,
      )

      check('非法 tag（div）被 head 白名单清洗（产物不含 bad-tag）', !guideA.includes('bad-tag'))
      check('插件 head script 带同步标记属性原样注入（data-alpha-script）', guideA.includes('data-alpha-script="1"') && guideA.includes('__alphaScriptCount'))
      check(
        'transformHead 的 ctx.route 按页面路由传入（plugin-route meta）',
        guideA.includes('name="plugin-route" content="/guide/a"') && indexHtml.includes('name="plugin-route" content="/"'),
      )
      check(
        'transformHtml 的 ctx.route 按页面路由传入（banner data-plugin-route）',
        guideA.includes('data-plugin-route="/guide/a"') && indexHtml.includes('data-plugin-route="/"'),
      )

      check('404 产物过 transformHead（含 alpha / beta meta）', notFound.includes('name="plugin-meta" content="alpha-meta"') && notFound.includes('name="plugin-beta" content="beta-meta"'))
      check('404 产物过 transformHtml（含 P_ALPHA_BETA 与 banner）', notFound.includes('P_ALPHA_BETA') && notFound.includes('id="alpha-banner"'))
      check('404 的 ctx.route 固定为 /404（head meta 与 banner 两处口径一致）', notFound.includes('name="plugin-route" content="/404"') && notFound.includes('data-plugin-route="/404"'))

      const feedPath = path.join(DIST, 'custom-feed.json')
      check('buildEnd 在 build 末尾执行（custom-feed.json 落盘）', fs.existsSync(feedPath))
      const feed = JSON.parse(fs.readFileSync(feedPath, 'utf8'))
      check('buildEnd ctx.pageCount = 正常页数（不含 404）', feed.count === 3, `count=${feed.count}`)
      const routeSet = new Set(feed.routes)
      check('buildEnd ctx.routes 含全部正常页路由且不含 /404', routeSet.has('/') && routeSet.has('/guide/a') && routeSet.has('/guide/b') && !routeSet.has('/404'), JSON.stringify(feed.routes))
      check('buildEnd ctx.config 为生效配置（title 一致）', feed.title === 'PluginsSite')
      check('buildEnd ctx.configDir / outDir 路径正确（marker 落在配置目录）', fs.existsSync(path.join(TMP, 'build-end-marker.txt')))

      // preview + 浏览器验证
      const previewPort = await findFreePort()
      const preview = startLongCli(['preview', '--config', CONFIG_PATH, '--port', String(previewPort)])
      const previewBase = `http://localhost:${previewPort}`
      await waitUntil(async () => (await fetchOk(`${previewBase}/`)).status === 200, { timeoutMs: 30000, label: 'preview server ready' })

      const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
      const page = await context.newPage()
      const consoleIssues: string[] = []
      const pageErrors: string[] = []
      page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') consoleIssues.push(`${m.type()}: ${m.text()}`) })
      page.on('pageerror', (e) => pageErrors.push(e.message))

      await page.goto(`${previewBase}/`, { waitUntil: 'networkidle' })
      check('preview 首页打开成功（SPA 壳就绪）', await page.evaluate(() => document.querySelector('main.docs-content') !== null))
      const bannerVisible = await page.evaluate(() => {
        const el = document.querySelector('#alpha-banner')
        return el !== null && el.offsetParent !== null && el.textContent!.includes('插件横幅 ALPHA')
      })
      check('注入横幅在页面上可见（transformHtml 产物真实渲染）', bannerVisible)
      check('插件 head script 直载执行恰好一次（__alphaScriptCount === 1）', (await page.evaluate(() => (window as any).__alphaScriptCount)) === 1)

      const axeLight = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze()
      check('axe light 0 violation', axeLight.violations.length === 0, JSON.stringify(axeLight.violations.map((v) => ({ id: v.id, n: v.nodes.length }))))
      await page.evaluate(() => document.documentElement.classList.add('dark'))
      // 与旧 a11y 门禁 enterDarkMode 同口径：等主题 token 过渡（0.15s transition）结束后再扫描，
      // 否则 axe 读到过渡中间色会误报 color-contrast（探针实证：加类后立即扫描 fg/bg 均为插值色）
      await page.waitForTimeout(400)
      const axeDark = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze()
      const darkDump = axeDark.violations
        .map((v) => `${v.id}: ${v.nodes.map((n) => `${n.target.join(' ')} <<${String(n.html).slice(0, 120)}>>`).join(' ; ')}`)
        .join(' | ')
      check('axe dark 0 violation', axeDark.violations.length === 0, darkDump || JSON.stringify(axeDark.violations.map((v) => ({ id: v.id, n: v.nodes.length }))))
      await page.evaluate(() => document.documentElement.classList.remove('dark'))

      // SPA 换页：首页 → /guide/a → 首页（pushState 早于 withViewTransition 的
      // DOM 替换帧，等待以「新页 head 同步完成」为准，不等 pathname）
      await page.click('#docs-nav-desktop a.oas-sidenav-link[href="/guide/a"]')
      await page.waitForFunction(() => location.pathname === '/guide/a' && document.querySelector('main h1')?.textContent?.trim() === '指南 A', null, { timeout: 15000 })
      await page.waitForFunction(() => document.head.querySelector('meta[name="page-level"]') !== null, null, { timeout: 15000 })
      await page.waitForLoadState('networkidle')
      const countAfterNav = await page.evaluate(() => (window as any).__alphaScriptCount)
      check('SPA 换页到 /guide/a 后插件 head script 不重复执行（计数仍为 1）', countAfterNav === 1, `count=${countAfterNav}`)
      check('SPA 换页后非 script 插件 meta 同步保留（plugin-meta 在新页 head）', await page.evaluate(() => document.head.querySelector('meta[name="plugin-meta"]')?.getAttribute('content') === 'alpha-meta'))
      check('SPA 换页后页级 frontmatter meta 随新页出现（page-level）', await page.evaluate(() => document.head.querySelector('meta[name="page-level"]')?.getAttribute('content') === 'page-order'))
      check('SPA 换页后横幅随内容区同步（新页 main 内仍有 banner 与 P_ALPHA_BETA）', await page.evaluate(() => {
        const el = document.querySelector('#alpha-banner')
        return el !== null && el.offsetParent !== null && el.textContent!.includes('P_ALPHA_BETA')
      }))

      await page.click('#docs-nav-desktop a.oas-sidenav-link[href="/"]')
      await page.waitForFunction(() => location.pathname === '/', null, { timeout: 15000 })
      // 反向腿对称门：预取命中缓存时 networkidle 秒过，可能落在「fetch 完成 → VT
      // 帧执行」间隙读到旧页残留 meta——与正向腿同构，先等 page-level meta 移除完成
      await page.waitForFunction(() => document.head.querySelector('meta[name="page-level"]') === null, null, { timeout: 15000 })
      await page.waitForLoadState('networkidle')
      const countBackHome = await page.evaluate(() => (window as any).__alphaScriptCount)
      check('SPA 换回首页后插件 head script 计数仍为 1（全程零重复执行）', countBackHome === 1, `count=${countBackHome}`)
      check('换回首页后页级 meta 随新页移除（page-level 消失）', await page.evaluate(() => document.head.querySelector('meta[name="page-level"]') === null))
      check('换回首页后插件 meta 仍同步保留', await page.evaluate(() => document.head.querySelector('meta[name="plugin-beta"]')?.getAttribute('content') === 'beta-meta'))

      check('全程 console 0 error/warning', consoleIssues.length === 0, consoleIssues.slice(0, 3).join(' | '))
      check('全程 pageerror 0', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '))

      // ── 断言组 2：dev 生效 + dev 不触发 buildEnd + 函数代码热重载 ────────────
      // 先删掉 build 阶段的 buildEnd marker：dev 起来并访问后 marker 不得重新出现
      fs.rmSync(path.join(TMP, 'build-end-marker.txt'), { force: true })
      const devPort = await findFreePort()
      const dev = startDevWrapper(devPort, CONFIG_PATH)
      const devPid = dev.child.pid
      const devBase = `http://localhost:${devPort}`
      await waitUntil(async () => {
        const r = await fetchOk(`${devBase}/`)
        return r.status === 200 && r.text.includes('P_ALPHA_BETA') ? r : null
      }, { timeoutMs: 60000, label: 'dev ready with plugins applied' })

      const devRoot = (await fetchOk(`${devBase}/`)).text
      check('dev 正常页过 transformHtml（含 P_ALPHA_BETA 与 banner）', devRoot.includes('P_ALPHA_BETA') && devRoot.includes('id="alpha-banner"'))
      check('dev 正常页过 transformHead（含 alpha / beta 插件 meta，顺序在配置级后）', devRoot.includes('name="plugin-meta" content="alpha-meta"') && devRoot.includes('name="plugin-beta" content="beta-meta"') && devRoot.indexOf('name="config-level"') < devRoot.indexOf('name="plugin-meta"'))
      const dev404 = await fetchOk(`${devBase}/404-not-exist`)
      check('dev 404 响应状态码 404', dev404.status === 404, `status=${dev404.status}`)
      check('dev 404 页同样过 transformHtml / transformHead（含 P_ALPHA_BETA 与 /404 口径）', dev404.text.includes('P_ALPHA_BETA') && dev404.text.includes('data-plugin-route="/404"') && dev404.text.includes('name="plugin-route" content="/404"'))
      check('dev 运行期间 buildEnd 未触发（configDir 下无 build-end-marker.txt）', !fs.existsSync(path.join(TMP, 'build-end-marker.txt')))

      // 改插件函数代码（只改插件 B 的替换结果字符串）→ 热重载后新函数生效、PID 不变
      writeConfig('P_ALPHA_BETA_V2')
      await waitUntil(async () => {
        const r = await fetchOk(`${devBase}/`)
        return r.status === 200 && r.text.includes('P_ALPHA_BETA_V2') && !r.text.includes('>P_ALPHA_BETA<') ? r : null
      }, { timeoutMs: 30000, label: 'dev hot reload with new plugin function output' })
      check('改插件函数体保存触发热重载（新替换结果 V2 生效）', (await fetchOk(`${devBase}/`)).text.includes('P_ALPHA_BETA_V2'))
      check('dev 输出含「配置已重载」日志', dev.getOutput().includes('配置已重载'))
      check('热重载同一进程内重建 server（PID 不变）', dev.child.pid === devPid && dev.child.exitCode === null)

      // ── 断言组 3：错误处理清晰定位 ─────────────────────────────────────────
      const badHtmlConfig = path.join(TMP, 'oaspress.bad-html.config.ts')
      fs.writeFileSync(badHtmlConfig, [
        "import type { DocsConfig } from 'oaspress'",
        'export default {',
        "  title: 'BadPluginsSite',",
        '  sidebar: [{ text: \'指南\', items: [{ text: \'首页\', link: \'/\' }] }],',
        "  contentDir: './site-content',",
        "  outDir: 'dist-bad-html',",
        '  plugins: [{ name: \'bad-plugin\', transformHtml() { throw new Error(\'boom-transform-html\') } }],',
        '} satisfies DocsConfig',
        '',
      ].join('\n'), 'utf8')
      const badHtml = runCli(['build', '--config', badHtmlConfig])
      check('transformHtml 抛错 → build 退出码非 0', badHtml.status !== 0, `status=${badHtml.status}`)
      check('错误信息定位到插件名（bad-plugin）', badHtml.output.includes('bad-plugin'))
      check('错误信息保留原始原因（boom-transform-html）', badHtml.output.includes('boom-transform-html'))

      const badHeadConfig = path.join(TMP, 'oaspress.bad-head.config.ts')
      fs.writeFileSync(badHeadConfig, [
        "import type { DocsConfig } from 'oaspress'",
        'export default {',
        "  title: 'BadPluginsSite',",
        '  sidebar: [{ text: \'指南\', items: [{ text: \'首页\', link: \'/\' }] }],',
        "  contentDir: './site-content',",
        "  outDir: 'dist-bad-head',",
        '  plugins: [{ name: \'bad-head-plugin\', transformHead() { throw new Error(\'boom-transform-head\') } }],',
        '} satisfies DocsConfig',
        '',
      ].join('\n'), 'utf8')
      const badHead = runCli(['build', '--config', badHeadConfig])
      check('transformHead 抛错 → build 退出码非 0 且信息含插件名与原因', badHead.status !== 0 && badHead.output.includes('bad-head-plugin') && badHead.output.includes('boom-transform-head'), badHead.output.slice(-300))

      const badEndConfig = path.join(TMP, 'oaspress.bad-end.config.ts')
      fs.writeFileSync(badEndConfig, [
        "import type { DocsConfig } from 'oaspress'",
        'export default {',
        "  title: 'BadPluginsSite',",
        '  sidebar: [{ text: \'指南\', items: [{ text: \'首页\', link: \'/\' }] }],',
        "  contentDir: './site-content',",
        "  outDir: 'dist-bad-end',",
        '  plugins: [{ name: \'bad-end-plugin\', buildEnd() { throw new Error(\'boom-build-end\') } }],',
        '} satisfies DocsConfig',
        '',
      ].join('\n'), 'utf8')
      const badEnd = runCli(['build', '--config', badEndConfig])
      check('buildEnd 抛错 → build 退出码非 0（死链检查通过后仍失败）', badEnd.status !== 0, `status=${badEnd.status}`)
      check('buildEnd 错误信息含插件名（bad-end-plugin）与原因（boom-build-end）', badEnd.output.includes('bad-end-plugin') && badEnd.output.includes('boom-build-end'))

      const anonConfig = path.join(TMP, 'oaspress.anon.config.ts')
      fs.writeFileSync(anonConfig, [
        "import type { DocsConfig } from 'oaspress'",
        'export default {',
        "  title: 'AnonPluginsSite',",
        '  sidebar: [{ text: \'指南\', items: [{ text: \'首页\', link: \'/\' }] }],',
        "  contentDir: './site-content',",
        "  outDir: 'dist-anon',",
        '  plugins: [{ transformHtml() { throw new Error(\'boom-anon\') } }],',
        '} satisfies DocsConfig',
        '',
      ].join('\n'), 'utf8')
      const anon = runCli(['build', '--config', anonConfig])
      check('无名插件报错用 plugin-0 占位定位（错误信息含 plugin-0 与原因）', anon.status !== 0 && anon.output.includes('plugin-0') && anon.output.includes('boom-anon'), anon.output.slice(-300))
    } finally {
      for (const child of spawned.reverse()) killTree(child)
      try { fs.unlinkSync(path.join(TMP, 'node_modules')) } catch {}
      try { fs.rmSync(TMP, { recursive: true, force: true }) } catch {}
      await sleep(300)
      // 收尾核验：junction 已摘除、TMP 已删净、共享依赖完好
      tmpGone = !fs.existsSync(TMP)
      sharedOk = fs.existsSync(path.join(DOCS_DIR, 'node_modules', '@oas-ui'))
      console.log(`[plugins-hooks-test] 清场核验：TMP 已删=${tmpGone} 共享 node_modules 完好=${sharedOk} 后台进程已清零（${spawned.length} 个 spawn 全部终止）`)
    }
    // 原脚本对「TMP 残留 / 共享依赖受损」置退出码非 0，此处由 expect 承接
    expect(tmpGone && sharedOk, '临时目录已清理且共享依赖完好').toBe(true)
  })
})
