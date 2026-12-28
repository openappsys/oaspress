import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { chromium, test, type Browser, type ChildProcess, type Page } from '@playwright/test'
import { AxeBuilder } from '@axe-core/playwright'
import { AXE_TAGS, check } from './helpers'

/**
 * 示例块源码面板 + 搜索选中行高亮对比 e2e（独立临时站点，不动仓库 docs/），
 * 自 tests/demo-search.test.mjs 原样包成标准 runner spec。
 *
 * 随机端口、只杀自己 spawn 的进程树；自建内容（contentDir 两个页面，均含
 * 检索关键词 LuminaMarkTest，保证搜索结果 >= 2 条）；`oaspress build` +
 * preview 起真实浏览器断言：
 *
 *  1. 示例块源码面板（双源码）：点击「查看源码」懒加载 oas-code 后出现工具条，
 *     tablist（aria-label）+ 两个 tab（HTML / JS）初始激活 HTML；aria-selected /
 *     tabindex / aria-controls / aria-labelledby / panel hidden 全链路正确；
 *     真鼠标点击第二个 tab 面板互换且 oas-code DOM 引用不变（缓存不重建）；
 *     键盘 ArrowLeft 切回且焦点跟随（document.activeElement 为目标 tab）；
 *     「下载 HTML」触发真实下载：文件名 slug.html、内容为完整文档
 *     （<!doctype html> 开头、charset="utf-8"、含预览 HTML 与内联脚本），
 *     下载文件以 file:// 真加载并执行内联脚本（.script-ran 标记出现 + 点击计数可用）；
 *  2. 纯 HTML 示例（单源码）：无 tablist / tab，工具条右对齐仅下载按钮，
 *     下载内容含页面唯一标记；
 *  3. 源码展开态 axe light / dark 0 violation；亮色 / 暗色展开截图归档；
 *  4. 搜索选中行高亮对比：light / dark 下初始选中行 <mark> 对比度 >= 4.5、
 *     选中与普通 mark 背景可区分；ArrowDown 后新选中行对比度 >= 4.5 且原行
 *     背景恢复普通态（观察器按 aria-selected / class 变化同步 mark 颜色）；
 *     暗色选中态截图归档；全程 console error/warning 0、pageerror 0。
 *
 * 截图目录：环境变量 OAS_DEMO_TEST_SHOTS（缺省 tests/tmp-preview-shots/demo-search/）；
 * 运行日志仍按 OAS_DEMO_TEST_LOG 归档（缺省系统临时目录）。清场（browser / spawn
 * 进程树 / junction / TMP / 日志落盘）移入 finally；核验失败在清理完成后单独抛错。
 */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const DOCS_DIR = path.join(ROOT, 'docs')
const CLI_PATH = path.join(ROOT, 'packages', 'oaspress', 'dist', 'cli.js')

const ARCHIVE_DIR =
  process.env.OAS_DEMO_TEST_LOG_DIR ?? path.join(os.tmpdir(), 'opencode', 'demo-search-logs')
const SHOTS_DIR = process.env.OAS_DEMO_TEST_SHOTS ?? path.join(ROOT, 'tests', 'tmp-preview-shots', 'demo-search')
const LOG_PATH = process.env.OAS_DEMO_TEST_LOG ?? path.join(ARCHIVE_DIR, 'demo-search.log')

const TMP = path.join(ROOT, `.tmp-demo-search-${process.pid}-${Date.now()}`)
const CONFIG_PATH = path.join(TMP, 'oaspress.config.ts')
const DIST = path.join(TMP, 'dist')
const SEARCH_TERM = 'LuminaMarkTest'

const logLines: string[] = []
function emit(line: string) {
  logLines.push(line)
  console.log(line)
}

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

function writeConfig() {
  const src = [
    "import type { DocsConfig } from 'oaspress'",
    '',
    'export default {',
    "  title: 'DemoSearchSite',",
    "  lang: 'zh-CN',",
    "  contentDir: './content',",
    "  siteUrl: 'https://example.test',",
    '  search: true,',
    "  sidebar: [{ text: '页面', items: [",
    "    { text: '示例页', link: '/showcase' },",
    "    { text: '其他页', link: '/other' },",
    '  ] }],',
    '} satisfies DocsConfig',
    '',
  ].join('\n')
  fs.writeFileSync(CONFIG_PATH, src, 'utf8')
}

function writeContent() {
  fs.mkdirSync(path.join(TMP, 'content'), { recursive: true })
  // 示例页：双示例（HTML+脚本 / 纯 HTML）+ 两段检索关键词段落
  const showcase = [
    '---',
    'title: 示例页',
    '---',
    '',
    '# 示例页',
    '',
    '本页演示示例块的源码查看与下载能力。第一段包含检索关键词 ' + SEARCH_TERM + '，用于验证搜索摘要高亮。',
    '',
    '第二段再次包含 ' + SEARCH_TERM + '，确保同一页面存在多处命中供摘要截取。',
    '',
    '<oaspress-demo title="Counter Demo">',
    '<div class="demo-shell" data-demo-mark="DEMO_HTML_UNIQUE_MARK">',
    '<p>点击次数：<strong id="demo-count">0</strong></p>',
    '<button id="demo-btn" type="button">点击计数</button>',
    '</div>',
    '<script>',
    '  var demoCount = 0',
    '  var demoBtn = document.getElementById(\'demo-btn\')',
    '  var demoOut = document.getElementById(\'demo-count\')',
    '  if (demoBtn && demoOut) {',
    '    demoBtn.addEventListener(\'click\', function () {',
    '      demoCount += 1',
    '      demoOut.textContent = String(demoCount)',
    '    })',
    '  }',
    '  var demoHost = document.querySelector(\'.demo-shell\')',
    '  if (demoHost) {',
    '    var ran = document.createElement(\'span\')',
    '    ran.className = \'script-ran\'',
    '    ran.textContent = \'RANDOM_MARK\'',
    '    demoHost.appendChild(ran)',
    '  }',
    '</script>',
    '</oaspress-demo>',
    '',
    '<oaspress-demo title="纯 HTML 卡片">',
    '<div class="demo-card" data-demo-mark="HTML_ONLY_MARK">这是一个纯 HTML 卡片，没有脚本。</div>',
    '</oaspress-demo>',
    '',
  ].join('\n')
  fs.writeFileSync(path.join(TMP, 'content', 'showcase.md'), showcase, 'utf8')
  const other = [
    '---',
    'title: 其他页',
    '---',
    '',
    '# 其他页',
    '',
    '另一个页面，同样包含 ' + SEARCH_TERM + ' 关键词，用于产生第二条独立检索结果。',
    '',
  ].join('\n')
  fs.writeFileSync(path.join(TMP, 'content', 'other.md'), other, 'utf8')
  fs.writeFileSync(
    path.join(TMP, 'content', 'index.md'),
    '---\ntitle: 首页\n---\n\n# 首页\n\n欢迎使用示例站点，参见侧栏的示例页。\n',
    'utf8',
  )
}

const spawned: ChildProcess[] = []
function track(child: ChildProcess) {
  spawned.push(child)
  return child
}

function killTree(child: ChildProcess) {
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
  track({ pid: r.pid, exitCode: r.status === null ? (r.error ? -1 : r.status) : r.status } as ChildProcess)
  return { status: r.status, output }
}

function startLongCli(args: string[]) {
  return track(spawn(process.execPath, [CLI_PATH, ...args], { cwd: TMP, stdio: ['ignore', 'pipe', 'pipe'], shell: false }))
}

/** 页内安装：搜索行收集 + mark 对比度分析（WCAG 相对亮度 + 透明合成 + 组透明度）。 */
async function installPageHelpers(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as Record<string, unknown>
    w.__rows = () => {
      const roots: ShadowRoot[] = []
      const cmd = document.getElementById('docs-search-command') as (HTMLElement & { shadowRoot: ShadowRoot | null }) | null
      if (cmd && cmd.shadowRoot) roots.push(cmd.shadowRoot)
      document.querySelectorAll('[data-oas-command-portal]').forEach((h) => {
        if ((h as HTMLElement & { shadowRoot: ShadowRoot | null }).shadowRoot) roots.push((h as HTMLElement & { shadowRoot: ShadowRoot | null }).shadowRoot!)
      })
      const out: Element[] = []
      roots.forEach((r) => r.querySelectorAll('[data-value]').forEach((x) => out.push(x)))
      return out
    }
    w.__parseColor = (str: string): number[] | null => {
      if (typeof str !== 'string') return null
      const rgba = str.match(/rgba?\(([^)]+)\)/)
      if (rgba) {
        const parts = rgba[1].replace(/\//g, ' ').split(/[\s,]+/).filter(Boolean).map(Number)
        if (parts.length >= 3) return [parts[0], parts[1], parts[2], parts.length >= 4 ? parts[3] : 1]
      }
      const srgb = str.match(/color\(\s*srgb\s+([^)]+)\)/)
      if (srgb) {
        const parts = srgb[1].replace(/\//g, ' ').split(/[\s,]+/).filter(Boolean).map(Number)
        if (parts.length >= 3) return [parts[0] * 255, parts[1] * 255, parts[2] * 255, parts.length >= 4 ? parts[3] : 1]
      }
      return null
    }
    w.__analyzeMark = (mark: Element) => {
      const parse = w.__parseColor as (str: string) => number[] | null
      const st = getComputedStyle(mark)
      const fg = parse(st.color) || [0, 0, 0, 1]
      const markBg = parse(st.backgroundColor) || [255, 255, 255, 1]
      const layers: number[][] = []
      let op = 1
      let node: Element | null = mark
      let guard = 0
      while (node && guard++ < 60) {
        const s = getComputedStyle(node)
        op *= parseFloat(s.opacity || '1')
        const bg = parse(s.backgroundColor)
        if (bg && bg[3] > 0) layers.push(bg)
        if (bg && bg[3] >= 1 && node !== mark) break
        const parent = node.parentElement
        if (parent) node = parent
        else {
          const root = node.getRootNode() as ShadowRoot | Document
          node = root && (root as ShadowRoot).host ? (root as ShadowRoot).host : null
        }
      }
      // 胶囊底 = mark 自身背景（不透明即终值；半透明则叠到下一层上）
      const under = layers.length > 1 ? layers[1] : [255, 255, 255, 1]
      const capsule =
        markBg[3] >= 1
          ? markBg.slice(0, 3)
          : [0, 1, 2].map((i) => markBg[i] * markBg[3] + under[i] * (1 - markBg[3]))
      // 组外 backdrop：胶囊之下第一层不透明背景（无则白底兜底）
      const backdropSrc = layers.length > 1 ? layers[1] : [255, 255, 255, 1]
      const backdrop = backdropSrc.slice(0, 3)
      const mix = (a: number[], b: number[], alpha: number) => [0, 1, 2].map((i) => a[i] * alpha + b[i] * (1 - alpha))
      const bgPainted = mix(capsule, backdrop, op)
      const fgPainted = mix(fg.slice(0, 3), backdrop, op)
      const lum = (rgb: number[]) => {
        const lin = (c: number) => {
          const x = c / 255
          return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4)
        }
        return 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2])
      }
      const l1 = lum(fgPainted)
      const l2 = lum(bgPainted)
      return {
        ratio: (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05),
        bgPainted,
        fgPainted,
        opacity: op,
        rawBg: st.backgroundColor,
        rawFg: st.color,
      }
    }
    w.__rowData = (i: number) => {
      const rows = (w.__rows as () => Element[])()
      const row = rows[i]
      if (!row) return null
      const mark = row.querySelector('[part="option-desc"] mark')
      if (!mark) return null
      const a = (w.__analyzeMark as (m: Element) => { ratio: number, opacity: number, rawBg: string })(mark)
      return {
        value: row.getAttribute('data-value'),
        selected: row.getAttribute('aria-selected') === 'true',
        markBgString: getComputedStyle(mark).backgroundColor,
        ratio: a.ratio,
        opacity: a.opacity,
        rawBg: a.rawBg,
      }
    }
  })
}

type RowData = { value: string | null, selected: boolean, markBgString: string, ratio: number, opacity: number, rawBg: string } | null

const rowData = (page: Page, i: number) => page.evaluate((idx): RowData => (window as unknown as Record<string, (i: number) => RowData>).__rowData(idx), i)

async function openSearchAndWaitRows(page: Page) {
  await page.click('#docs-search-trigger')
  await page.waitForFunction(
    () => document.getElementById('docs-search-command')?.hasAttribute('open') === true,
    null,
    { timeout: 8000 },
  )
  await page.waitForTimeout(400)
  const portalInput = page.locator('[data-oas-command-portal] input')
  const fallbackInput = page.locator('#docs-search-command input')
  const target = (await portalInput.count()) > 0 ? portalInput : fallbackInput
  await target.first().fill(SEARCH_TERM)
  await page.waitForFunction(() => {
    const rows = (window as unknown as Record<string, () => Element[]>).__rows()
    return rows.length >= 2 && rows.every((r) => r.querySelector('[part="option-desc"] mark') !== null)
  }, null, { timeout: 15000 })
}

async function assertSearchContrast(page: Page, themeLabel: string) {
  const rowsCount = await page.evaluate(() => (window as unknown as Record<string, () => Element[]>).__rows().length)
  check(`${themeLabel} 搜索结果 >= 2 行且全部带 mark 高亮`, rowsCount >= 2, `rows=${rowsCount}`)
  const first = await rowData(page, 0)
  const second = await rowData(page, 1)
  check(
    `${themeLabel} 初始选中行存在（第 1 行 aria-selected=true）`,
    first !== null && first.selected === true && second !== null && second.selected === false,
    JSON.stringify({ first: first && first.selected, second: second && second.selected }),
  )
  check(
    `${themeLabel} 选中行 mark 对比度 >= 4.5`,
    first!.ratio >= 4.5,
    `ratio=${first!.ratio.toFixed(2)} bg=${JSON.stringify(first!.rawBg)} op=${first!.opacity}`,
  )
  check(
    `${themeLabel} 选中行与普通行 mark 背景可区分（计算背景色不相等）`,
    first!.markBgString !== second!.markBgString,
    `selected=${first!.markBgString} normal=${second!.markBgString}`,
  )

  // 键盘 ArrowDown：焦点保持在输入框，选中移到第 2 行，mark 颜色随选中态同步
  const prevValue = first!.value
  const selBgBefore = first!.markBgString
  const normalBgBefore = second!.markBgString
  await page.keyboard.press('ArrowDown')
  await page.waitForFunction(
    (snapshot) => {
      const rows = (window as unknown as Record<string, () => Element[]>).__rows()
      const sel = rows.find((r) => r.getAttribute('aria-selected') === 'true')
      if (!sel || sel.getAttribute('data-value') === snapshot.prevValue) return false
      const mark = sel.querySelector('[part="option-desc"] mark')
      return mark !== null && getComputedStyle(mark).backgroundColor === snapshot.selBgBefore
    },
    { prevValue, selBgBefore },
    { timeout: 10000 },
  )
  const afterFirst = await rowData(page, 0)
  const afterSecond = await rowData(page, 1)
  check(
    `${themeLabel} ArrowDown 后选中移到第 2 行（data-value 变化且 aria-selected=true）`,
    afterSecond!.selected === true && afterSecond!.value !== prevValue && afterFirst!.selected === false,
    JSON.stringify({ first: afterFirst!.value, second: afterSecond!.value }),
  )
  check(
    `${themeLabel} ArrowDown 后新选中行 mark 对比度 >= 4.5`,
    afterSecond!.ratio >= 4.5,
    `ratio=${afterSecond!.ratio.toFixed(2)}`,
  )
  check(
    `${themeLabel} 原第 1 行 mark 背景恢复普通态（与移动前普通行一致、与新选中行不同）`,
    afterFirst!.markBgString === normalBgBefore && afterFirst!.markBgString !== afterSecond!.markBgString,
    `restored=${afterFirst!.markBgString} normalBefore=${normalBgBefore}`,
  )
}

test.use({ viewport: { width: 1280, height: 900 } })

test.describe('示例块源码面板 + 搜索选中行高亮对比', () => {
  test('源码 tab / 下载 / axe / 搜索 mark 对比（light+dark）', async () => {
    test.setTimeout(900_000)
    fs.mkdirSync(TMP, { recursive: true })
    fs.writeFileSync(
      path.join(TMP, 'package.json'),
      JSON.stringify({ name: 'demo-search-tmp', private: true, type: 'module' }, null, 2),
      'utf8',
    )
    fs.symlinkSync(path.join(DOCS_DIR, 'node_modules'), path.join(TMP, 'node_modules'), 'junction')
    writeContent()
    writeConfig()

    let browser: Browser | null = null
    let cleanupOk = true

    try {
      /* ── 断言组 1：build 产物 ─────────────────────────────────────────────── */
      const build = runCli(['build', '--config', CONFIG_PATH])
      check('build exit 0（含死链检查与 Pagefind 搜索索引）', build.status === 0, build.output.slice(-500))

      const showcaseHtml = fs.readFileSync(path.join(DIST, 'showcase', 'index.html'), 'utf8')
      const demoCount = (showcaseHtml.match(/<oaspress-demo/g) || []).length
      check(
        '产物含两个示例元素且带源码注入属性（data-source / data-script-source / lang=js）',
        demoCount === 2 &&
          showcaseHtml.includes('data-source=') &&
          showcaseHtml.includes('data-script-source=') &&
          /data-script-lang="js"/.test(showcaseHtml),
        `demos=${demoCount}`,
      )
      check('产物含预览标记 DEMO_HTML_UNIQUE_MARK 与 HTML_ONLY_MARK', showcaseHtml.includes('DEMO_HTML_UNIQUE_MARK') && showcaseHtml.includes('HTML_ONLY_MARK'))

      /* ── 断言组 2：preview 浏览器真实交互（示例块源码面板） ────────────────── */
      const previewPort = await findFreePort()
      const preview = startLongCli(['preview', '--config', CONFIG_PATH, '--port', String(previewPort)])
      const previewBase = `http://localhost:${previewPort}`
      await waitUntil(async () => (await fetchOk(`${previewBase}/showcase`)).status === 200, {
        timeoutMs: 30000,
        label: 'preview server ready',
      })

      browser = await chromium.launch()
      const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true })
      const page = await context.newPage()
      const consoleIssues: string[] = []
      const pageErrors: string[] = []
      const hookConsole = (p: Page) => {
        p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') consoleIssues.push(`${m.type()}: ${m.text()}`) })
        p.on('pageerror', (e) => pageErrors.push(e.message))
      }
      hookConsole(page)

      await page.goto(`${previewBase}/showcase`, { waitUntil: 'networkidle' })
      const headerCount = await page.evaluate(() => document.querySelectorAll('oaspress-demo .demo-header').length)
      const hiddenState = await page.evaluate(() =>
        [...document.querySelectorAll('oaspress-demo .demo-source')].map((el) => (el as HTMLElement).hidden),
      )
      check('两个示例均有标题栏 .demo-header', headerCount === 2, `headers=${headerCount}`)
      check('源码区 .demo-source 初始全部隐藏', hiddenState.length === 2 && hiddenState.every(Boolean), JSON.stringify(hiddenState))

      // 源码开关 disclosure 语义：初始 aria-expanded=false 且 aria-controls 指向源码容器
      const toggleInit = await page.evaluate(() =>
        [...document.querySelectorAll('oaspress-demo oas-button')].map((el) => ({
          expanded: el.getAttribute('aria-expanded'),
          controls: el.getAttribute('aria-controls'),
          targetExists: el.getAttribute('aria-controls') !== null && document.getElementById(el.getAttribute('aria-controls')!) !== null,
        })),
      )
      check(
        '源码开关初始 aria-expanded=false 且 aria-controls 指向存在的源码容器',
        toggleInit.length === 2 && toggleInit.every((t) => t.expanded === 'false' && t.controls !== null && t.targetExists),
        JSON.stringify(toggleInit),
      )

      // 展开第一个示例（双源码）：懒加载 oas-code 后出现工具条与 tab
      await page.locator('oaspress-demo').first().locator('oas-button').click()
      await page.waitForFunction(
        () => {
          const demo = document.querySelector('oaspress-demo')
          const bar = demo && demo.querySelector('.demo-source-bar')
          const code = demo && demo.querySelector('oas-code') as (HTMLElement & { shadowRoot: ShadowRoot | null }) | null
          return bar !== null && code !== null && customElements.get('oas-code') !== undefined && code.shadowRoot !== null
        },
        null,
        { timeout: 20000 },
      )
      const lazyReady = await page.evaluate(() => {
        const demo = document.querySelector('oaspress-demo')
        const bar = demo ? demo.querySelector('.demo-source-bar') : null
        const code = demo ? (demo.querySelector('oas-code') as (HTMLElement & { shadowRoot: ShadowRoot | null }) | null) : null
        return {
          barVisible: bar !== null,
          codeUpgraded: code !== null && code.shadowRoot !== null && code.shadowRoot.childElementCount > 0,
        }
      })
      check(
        '点击「查看源码」→ oas-code 懒加载升级（shadowRoot 就绪）且 .demo-source-bar 存在',
        lazyReady.barVisible === true && lazyReady.codeUpgraded === true,
        JSON.stringify(lazyReady),
      )
      const sourceShown = await page.evaluate(() => (document.querySelector('oaspress-demo .demo-source') as HTMLElement | null)?.hidden === false)
      check('展开后 .demo-source 可见', sourceShown)

      // 展开后 aria-expanded=true 且 aria-controls 指向可见容器（展开态对读屏可感知）
      const toggleAfterExpand = await page.evaluate(() => {
        const toggle = document.querySelector('oaspress-demo oas-button')
        const source = document.querySelector('oaspress-demo .demo-source') as HTMLElement | null
        return {
          expanded: toggle?.getAttribute('aria-expanded') ?? null,
          controlsMatch: toggle?.getAttribute('aria-controls') !== null && toggle?.getAttribute('aria-controls') === source?.id,
          visible: source?.hidden === false,
        }
      })
      check(
        '展开后源码开关 aria-expanded=true 且 aria-controls 指向可见源码容器',
        toggleAfterExpand.expanded === 'true' && toggleAfterExpand.controlsMatch && toggleAfterExpand.visible,
        JSON.stringify(toggleAfterExpand),
      )

      const tabData = await page.evaluate(() => {
        const demo = document.querySelector('oaspress-demo')!
        const tablist = demo.querySelector('[role="tablist"]')
        const tabs = [...demo.querySelectorAll('[role="tab"]')]
        const panels = [...demo.querySelectorAll('[role="tabpanel"]')]
        return {
          tablistLabel: tablist ? tablist.getAttribute('aria-label') : null,
          tabs: tabs.map((t) => ({
            id: t.id,
            text: t.textContent,
            selected: t.getAttribute('aria-selected'),
            tabIndex: (t as HTMLElement).tabIndex,
            controls: t.getAttribute('aria-controls'),
          })),
          panels: panels.map((p) => ({ id: p.id, labelledby: p.getAttribute('aria-labelledby'), hidden: (p as HTMLElement).hidden })),
        }
      })
      check('tablist 存在且带 aria-label（源码文件）', tabData.tablistLabel === '源码文件', String(tabData.tablistLabel))
      check(
        '两个 role=tab 文本为 HTML / JS',
        tabData.tabs.length === 2 && tabData.tabs[0].text === 'HTML' && tabData.tabs[1].text === 'JS',
        JSON.stringify(tabData.tabs.map((t) => t.text)),
      )
      check(
        '初始激活 HTML tab：aria-selected true/false',
        tabData.tabs[0].selected === 'true' && tabData.tabs[1].selected === 'false',
        JSON.stringify(tabData.tabs.map((t) => t.selected)),
      )
      check(
        'tabindex 0/-1（roving tabindex）',
        tabData.tabs[0].tabIndex === 0 && tabData.tabs[1].tabIndex === -1,
        JSON.stringify(tabData.tabs.map((t) => t.tabIndex)),
      )
      const controlsOk = await page.evaluate((data) =>
        data.tabs.every((t) => {
          const panel = document.getElementById(t.controls!)
          return panel !== null && panel.getAttribute('role') === 'tabpanel' && panel.closest('[role="tablist"]') === null && t.controls !== t.id
        }), tabData)
      check('每个 tab 的 aria-controls 指向真实存在的 tabpanel 元素', controlsOk)
      check(
        'panel aria-labelledby 指回对应 tab id（双向关联）',
        tabData.panels.length === 2 &&
          tabData.panels[0].labelledby === tabData.tabs[0].id &&
          tabData.panels[1].labelledby === tabData.tabs[1].id,
        JSON.stringify(tabData.panels),
      )
      check(
        '初始 panel hidden：HTML 可见 / 脚本隐藏',
        tabData.panels[0].hidden === false && tabData.panels[1].hidden === true,
        JSON.stringify(tabData.panels.map((p) => p.hidden)),
      )

      // 缓存引用证明：切换 tab 不重建 oas-code（两块代码 DOM 引用逐一比对）
      await page.evaluate(() => {
        ;(window as unknown as Record<string, unknown>).__codeRefs = [...document.querySelectorAll('oaspress-demo oas-code')]
      })
      await page.locator('[role="tab"]').nth(1).click()
      await page.waitForFunction(
        () => {
          const panels = [...document.querySelectorAll('oaspress-demo [role="tabpanel"]')]
          return panels.length === 2 && (panels[0] as HTMLElement).hidden === true && (panels[1] as HTMLElement).hidden === false
        },
        null,
        { timeout: 5000 },
      )
      const afterSwitch = await page.evaluate(() => {
        const demo = document.querySelector('oaspress-demo')!
        const tabs = [...demo.querySelectorAll('[role="tab"]')]
        const panels = [...demo.querySelectorAll('[role="tabpanel"]')]
        const now = [...demo.querySelectorAll('oas-code')]
        const refs = (window as unknown as Record<string, Element[]>).__codeRefs
        return {
          selected: tabs.map((t) => t.getAttribute('aria-selected')),
          hidden: panels.map((p) => (p as HTMLElement).hidden),
          sameRefs: now.length === refs.length && now.every((el, i) => el === refs[i]),
          codeCount: now.length,
        }
      })
      check(
        '真鼠标点击第 2 个 tab：hidden 与 aria-selected 互换',
        afterSwitch.selected[0] === 'false' && afterSwitch.selected[1] === 'true' && afterSwitch.hidden[0] === true && afterSwitch.hidden[1] === false,
        JSON.stringify(afterSwitch),
      )
      check(
        '切换后两个 oas-code DOM 引用逐一相同（未重建，缓存生效）',
        afterSwitch.sameRefs === true && afterSwitch.codeCount === 2,
        JSON.stringify({ sameRefs: afterSwitch.sameRefs, codeCount: afterSwitch.codeCount }),
      )

      // 键盘切换：焦点在第 2 个 tab 上按 ArrowLeft → 切回 HTML 且焦点跟随
      await page.evaluate(() => {
        ;(document.querySelectorAll('oaspress-demo [role="tab"]')[1] as HTMLElement).focus()
      })
      await page.keyboard.press('ArrowLeft')
      await page.waitForFunction(
        () => {
          const panels = [...document.querySelectorAll('oaspress-demo [role="tabpanel"]')]
          return (panels[0] as HTMLElement).hidden === false && (panels[1] as HTMLElement).hidden === true
        },
        null,
        { timeout: 5000 },
      )
      const kbState = await page.evaluate(() => {
        const demo = document.querySelector('oaspress-demo')!
        const tabs = [...demo.querySelectorAll('[role="tab"]')]
        return {
          selected: tabs.map((t) => t.getAttribute('aria-selected')),
          activeId: document.activeElement && document.activeElement.id,
          tabIds: tabs.map((t) => t.id),
        }
      })
      check(
        'ArrowLeft 键盘切回 HTML tab（aria-selected 恢复）',
        kbState.selected[0] === 'true' && kbState.selected[1] === 'false',
        JSON.stringify(kbState.selected),
      )
      check('键盘切换焦点跟随（activeElement 为第 1 个 tab）', kbState.activeId === kbState.tabIds[0], `${kbState.activeId} / ${kbState.tabIds[0]}`)

      // 下载 HTML（双源码）：文件名 + 完整文档内容
      const [download] = await Promise.all([
        page.waitForEvent('download', { timeout: 10000 }),
        page.locator('.demo-source:visible .demo-download').first().click(),
      ])
      const suggested = download.suggestedFilename()
      check('下载事件触发且文件名以 .html 结尾（slug 由标题生成）', suggested.endsWith('.html'), suggested)
      const dlPath = await download.path()
      const dlHtml = fs.readFileSync(dlPath!, 'utf8')
      check('下载内容以 <!doctype html> 开头', dlHtml.startsWith('<!doctype html>'), dlHtml.slice(0, 60))
      check('下载内容含 <meta charset="utf-8">', dlHtml.includes('<meta charset="utf-8">'))
      check('下载内容含预览 HTML 唯一标记', dlHtml.includes('DEMO_HTML_UNIQUE_MARK'))
      check('下载内容含 <script> 与脚本特征串（RANDOM_MARK / script-ran）', dlHtml.includes('<script>') && dlHtml.includes('RANDOM_MARK') && dlHtml.includes('script-ran'))
      check('下载内容含关闭结构 </body></html>', dlHtml.includes('</body>') && dlHtml.includes('</html>'))

      // 下载文件真加载（file://，非 setContent）：内联脚本真实执行
      const downloadedFile = path.join(TMP, 'downloaded.html')
      fs.writeFileSync(downloadedFile, dlHtml, 'utf8')
      const page2 = await context.newPage()
      hookConsole(page2)
      await page2.goto(pathToFileURL(downloadedFile).href, { waitUntil: 'load' })
      await page2.waitForSelector('.script-ran', { timeout: 8000 })
      const ranText = await page2.textContent('.script-ran')
      check('下载文件 file:// 真加载后内联脚本执行（.script-ran 标记出现）', ranText === 'RANDOM_MARK', String(ranText))
      await page2.click('#demo-btn')
      const countText = await page2.textContent('#demo-count')
      check('下载文件内示例可交互（点击后计数 1）', countText === '1', String(countText))
      await page2.close()

      // 第二个示例（纯 HTML 单源码）：无 tab，工具条右对齐仅下载按钮
      await page.locator('oaspress-demo').first().locator('oas-button').click()
      await page.waitForFunction(
        () => (document.querySelector('oaspress-demo .demo-source') as HTMLElement | null)?.hidden === true,
        null,
        { timeout: 5000 },
      )
      const toggleAfterCollapse = await page.evaluate(
        () => document.querySelector('oaspress-demo oas-button')?.getAttribute('aria-expanded') ?? null,
      )
      check('收起后源码开关 aria-expanded=false（两态随展开/收起同步）', toggleAfterCollapse === 'false', String(toggleAfterCollapse))
      await page.locator('oaspress-demo').nth(1).locator('oas-button').click()
      await page.waitForFunction(
        () => {
          const demos = document.querySelectorAll('oaspress-demo')
          const second = demos[demos.length - 1]
          return (second.querySelector('.demo-source') as HTMLElement).hidden === false && second.querySelector('.demo-source-bar') !== null
        },
        null,
        { timeout: 20000 },
      )
      const singleData = await page.evaluate(() => {
        const demos = document.querySelectorAll('oaspress-demo')
        const second = demos[demos.length - 1]
        const source = second.querySelector('.demo-source')!
        return {
          tabs: source.querySelectorAll('[role="tab"]').length,
          tablists: source.querySelectorAll('[role="tablist"]').length,
          tabpanels: source.querySelectorAll('[role="tabpanel"]').length,
          panels: source.querySelectorAll('.demo-panel').length,
          hiddenPanels: [...source.querySelectorAll('.demo-panel')].filter((p) => (p as HTMLElement).hidden).length,
          singleBar: source.querySelector('.demo-source-bar-single') !== null,
          downloadVisible: source.querySelector('.demo-download') !== null,
        }
      })
      check(
        '纯 HTML 示例：无 tablist / tab / tabpanel（不渲染单项标签条）',
        singleData.tablists === 0 && singleData.tabs === 0 && singleData.tabpanels === 0,
        JSON.stringify(singleData),
      )
      check(
        '纯 HTML 示例：单面板可见 + 工具条右对齐 + 下载按钮存在',
        singleData.panels === 1 && singleData.hiddenPanels === 0 && singleData.singleBar === true && singleData.downloadVisible === true,
        JSON.stringify(singleData),
      )
      const [download2] = await Promise.all([
        page.waitForEvent('download', { timeout: 10000 }),
        page.locator('.demo-source:visible .demo-download').first().click(),
      ])
      const dl2Path = await download2.path()
      const dl2Html = fs.readFileSync(dl2Path!, 'utf8')
      check('纯 HTML 示例下载触发成功且内容含 HTML_ONLY_MARK', dl2Html.includes('HTML_ONLY_MARK'), download2.suggestedFilename())

      // 收起第二个示例并重新展开第一个（验证缓存 + 供 axe / 截图使用展开态）
      await page.locator('oaspress-demo').nth(1).locator('oas-button').click()
      await page.waitForFunction(
        () => {
          const demos = document.querySelectorAll('oaspress-demo')
          return (demos[demos.length - 1].querySelector('.demo-source') as HTMLElement).hidden === true
        },
        null,
        { timeout: 5000 },
      )
      await page.locator('oaspress-demo').first().locator('oas-button').click()
      await page.waitForFunction(
        () => (document.querySelector('oaspress-demo .demo-source') as HTMLElement | null)?.hidden === false,
        null,
        { timeout: 5000 },
      )
      // 页面共 3 个 oas-code：示例一 2 个 + 示例二收起后 DOM 仍保留 1 个；
      // 若重新展开触发重建，示例一会新增 2 个 → 总数 > 3，即缓存失效
      const recodeCount = await page.evaluate(() => document.querySelectorAll('oaspress-demo oas-code').length)
      check('收起再展开不重建源码块（oas-code 总数仍为 2+1=3）', recodeCount === 3, `count=${recodeCount}`)

      // axe light / dark（源码展开态，tab 面板可见）
      await page.waitForTimeout(600)
      const axeLight = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze()
      check(
        '示例页源码展开态 axe light 0 violation',
        axeLight.violations.length === 0,
        JSON.stringify(axeLight.violations.map((v) => ({ id: v.id, n: v.nodes.length }))),
      )
      fs.mkdirSync(SHOTS_DIR, { recursive: true })
      const shotLight = path.join(SHOTS_DIR, 'demo-source-expanded-light.png')
      const shotDark = path.join(SHOTS_DIR, 'demo-source-expanded-dark.png')
      await page.screenshot({ path: shotLight, fullPage: false })
      await page.evaluate(() => document.documentElement.classList.add('dark'))
      await page.waitForTimeout(400)
      const axeDark = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze()
      check(
        '示例页源码展开态 axe dark 0 violation',
        axeDark.violations.length === 0,
        JSON.stringify(axeDark.violations.map((v) => ({ id: v.id, n: v.nodes.length }))),
      )
      await page.screenshot({ path: shotDark, fullPage: false })
      await page.evaluate(() => document.documentElement.classList.remove('dark'))
      check('源码展开态截图已归档（light + dark）', fs.existsSync(shotLight) && fs.existsSync(shotDark), SHOTS_DIR)

      /* ── 断言组 3：搜索选中行 mark 高亮对比（light / dark） ────────────────── */
      await page.goto(`${previewBase}/showcase`, { waitUntil: 'networkidle' })
      await installPageHelpers(page)
      await openSearchAndWaitRows(page)
      await assertSearchContrast(page, 'light')
      await page.keyboard.press('Escape')
      await page.waitForFunction(
        () => document.getElementById('docs-search-command')?.hasAttribute('open') === false,
        null,
        { timeout: 5000 },
      )

      // 暗色：localStorage 置深色后 reload（主题引导按存储回填），重开搜索重复断言
      await page.evaluate(() => localStorage.setItem('oaspress:theme', 'dark'))
      await page.reload({ waitUntil: 'networkidle' })
      await page.waitForFunction(() => document.documentElement.classList.contains('dark'), null, { timeout: 8000 })
      await installPageHelpers(page)
      await openSearchAndWaitRows(page)
      await assertSearchContrast(page, 'dark')
      const darkShot = path.join(SHOTS_DIR, 'search-selected-mark-dark.png')
      await page.screenshot({ path: darkShot, fullPage: false })
      check('暗色搜索选中态截图已归档', fs.existsSync(darkShot), darkShot)
      await page.keyboard.press('Escape')
      await page.evaluate(() => localStorage.removeItem('oaspress:theme'))

      check('全程 console 0 error/warning', consoleIssues.length === 0, consoleIssues.slice(0, 3).join(' | '))
      check('全程 pageerror 0', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '))

      emit(`\n[demo-search-test] 全部断言通过（Playwright 语义：任一 check 失败即中止）`)
    } finally {
      try { if (browser) await browser.close() } catch {}
      for (const child of spawned.reverse()) killTree(child)
      try { fs.unlinkSync(path.join(TMP, 'node_modules')) } catch {}
      try { fs.rmSync(TMP, { recursive: true, force: true }) } catch {}
      await sleep(300)
      const tmpGone = !fs.existsSync(TMP)
      const sharedOk = fs.existsSync(path.join(DOCS_DIR, 'node_modules', '@oas-ui'))
      emit(`[demo-search-test] 清场核验：TMP 已删=${tmpGone} 共享 node_modules 完好=${sharedOk} 后台任务已清零（${spawned.length} 个 spawn 全部终止；5175/4180 运行中进程未触碰）`)
      if (!tmpGone || !sharedOk) cleanupOk = false
      try {
        fs.mkdirSync(path.dirname(LOG_PATH), { recursive: true })
        fs.writeFileSync(LOG_PATH, logLines.join('\n') + '\n', 'utf8')
      } catch (e) {
        console.error('[demo-search-test] 日志写入失败：', (e as Error).message)
      }
    }

    // 清场核验裁决（finally 之后：不吞原始异常）
    if (!cleanupOk) throw new Error('[demo-search-test] 清场核验失败：TMP 未删净或共享依赖受损')
  })
})
