import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, test, type Browser, type ChildProcess, type Page } from '@playwright/test'
import { AxeBuilder } from '@axe-core/playwright'
import { AXE_TAGS, check } from './helpers'

/**
 * 正文图片点击预览（渐进增强）回归测试（自建临时站点 + 自起 preview，只杀自己启动的进程），
 * 自 tests/image-preview.test.mjs 原样包成标准 runner spec：
 *  1. 临时站点（junction 依赖、随机端口）三张原创内联 SVG（480×240）：
 *     `/` 含普通 markdown 图、链接内图片（[![b](/img-b.svg)](/guide/getting-started)）、
 *     `<oaspress-demo>` 示例块内原生 img；`/guide/getting-started` 含第 4 张正文图；`/plain` 纯文字无图。
 *  2. 无 JS 上下文（javaScriptEnabled: false）：SSR 基线完好——DOM 里是原生 `<img>`
 *     （无 `<oas-image>` 标签）、布局盒可见（宽 ≈ 480）、三张 SVG 全部 200 真实加载。
 *  3. JS 桌面（1280×900）：纯文字页不加载 image 组件（customElements.get('oas-image')
 *     为 undefined、构建产物中 image chunk 零请求）；侧栏点击 SPA 进含图首页后按需加载，
 *     合格图替换为 `oas-image.docs-md-image[preview]`（数量恰 1）、链接内图与示例块内图
 *     保持原生 img；替换后显示宽度与原 img（480px）差 ≤ 8px、不超过正文列宽、高度不塌陷。
 *  4. 真鼠标点击打开全屏预览浮层：宿主 `preview-open` + body portal 出现 +
 *     `oas-preview-change` 收到 open:true；工具栏关闭钮在场；点放大后预览图 transform
 *     变 scale(1.5) 且舞台带 zoomed 类；Esc 关闭（portal 拆除、事件收到 open:false）。
 *  5. SPA 换页到第二张正文图页：同样增强、可开预览、Esc 可关；window 标记保留证明走 SPA。
 *  6. 首屏直载路径（fresh page 直接打开 `/`）：启动即增强；亮 / 暗截图；
 *     axe（WCAG 2.x A/AA/2.2AA）亮暗各扫 0 violation。
 *  7. 移动端 390×844：增强图受 max-inline-size 约束无横向溢出、宽度不超正文列。
 *  8. console error/warning 全程 0（favicon 噪声除外）。
 *
 * 截图输出目录：环境变量 IMG_PREVIEW_SHOTS_DIR（缺省 tests/tmp-preview-shots/image-preview/，
 * 不随临时站点清理）；结果 JSON 落同目录。临时站点目录用完即删（含 Windows 句柄延迟重试）。
 * 环境要求：先构建框架包（`pnpm --filter oaspress build`）；runner webServer 已保证 docs/dist。
 */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const CLI_PATH = path.join(ROOT, 'packages', 'oaspress', 'dist', 'cli.js')
const TMP = path.join(ROOT, `.tmp-img-preview-${process.pid}`)
const CONTENT = path.join(TMP, 'content')
// public 目录放 content 根下（构建期客户端资源打包的 Vite root = contentDir，
// Vite publicDir 约定为 <root>/public，构建期原样拷贝进 dist）
const PUBLIC = path.join(CONTENT, 'public')
const CONFIG_PATH = path.join(TMP, 'oaspress.config.ts')
const SHOTS = process.env.IMG_PREVIEW_SHOTS_DIR || path.join(ROOT, 'tests', 'tmp-preview-shots', 'image-preview')

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

function findFreePort() {
  return new Promise<number>((resolve, reject) => {
    const server = net.createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as net.AddressInfo
      server.close(() => resolve(port))
    })
  })
}

/** 只杀自己 spawn 的进程树：Windows 进程树终止（失败回退 kill），其余平台信号终止。 */
async function stopServer(child: ChildProcess | null) {
  if (!child || child.exitCode !== null || child.killed) return
  if (process.platform === 'win32') {
    try {
      spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { shell: true, timeout: 10_000 })
    } catch {
      try { child.kill() } catch { /* 进程已退出 */ }
    }
  } else {
    try { child.kill('SIGKILL') } catch { /* 进程已退出 */ }
  }
  await Promise.race([
    new Promise((resolve) => child.once('exit', resolve)),
    sleep(3000),
  ])
}

/** 三张原创测试图（不同纯色 + 文字标识），480×240，避免外链网络依赖。 */
function svg(fill: string, label: string) {
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="240" viewBox="0 0 480 240">',
    `  <rect width="480" height="240" fill="${fill}"/>`,
    `  <text x="240" y="130" font-family="sans-serif" font-size="44" fill="#ffffff" text-anchor="middle">${label} 480x240</text>`,
    '</svg>',
    '',
  ].join('\n')
}

function writeSiteFiles() {
  fs.mkdirSync(CONTENT, { recursive: true })
  fs.mkdirSync(path.join(CONTENT, 'guide'), { recursive: true })
  fs.mkdirSync(PUBLIC, { recursive: true })
  fs.mkdirSync(SHOTS, { recursive: true })
  fs.writeFileSync(path.join(TMP, 'package.json'), JSON.stringify({ name: 'img-preview-tmp', private: true, type: 'module' }, null, 2), 'utf8')
  fs.writeFileSync(
    CONFIG_PATH,
    [
      "import type { DocsConfig } from 'oaspress'",
      '',
      'export default {',
      "  title: '图片预览测试站',",
      "  lang: 'zh-CN',",
      "  contentDir: './content',",
      `  outDir: ${JSON.stringify(path.join(TMP, 'dist').replace(/\\/g, '/'))},`,
      "  shellLayout: 'sidebar-first',",
      '  search: false,',
      '  sidebar: [',
      '    {',
      "      text: '指南',",
      '      items: [',
      "        { text: '首页图片', link: '/' },",
      "        { text: '纯文字页', link: '/plain' },",
      "        { text: '图片指南', link: '/guide/getting-started' },",
      '      ],',
      '    },',
      '  ],',
      '} satisfies DocsConfig',
      '',
    ].join('\n'),
    'utf8',
  )
  fs.writeFileSync(path.join(PUBLIC, 'img-a.svg'), svg('#2f6feb', 'IMG A'), 'utf8')
  fs.writeFileSync(path.join(PUBLIC, 'img-b.svg'), svg('#2da44e', 'IMG B'), 'utf8')
  fs.writeFileSync(path.join(PUBLIC, 'img-c.svg'), svg('#8250df', 'IMG C'), 'utf8')

  // 首页：普通 markdown 图 + 链接内图 + 示例块内原生图
  fs.writeFileSync(
    path.join(CONTENT, 'index.md'),
    [
      '---',
      'title: 首页图片',
      '---',
      '',
      '# 首页图片预览',
      '',
      '普通正文图片段落，下方第一张是普通 markdown 图：',
      '',
      '![图A](/img-a.svg)',
      '',
      '第二张包在链接里（保持链接行为，不启用预览）：',
      '',
      '[![图B](/img-b.svg)](/guide/getting-started)',
      '',
      '第三张在示例块里（保持示例自身交互）：',
      '',
      '<oaspress-demo title="示例块内图片">',
      '',
      '<img src="/img-c.svg" alt="示例C">',
      '',
      '</oaspress-demo>',
      '',
      '结尾段落。',
      '',
    ].join('\n'),
    'utf8',
  )
  fs.writeFileSync(
    path.join(CONTENT, 'guide', 'getting-started.md'),
    [
      '---',
      'title: 图片指南',
      '---',
      '',
      '# 图片指南',
      '',
      '第二页的正文图片：',
      '',
      '![图D](/img-b.svg)',
      '',
    ].join('\n'),
    'utf8',
  )
  fs.writeFileSync(
    path.join(CONTENT, 'plain.md'),
    [
      '---',
      'title: 纯文字页',
      '---',
      '',
      '# 纯文字页',
      '',
      '本页没有任何图片，用于验证不加载 image 组件分包。',
      '',
      '- 列表项一',
      '- 列表项二',
      '',
    ].join('\n'),
    'utf8',
  )
}

/** 构建产物里定位 image 组件 chunk（内容含组件独有的 preview-src-list 字符串，且应恰 1 个文件）。 */
function findImageChunk(distDir: string) {
  const assetsDir = path.join(distDir, 'assets')
  const names = fs.readdirSync(assetsDir).filter((n) => n.endsWith('.js'))
  const hits: string[] = []
  for (const name of names) {
    const content = fs.readFileSync(path.join(assetsDir, name), 'utf8')
    if (content.includes('preview-src-list')) hits.push(name)
  }
  if (hits.length !== 1) {
    throw new Error(`image chunk 定位异常：${hits.length} 个文件含 preview-src-list（应为 1）：${hits.join(', ')}`)
  }
  return hits[0]
}

async function runBuild() {
  return new Promise<string>((resolve, reject) => {
    // cwd 用仓库根（不进 TMP）：CLI 全按绝对 --config 解析路径，避免子进程 CWD
    // 句柄锁住 TMP 根目录导致 Windows 下 rmdir EBUSY
    const child = spawn(process.execPath, [CLI_PATH, 'build', '--config', CONFIG_PATH], {
      cwd: ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let output = ''
    child.stdout.on('data', (chunk) => { output += chunk })
    child.stderr.on('data', (chunk) => { output += chunk })
    child.on('exit', (code) => (code === 0 ? resolve(output) : reject(new Error(`build 退出码 ${code}：\n${output}`))))
    child.on('error', reject)
  })
}

function startPreview(port: number) {
  const child = spawn(process.execPath, [CLI_PATH, 'preview', '--config', CONFIG_PATH, '--port', String(port), '--host', '127.0.0.1'], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let output = ''
  child.stdout.on('data', (chunk) => { output += chunk })
  child.stderr.on('data', (chunk) => { output += chunk })
  return { child, getOutput: () => output }
}

async function waitForServerReady(base: string, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const response = await fetch(base, { signal: AbortSignal.timeout(2000) })
      if (response.ok) return
    } catch { /* 尚未就绪 */ }
    await sleep(250)
  }
  throw new Error(`preview ${timeoutMs}ms 内未就绪`)
}

test.use({ viewport: { width: 1280, height: 900 } })

test.describe('正文图片点击预览（渐进增强）', () => {
  test('SSR 基线 / 懒加载替换 / 预览浮层 / SPA / 移动端 / axe', async () => {
    test.setTimeout(900_000)
    const distDir = path.join(TMP, 'dist')
    writeSiteFiles()
    fs.symlinkSync(path.join(ROOT, 'docs', 'node_modules'), path.join(TMP, 'node_modules'), 'junction')
    await runBuild()
    check('临时站点 build 成功', fs.existsSync(path.join(distDir, 'index.html')))
    const imageChunk = findImageChunk(distDir)
    console.log(`[image-preview] image 组件 chunk：${imageChunk}`)

    const port = await findFreePort()
    const base = `http://127.0.0.1:${port}`
    const { child: previewChild } = startPreview(port)
    await waitForServerReady(base)

    let browser: Browser | null = null
    let cleanupOk = true
    try {
      browser = await chromium.launch()

      /* ── 1. 无 JS 上下文：SSR 基线（原生 img 可见、图片真实加载） ── */
      {
        const ctx = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1280, height: 900 } })
        const page = await ctx.newPage()
        const svgStatus = new Map<string, number>()
        page.on('response', (response) => {
          const url = new URL(response.url())
          if (/^\/img-[abc]\.svg$/.test(url.pathname)) svgStatus.set(url.pathname, response.status())
        })
        await page.goto(`${base}/`, { waitUntil: 'load' })
        await sleep(400)
        const html = await page.content()
        check('无 JS：SSR HTML 不含 oas-image 标签（保持原生 img）', !html.includes('<oas-image'))
        const imgCount = await page.locator('main.docs-content img').count()
        check('无 JS：正文原生 img 数量恰 3', imgCount === 3, `count=${imgCount}`)
        const box = await page.locator('main.docs-content img[src="/img-a.svg"]').first().boundingBox()
        check(
          '无 JS：普通图布局盒可见且宽 ≈480（±8）',
          box !== null && box.width > 100 && Math.abs(box.width - 480) <= 8 && box.height > 80,
          box ? `width=${Math.round(box.width)} height=${Math.round(box.height)}` : 'null',
        )
        for (const name of ['img-a', 'img-b', 'img-c']) {
          check(`无 JS：/${name}.svg 真实加载 200`, svgStatus.get(`/${name}.svg`) === 200, `status=${svgStatus.get(`/${name}.svg`)}`)
        }
        await ctx.close()
      }

      /* ── 2-5. JS 桌面上下文：按页懒加载 / 替换规则 / 预览交互 / SPA ── */
      const consoleIssues: string[] = []
      {
        const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } })
        const page = await ctx.newPage()
        page.on('console', (message) => {
          if (message.type() !== 'error' && message.type() !== 'warning') return
          const location = message.location()?.url ?? ''
          if (location.includes('favicon')) return
          consoleIssues.push(`[${message.type()}] ${message.text()} @ ${location}`)
        })
        page.on('pageerror', (error) => consoleIssues.push(`[pageerror] ${error.message}`))
        /** 页内已加载 JS 资源名（performance entries，免疫 CDP 事件投递延迟）。 */
        const jsResources = () => page.evaluate(
          () => performance.getEntriesByType('resource').map((e) => e.name.split('/').pop() ?? ''),
        )

        // 纯文字页：不加载 image 组件
        await page.goto(`${base}/plain`, { waitUntil: 'networkidle' })
        await sleep(1200) // 让 idle 预取（command / back-top 等）也跑完
        const plainDefined = await page.evaluate(() => customElements.get('oas-image') === undefined)
        check('纯文字页：oas-image 未定义（组件按页懒加载）', plainDefined)
        const plainResources = await jsResources()
        check('纯文字页：image chunk 零请求', !plainResources.includes(imageChunk),
          `jsResources=${plainResources.length}`)

        // SPA 换页到含图首页：按需加载并增强。
        // 注意时序：路由 pushState 先改 pathname，DOM 交换经 startViewTransition 异步进行
        // （约 60ms 后），增强替换又依赖动态 import（再 ~40ms）——所以分两步等：
        // 先等「pathname + 新页 h1 内容标记」（证明新内容已换入），再等「增强完成」。
        await page.evaluate(() => { (window as unknown as Record<string, string>).__spaKept = 'kept' })
        await page.click('#docs-nav-desktop a.oas-sidenav-link[href="/"]')
        await page.waitForFunction(
          () => location.pathname === '/' && document.querySelector('main.docs-content h1')?.textContent?.includes('首页图片预览') === true,
          null,
          { timeout: 15_000 },
        )
        await page.waitForFunction(
          () => document.querySelectorAll('main.docs-content oas-image.docs-md-image[preview]').length === 1
            && document.querySelectorAll('main.docs-content img[src="/img-a.svg"]').length === 0,
          null,
          { timeout: 15_000 },
        )
        check('SPA 换页后 oas-image 组件按需定义', await page.evaluate(() => customElements.get('oas-image') !== null))
        const hitResources = await jsResources()
        check('含图页：image chunk 已加载', hitResources.includes(imageChunk))
        const spaKept = await page.evaluate(() => (window as unknown as Record<string, string>).__spaKept === 'kept')
        check('window 标记保留（SPA 换页非整页刷新）', spaKept)

        // 首页增强元素细节（html 字段异常时辅助定位）
        const diag = await page.evaluate(() => {
          const main = document.querySelector('main.docs-content')
          const el = main?.querySelector('oas-image.docs-md-image')
          const linkImg = main?.querySelector('a[href="/guide/getting-started"] img[src="/img-b.svg"]') ?? null
          const demoImg = document.querySelector('oaspress-demo img[src="/img-c.svg"]')
          return {
            enhancedCount: main?.querySelectorAll('oas-image.docs-md-image[preview]').length ?? 0,
            elHtml: el ? el.outerHTML.slice(0, 160) : null,
            plainImgGone: (main?.querySelectorAll('img[src="/img-a.svg"]').length ?? 0) === 0,
            linkImgInAnchor: linkImg !== null && linkImg.closest('a') !== null,
            demoImgNative: demoImg !== null && demoImg.tagName === 'IMG',
            mainWidth: main?.clientWidth ?? 0,
          }
        })
        check(
          '首页：合格图替换为 oas-image.docs-md-image[preview] 数量恰 1',
          diag.enhancedCount === 1,
          `count=${diag.enhancedCount} html=${diag.elHtml ?? 'null'}`,
        )
        check('首页：普通原生图已被替换（img[src=img-a] 归零）', diag.plainImgGone)
        check('首页：链接内图片保持原生 img 且仍在 <a> 内', diag.linkImgInAnchor)
        check('首页：示例块内图片保持原生 img', diag.demoImgNative)

        const box = await page.locator('main.docs-content oas-image.docs-md-image').boundingBox()
        check(
          '增强后显示宽度与原 img（480px）差 ≤8px、不超正文列宽、高度不塌陷',
          box !== null
            && Math.abs(box.width - 480) <= 8
            && box.width <= diag.mainWidth + 1
            && box.height > 80,
          box ? `width=${Math.round(box.width)} mainWidth=${diag.mainWidth} height=${Math.round(box.height)}` : 'null',
        )

        // 预览浮层：真鼠标点击打开
        await page.evaluate(() => {
          ;(window as unknown as Record<string, unknown>).__previewEvents = []
          document.addEventListener('oas-preview-change', (event) => {
            const events = (window as unknown as { __previewEvents: Array<{ open: boolean }> }).__previewEvents
            events.push({ open: Boolean((event as CustomEvent).detail?.open) })
          })
        })
        await page.locator('main.docs-content oas-image.docs-md-image').click()
        await page.waitForFunction(
          () => document.querySelector('main.docs-content oas-image.docs-md-image')?.hasAttribute('preview-open') === true
            && document.querySelector('[data-oas-image-preview-portal]') !== null,
          null,
          { timeout: 5000 },
        )
        const openedEvents = await page.evaluate(() => (window as unknown as { __previewEvents: Array<{ open: boolean }> }).__previewEvents.some((e) => e.open === true))
        check('点击打开预览：宿主 preview-open + body portal + 事件 open:true', openedEvents)
        const toolbar = await page.evaluate(() => {
          const portal = document.querySelector('[data-oas-image-preview-portal]') as (HTMLElement & { shadowRoot: ShadowRoot | null }) | null
          const close = portal?.shadowRoot?.querySelector('[part="preview-close"]')
          return { hasClose: close !== null, visible: close !== null && !(close as HTMLElement).hasAttribute('hidden') }
        })
        check('预览打开态：工具栏关闭按钮在场可见', toolbar.hasClose && toolbar.visible)

        // 截图：预览浮层打开态（light）
        await page.screenshot({ path: path.join(SHOTS, 'preview-overlay-open.png'), fullPage: false })

        // 放大：预览图 transform 变 scale(1.5)，舞台带 zoomed 类
        await page.evaluate(() => {
          const portal = document.querySelector('[data-oas-image-preview-portal]') as (HTMLElement & { shadowRoot: ShadowRoot | null }) | null
          ;(portal?.shadowRoot?.querySelector('[part="preview-zoom-in"]') as HTMLElement | null)?.click()
        })
        await page.waitForFunction(
          () => {
            const portal = document.querySelector('[data-oas-image-preview-portal]') as (HTMLElement & { shadowRoot: ShadowRoot | null }) | null
            const img = portal?.shadowRoot?.querySelector('[part="preview-image"]') as HTMLElement | null
            return img?.style.transform.includes('scale(1.5)') === true
          },
          null,
          { timeout: 5000 },
        )
        const stageZoomed = await page.evaluate(() => {
          const portal = document.querySelector('[data-oas-image-preview-portal]') as (HTMLElement & { shadowRoot: ShadowRoot | null }) | null
          const stage = portal?.shadowRoot?.querySelector('[part="preview-stage"]')
          return stage?.classList.contains('zoomed') === true
        })
        check('预览缩放：preview-image transform scale(1.5) 且舞台 zoomed', stageZoomed)

        // Esc 关闭
        await page.keyboard.press('Escape')
        await page.waitForFunction(
          () => document.querySelector('[data-oas-image-preview-portal]') === null
            && document.querySelector('main.docs-content oas-image.docs-md-image')?.hasAttribute('preview-open') === false,
          null,
          { timeout: 5000 },
        )
        const closedEvents = await page.evaluate(() => (window as unknown as { __previewEvents: Array<{ open: boolean }> }).__previewEvents.some((e) => e.open === false))
        check('Esc 关闭预览：portal 拆除 + 事件 open:false', closedEvents)

        // SPA 到第二个含图页（同样分两步等：内容标记 → 增强完成）
        await page.click('#docs-nav-desktop a.oas-sidenav-link[href="/guide/getting-started"]')
        await page.waitForFunction(
          () => location.pathname === '/guide/getting-started'
            && document.querySelector('main.docs-content h1')?.textContent?.includes('图片指南') === true,
          null,
          { timeout: 15_000 },
        )
        await page.waitForFunction(
          () => document.querySelectorAll('main.docs-content oas-image.docs-md-image[preview]').length === 1
            && document.querySelectorAll('main.docs-content img[src="/img-b.svg"]').length === 0,
          null,
          { timeout: 15_000 },
        )
        const secondPageDom = await page.evaluate(() => ({
          enhancedCount: document.querySelectorAll('main.docs-content oas-image.docs-md-image[preview]').length,
          nativeGone: (document.querySelectorAll('main.docs-content img[src="/img-b.svg"]').length ?? 0) === 0,
          spaKept: (window as unknown as Record<string, string>).__spaKept === 'kept',
        }))
        check(
          '第二含图页（SPA）：同样增强且 window 标记保留',
          secondPageDom.enhancedCount === 1 && secondPageDom.nativeGone && secondPageDom.spaKept,
          JSON.stringify(secondPageDom),
        )
        await page.locator('main.docs-content oas-image.docs-md-image').click()
        await page.waitForFunction(
          () => document.querySelector('main.docs-content oas-image.docs-md-image')?.hasAttribute('preview-open') === true,
          null,
          { timeout: 5000 },
        )
        check('第二含图页：点击可打开预览', true)
        await page.keyboard.press('Escape')
        await page.waitForFunction(
          () => document.querySelector('main.docs-content oas-image.docs-md-image')?.hasAttribute('preview-open') === false,
          null,
          { timeout: 5000 },
        )
        check('第二含图页：Esc 可关闭预览', true)

        // 首屏直载路径（fresh page）：启动即增强 + 亮暗截图 + axe 扫描
        const directPage = await ctx.newPage()
        directPage.on('console', (message) => {
          if (message.type() !== 'error' && message.type() !== 'warning') return
          const location = message.location()?.url ?? ''
          if (location.includes('favicon')) return
          consoleIssues.push(`[${message.type()}] ${message.text()} @ ${location}`)
        })
        directPage.on('pageerror', (error) => consoleIssues.push(`[pageerror] ${error.message}`))
        await directPage.goto(`${base}/`, { waitUntil: 'networkidle' })
        await directPage.waitForFunction(
          () => document.querySelectorAll('main.docs-content oas-image.docs-md-image').length === 1,
          null,
          { timeout: 10_000 },
        )
        check('首屏直载路径：启动即完成增强', true)
        await sleep(400)
        await directPage.screenshot({ path: path.join(SHOTS, 'enhanced-page-light.png'), fullPage: false })
        const lightAxe = await new AxeBuilder({ page: directPage }).withTags(AXE_TAGS).analyze()
        check('axe 亮色（增强后页面）：0 violation', lightAxe.violations.length === 0,
          lightAxe.violations.map((v) => `${v.id}(${v.nodes.length})`).join(', ') || 'clean')
        await directPage.evaluate(() => document.documentElement.classList.add('dark'))
        await sleep(400)
        await directPage.screenshot({ path: path.join(SHOTS, 'enhanced-page-dark.png'), fullPage: false })
        const darkAxe = await new AxeBuilder({ page: directPage }).withTags(AXE_TAGS).analyze()
        check('axe 暗色（增强后页面）：0 violation', darkAxe.violations.length === 0,
          darkAxe.violations.map((v) => `${v.id}(${v.nodes.length})`).join(', ') || 'clean')
        await directPage.close()

        // 移动端 390×844：无横向溢出、宽度受列宽约束
        const mobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 } })
        const mobilePage: Page = await mobileCtx.newPage()
        await mobilePage.goto(`${base}/`, { waitUntil: 'networkidle' })
        await mobilePage.waitForFunction(
          () => document.querySelectorAll('main.docs-content oas-image.docs-md-image').length === 1,
          null,
          { timeout: 10_000 },
        )
        const overflow = await mobilePage.evaluate(
          () => Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
        )
        const mBox = await mobilePage.locator('main.docs-content oas-image.docs-md-image').boundingBox()
        const mMain = await mobilePage.evaluate(() => document.querySelector('main.docs-content')?.clientWidth ?? 0)
        // 整页溢出与增强无关（链接内/示例块内未接管的图保持原生行为，与无 JS 基线一致），
        // 本门禁只针对增强后的宿主：受 max-inline-size 约束收缩到列宽、盒不超视口
        check(
          '移动端 390：增强图受 max-inline-size 约束（宽 ≤ 正文列宽、盒不超视口、不塌陷）',
          mBox !== null
            && mBox.width > 100
            && mBox.width <= mMain + 1
            && mBox.x >= 0
            && mBox.x + mBox.width <= 391
            && mBox.height > 60,
          `overflow(全页)=${overflow}px width=${mBox ? Math.round(mBox.width) : 'null'} x=${mBox ? Math.round(mBox.x) : '-'} mainWidth=${mMain}`,
        )
        check('移动端 390：整页（含链接内图与示例内图经基线 max-inline-size 限宽后）横向溢出为 0', overflow === 0, `overflow=${overflow}px`)
        await mobileCtx.close()
        await ctx.close()
      }

      check('console 全程 0 error / 0 warning（favicon 噪声除外）', consoleIssues.length === 0, consoleIssues.slice(0, 3).join(' | '))

      for (const shot of ['preview-overlay-open.png', 'enhanced-page-light.png', 'enhanced-page-dark.png']) {
        check(`截图落盘：${shot}`, fs.existsSync(path.join(SHOTS, shot)))
      }
    } finally {
      await stopServer(previewChild)
      try { fs.unlinkSync(path.join(TMP, 'node_modules')) } catch { /* 已不存在 */ }
      // Windows 句柄释放有延迟（被杀进程 CWD 句柄 / 杀软与索引器扫描新产物），
      // 长窗口重试删除；最终仍失败则逐项诊断定位占用者
      let cleaned = false
      for (let attempt = 0; attempt < 15 && !cleaned; attempt++) {
        try {
          fs.rmSync(TMP, { recursive: true, force: true })
        } catch {
          // 重试窗口内忽略，最后一次统一报告
        }
        cleaned = !fs.existsSync(TMP)
        if (!cleaned) await sleep(2000)
      }
      if (!cleaned) {
        const walk = (dir: string, depth: number) => {
          for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name)
            if (entry.isDirectory()) {
              if (depth < 3) walk(full, depth + 1)
              try { fs.rmdirSync(full) } catch (e) { console.log(`[image-preview] 占用诊断(目录): ${full} → ${(e as Error).message}`) }
            } else {
              try { fs.unlinkSync(full) } catch (e) { console.log(`[image-preview] 占用诊断(文件): ${full} → ${(e as Error).message}`) }
            }
          }
        }
        try { walk(TMP, 0); fs.rmdirSync(TMP); cleaned = !fs.existsSync(TMP) } catch (e) { console.log(`[image-preview] 占用诊断(根): ${(e as Error).message}`) }
        cleaned = !fs.existsSync(TMP)
      }
      const sharedIntact = fs.existsSync(path.join(ROOT, 'docs', 'node_modules', '@oas-ui', 'theme'))
        && fs.existsSync(path.join(ROOT, 'docs', 'node_modules', '@oas-ui', 'ui', 'dist', 'data', 'image', 'index.js'))
      console.log(`[image-preview] 临时目录清理=${cleaned}，共享依赖完好=${sharedIntact}，截图目录=${SHOTS}`)
      if (!cleaned || !sharedIntact) cleanupOk = false
    }

    // 清场核验裁决（finally 之后：不吞原始异常）
    if (!cleanupOk) throw new Error('[image-preview] 清场核验失败：临时目录未删净或共享依赖受损')
  })
})
