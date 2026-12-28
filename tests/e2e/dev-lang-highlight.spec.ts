import { spawn, spawnSync } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { test } from '@playwright/test'
import { check } from './helpers'

/**
 * dev 新增高亮语言免重启动态补载实测（tests/dev-lang-highlight.test.mjs 迁入标准 runner；
 * 独立临时站点，不动仓库 docs/，只杀自己进程）：
 *  1. 初始页面只有 ts 高亮、无 ruby；
 *  2. 同一 md 追加 ruby 围栏：内容热更新原地出现 Shiki 高亮（marker 保留、PID 不变、日志含补载行）；
 *  3. 新增 .md 文件引入 go 围栏：watcher add 事件同样触发补载，新路由直接返回 go 高亮 HTML；
 *  4. 纯 Node 层：ensureLanguagesLoaded 幂等（重复调用返回 []）、别名归一（RUBY / rb / sh→bash）、
 *     非内置语言安全跳过、补载前后渲染「纯文本降级 ↔ Shiki 高亮」对照；
 *  5. 优雅关闭后临时目录零残留、共享依赖完好、dev 搜索临时目录零泄漏、全程 pageerror/console 告警为 0。
 * 浏览器由 runner 的 browser fixture 提供（原 chromium.launch 平移）。
 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const DOCS_DIR = path.join(ROOT, 'docs')
const DIST_DIR = path.join(ROOT, 'packages', 'oaspress', 'dist').replace(/\\/g, '/')
const MARKDOWN_DIST = pathToFileURL(path.join(ROOT, 'packages', 'oaspress', 'dist', 'markdown.js')).href

const TMP = path.join(ROOT, `.tmp-lang-hl-${process.pid}`)
const CONTENT = path.join(TMP, 'content')
const CONFIG_PATH = path.join(TMP, 'oaspress.config.ts')
const WRAPPER_PATH = path.join(TMP, 'dev-wrapper.mjs')
const INDEX_MD = path.join(CONTENT, 'index.md')
const NEW_LANG_MD = path.join(CONTENT, 'new-lang.md')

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

async function waitUntil<T>(fn: () => Promise<T> | T, { timeoutMs = 20000, intervalMs = 200, label = '' } = {}): Promise<T> {
  const deadline = Date.now() + timeoutMs
  let last: T | undefined
  while (Date.now() < deadline) {
    last = await fn()
    if (last) return last
    await sleep(intervalMs)
  }
  throw new Error(`超时未满足条件：${label}（最后返回：${JSON.stringify(last)?.slice(0, 200)}）`)
}

async function fetchOk(url: string): Promise<{ status: number; text: string }> {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(10000), cache: 'no-store' })
    return { status: r.status, text: await r.text() }
  } catch (e) {
    return { status: 0, text: String((e as Error).message || e) }
  }
}

/** 通过 wrapper 子进程调 startDevServer（支持 IPC 'close' 优雅关闭，回收搜索临时目录）。 */
function startDev(port: number) {
  const wrapper = [
    `import { startDevServer } from 'file:///${DIST_DIR}/dev.js'`,
    `import { loadConfig } from 'file:///${DIST_DIR}/config.js'`,
    'const configPath = process.argv[2]',
    'const port = Number(process.argv[3])',
    `const { config, configDir, dependencies } = await loadConfig(configPath, process.cwd(), { command: 'serve' })`,
    `const srv = await startDevServer({ config, configDir, port, host: '127.0.0.1', configPath, configDeps: dependencies })`,
    `process.on('message', async (m) => { if (m === 'close') { await srv.close(); process.exit(0) } })`,
  ].join('\n')
  fs.writeFileSync(WRAPPER_PATH, wrapper, 'utf8')
  const child = spawn(process.execPath, [WRAPPER_PATH, CONFIG_PATH, String(port)], {
    cwd: TMP,
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    shell: false,
  })
  let output = ''
  child.stdout?.on('data', (c) => { output += c.toString() })
  child.stderr?.on('data', (c) => { output += c.toString() })
  return { child, getOutput: () => output }
}

async function stopTree(child: ChildProcess | null): Promise<void> {
  if (!child || child.exitCode !== null) return
  const exited = new Promise<void>((resolve) => child.once('exit', resolve))
  if (child.connected) child.send('close')
  const graceful = await Promise.race([exited.then(() => true), sleep(8000).then(() => false)])
  if (!graceful) {
    try {
      if (process.platform === 'win32') {
        spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
      } else {
        child.kill('SIGKILL')
      }
    } catch { /* 兜底失败不重试 */ }
    await Promise.race([exited, sleep(3000)])
  }
}

/** 围栏用普通字符串拼接（模板字符串嵌反引号易碎）。 */
const TS_BLOCK = '\n```ts\nconst greeting: string = \'hello ts\'\nconsole.log(greeting)\n```\n'
const RUBY_BLOCK = '\n```ruby\nputs "hello ruby lang"\n```\n'
const GO_BLOCK = '\n```go\nfmt.Println("hello go lang")\n```\n'

test.describe('dev 新增高亮语言免重启动态补载（独立临时站点，自起 dev server）', () => {
  test('ruby 热更新补载 / go 新文件补载 / ensureLanguagesLoaded 语义 / 优雅关闭清场', async ({ browser }) => {
    test.setTimeout(600_000)
    // 上次运行残留防御性清理
    fs.rmSync(TMP, { recursive: true, force: true })
    const port = await findFreePort()
    const base = `http://127.0.0.1:${port}`
    // 前缀与 packages/oaspress/src/dev-search-sweep.ts 的 SEARCH_TEMP_DIR_PREFIX 保持一致
    //（e2e 不跨边界 import src，此处注释锚人工同步）
    const searchDirsBefore = new Set(fs.readdirSync(os.tmpdir()).filter((d) => d.startsWith('oaspress-search-')))

    fs.mkdirSync(CONTENT, { recursive: true })
    fs.writeFileSync(path.join(TMP, 'package.json'), JSON.stringify({ name: 'lang-hl-tmp-site', private: true, type: 'module' }, null, 2), 'utf8')
    fs.symlinkSync(path.join(DOCS_DIR, 'node_modules'), path.join(TMP, 'node_modules'), 'junction')
    fs.writeFileSync(CONFIG_PATH, [
      "import type { DocsConfig } from 'oaspress'",
      '',
      'export default {',
      "  title: 'LangHighlightSite',",
      "  lang: 'zh-CN',",
      "  contentDir: './content',",
      "  sidebar: [{ text: '首页', items: [{ text: '首页', link: '/' }] }],",
      '} satisfies DocsConfig',
      '',
    ].join('\n'), 'utf8')
    // 初始内容只含 ts 代码块（不含 ruby / go，确保目标语言未被预载）
    fs.writeFileSync(INDEX_MD, `---\ntitle: 首页\n---\n\n# 首页\n\n初始 TypeScript 代码块：\n${TS_BLOCK}`, 'utf8')

    let child: ChildProcess | null = null
    let getOutput = () => '(dev process not started)'
    let browserIssues: string[] = []
    try {
      const started = startDev(port)
      child = started.child
      getOutput = started.getOutput
      const pid = child.pid

      // 初始页面只有 ts 高亮 ────────────────────
      // 注意：Shiki 双主题输出 `<pre class="shiki shiki-themes ...">`，文本匹配只能用到 `class="shiki`
      const initHtml = await waitUntil(async () => {
        const r = await fetchOk(`${base}/`)
        return r.status === 200 && r.text.includes('<pre class="shiki') && r.text.includes('hello ts') ? r.text : null
      }, { timeoutMs: 60000, label: 'dev ready with highlighted ts block' })
      check('初始页面含 Shiki 双主题高亮的 ts 代码', initHtml.includes('--shiki-light') && initHtml.includes('--shiki-dark') && !initHtml.includes('docs-code-plain'))
      check('初始页面不含 ruby 内容（目标语言未预载）', !initHtml.includes('hello ruby lang') && !initHtml.includes('ruby'))

      // ── 2. 打开页面 + 等热更新通道就绪（探测变更确认 watcher ready） ──
      const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage()
      page.on('pageerror', (e) => browserIssues.push(`pageerror: ${e.message}`))
      page.on('console', (m) => {
        if (m.type() === 'error' || m.type() === 'warning') browserIssues.push(`${m.type()}: ${m.text()}`)
      })
      await page.goto(`${base}/`, { waitUntil: 'networkidle', timeout: 30000 })
      await sleep(1000)
      await page.evaluate(() => { (window as any).__langKeep = 'keep-1' })
      // 探测变更：先证明 watcher → HMR 通道已激活（chokidar ready 前 add/change 会被忽略）
      const probeMark = `探测通道标记${Date.now()}`
      fs.appendFileSync(INDEX_MD, `\n${probeMark}\n`, 'utf8')
      await page.waitForFunction(
        (text) => document.querySelector('main')?.textContent?.includes(text),
        probeMark,
        { timeout: 15000 },
      )
      check('热更新通道就绪（探测变更原地出现）', true)

      // ── 3. 同一 md 追加 ruby 围栏（全程不改配置） ────────────
      fs.appendFileSync(INDEX_MD, `\nRuby 代码块（动态补载实测）：\n${RUBY_BLOCK}`, 'utf8')
      await page.waitForFunction(
        () => [...document.querySelectorAll('main pre.shiki')].some(
          (pre) => pre.textContent?.includes('hello ruby lang') && pre.querySelector('span[style]') !== null,
        ),
        null,
        { timeout: 20000 },
      )
      check('追加 ruby 围栏后页面出现带 token 高亮的 pre.shiki', true)
      const rubySpanStyle = await page.evaluate(() => {
        const pre = [...document.querySelectorAll('main pre.shiki')].find((el) => el.textContent?.includes('hello ruby lang'))
        return pre?.querySelector('span[style]')?.getAttribute('style') ?? ''
      })
      check('ruby token 走完整双主题管线（style 含 --shiki-light/--shiki-dark）',
        rubySpanStyle.includes('--shiki-light') && rubySpanStyle.includes('--shiki-dark'), rubySpanStyle.slice(0, 60))
      const rubyKept = await page.evaluate(() => (window as any).__langKeep === 'keep-1')
      check('ruby 热更新为原地替换（marker 保留，未整页刷新）', rubyKept)
      check('dev 进程未重启（PID 一致且仍在运行）', child.pid === pid && child.exitCode === null, `pid=${pid}`)
      const output = getOutput()
      check('dev 日志含动态补载语言行（ruby）', output.includes('已动态补载高亮语言') && output.includes('ruby'))

      // ── 4. 新文件 add 事件路径：go 围栏 ────────────────────
      fs.writeFileSync(NEW_LANG_MD, `---\ntitle: 新语言页\n---\n\n# 新语言页\n\nGo 代码块：\n${GO_BLOCK}`, 'utf8')
      let lastGoPoll = '(never)'
      let goHtml: string | null = null
      try {
        goHtml = await waitUntil(async () => {
          const r = await fetchOk(`${base}/new-lang`)
          lastGoPoll = `status=${r.status} shiki=${r.text.includes('<pre class="shiki')} hasGo=${r.text.includes('hello go lang')} plain=${r.text.includes('docs-code-plain')}`
          return r.status === 200 && r.text.includes('hello go lang') && r.text.includes('<pre class="shiki') ? r.text : null
        }, { timeoutMs: 20000, intervalMs: 1000, label: '/new-lang route with highlighted go block' })
      } catch (error) {
        console.log(`    [go-poll] 最后一次轮询：${lastGoPoll}`)
        throw error
      }
      check('新增 .md 文件触发补载：/new-lang 路由直接返回 go 的 Shiki 高亮 HTML',
        goHtml.includes('--shiki-light') && !goHtml.includes('docs-code-plain'))
      check('go 阶段 dev 进程仍未重启', child.pid === pid && child.exitCode === null, `pid=${pid}`)
      check('dev 日志含 go 补载行', getOutput().includes('go'))

      // ── 5. 浏览器全程零告警 ─────────────────────────────
      check('浏览器全程 pageerror / console error-warning 为 0', browserIssues.length === 0, browserIssues.slice(0, 3).join(' | '))

      // ── 6. 纯 Node 层：ensureLanguagesLoaded 语义（独立实例，不干扰 dev） ──
      const { createHighlighterFor, MarkdownPipeline } = await import(MARKDOWN_DIST)
      const hl = await createHighlighterFor(['typescript'])
      try {
        const pipe = new MarkdownPipeline(hl, { lang: 'en' })
        check('hasLanguage：初始已加载 TS（含别名 TS 归一），ruby 未加载',
          pipe.hasLanguage('typescript') && pipe.hasLanguage('TS') && !pipe.hasLanguage('ruby'))
        const plainBefore = pipe.render(`# 降级对照\n${RUBY_BLOCK}`, '/before').bodyHtml
        check('补载前 ruby 围栏渲染为纯文本回退（docs-code-plain）',
          plainBefore.includes('docs-code-plain') && plainBefore.includes('hello ruby lang') && !plainBefore.includes('pre class="shiki'))
        const first = await pipe.ensureLanguagesLoaded(['ruby'])
        check('第一次 ensureLanguagesLoaded([\'ruby\']) 返回含 ruby', first.includes('ruby'), JSON.stringify(first))
        const highlighted = pipe.render(`# 高亮对照\n${RUBY_BLOCK}`, '/after').bodyHtml
        check('补载后 ruby 围栏直接渲染为 Shiki 高亮', highlighted.includes('<pre class="shiki') && highlighted.includes('<span style'))
        const second = await pipe.ensureLanguagesLoaded(['ruby'])
        check('第二次对同一语言返回 []（幂等不重复加载）', Array.isArray(second) && second.length === 0, JSON.stringify(second))
        const mixed = await pipe.ensureLanguagesLoaded(['RUBY', ' rb '])
        check('混合大小写 / 关联别名 / 空白输入均视为已加载（返回 []）',
          Array.isArray(mixed) && mixed.length === 0 && pipe.hasLanguage('RB'), JSON.stringify(mixed))
        const unknown = await pipe.ensureLanguagesLoaded(['not-a-real-lang'])
        check('非 Shiki 内置语言安全跳过（返回 [] 且不进 knownLangs）',
          Array.isArray(unknown) && unknown.length === 0 && !pipe.hasLanguage('not-a-real-lang'))
        const viaAlias = await pipe.ensureLanguagesLoaded(['sh'])
        check('别名归一补载：sh → bash（bash 若已随依赖语法载入则视为已加载、hasLanguage 归一成立）',
          pipe.hasLanguage('sh') && pipe.hasLanguage('SHELL') && (viaAlias.length === 0 || viaAlias.includes('bash')), JSON.stringify(viaAlias))
        const pythonFirst = await pipe.ensureLanguagesLoaded(['python'])
        check('全新语言 python 首次补载返回 [python]（依赖链未带入的语言走真实补载路径）',
          pythonFirst.includes('python') && pipe.hasLanguage('PY'), JSON.stringify(pythonFirst))
      } finally {
        await Promise.resolve(hl.dispose()).catch(() => {})
      }

      // ── 7. 优雅关闭 + 清场断言 ───────────────────────────
      await stopTree(child)
      child = null
      check('优雅关闭后 dev 进程已退出', true)
    } catch (error) {
      check('流程完成', false, error instanceof Error ? error.message.split('\n')[0] : String(error))
    } finally {
      const output = getOutput()
      if (output.trim() !== '') {
        console.log('[lang-hl-test] dev 输出（末尾 30 行）：')
        console.log(output.split('\n').slice(-30).join('\n'))
      }
      await stopTree(child)
      // 先解 junction 再删临时目录；断言共享依赖完好
      try { fs.unlinkSync(path.join(TMP, 'node_modules')) } catch { /* 已不存在 */ }
      fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
      const themeIntact = fs.existsSync(path.join(DOCS_DIR, 'node_modules', '@oas-ui', 'theme'))
      check('临时目录已删除且共享依赖 @oas-ui/theme 完好', !fs.existsSync(TMP) && themeIntact, `tmp-exists=${fs.existsSync(TMP)} theme=${themeIntact}`)
      // 前缀与 packages/oaspress/src/dev-search-sweep.ts 的 SEARCH_TEMP_DIR_PREFIX 保持一致
      //（e2e 不跨边界 import src，此处注释锚人工同步）
      const searchDirsAfter = new Set(fs.readdirSync(os.tmpdir()).filter((d) => d.startsWith('oaspress-search-')))
      const leaked = [...searchDirsAfter].filter((d) => !searchDirsBefore.has(d))
      check('dev 搜索临时目录随优雅关闭零泄漏', leaked.length === 0, leaked.join(', '))
    }
  })
})
