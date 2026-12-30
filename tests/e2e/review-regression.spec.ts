import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { chromium, test, type Browser, type ChildProcess, type Page } from '@playwright/test'
import { check } from './helpers'

/**
 * 交叉审核发现项的浏览器/服务器级固化回归（自包含临时站点 + 自带 preview/dev，不碰 4180/5175），
 * 自 tests/review-regression.test.mjs 原样包成标准 runner spec：
 *  1. Pagefind options/init 并发只执行一次（预热与输入防抖检索并发进入共享 Promise）；
 *  2. dev 语义下首次 pagefind.js 加载失败后能重试成功（失败 Promise 不永久缓存）；
 *  3. 搜索懒加载升级后摘要高亮观察器已挂载：结果描述节点被后续重渲染清空后自动补回 <mark>；
 *  4. SPA 换页后 head 的 <link rel="alternate" type="text/markdown"> href 同步为新页镜像；
 *  5. dev 下先预取 /page-b 入缓存再改磁盘 page-b.md：点击侧栏跳过去拿到新内容而非旧缓存；
 *  6. 顶栏分组下拉鼠标点击与键盘 Enter 选中子项：pushState 恰 1 次（不叠历史记录）；
 *  7. SPA 同帧快速连续导航（applyA 已捕获时 applyB 接管）：最终停在最后点击的页面内容；
 *  8. dev 删后重建同名内容文件：unlink 移出启动快照，重建内容原地热更不被吞。
 */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const DIST = path.join(ROOT, 'packages', 'oaspress', 'dist')
const CLI = path.join(DIST, 'cli.js')
const DOCS_DIST = path.join(ROOT, 'docs', 'dist')
const TMP = path.join(ROOT, `.tmp-review-reg-${process.pid}`)

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

function findFreePort() {
  return new Promise<number>((resolve, reject) => {
    const s = net.createServer()
    s.once('error', reject)
    s.listen(0, '127.0.0.1', () => { const { port } = s.address() as net.AddressInfo; s.close(() => resolve(port)) })
  })
}

async function waitHttp(url: string, timeoutMs = 45000) {
  const end = Date.now() + timeoutMs
  while (Date.now() < end) {
    try { const r = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(3000) }); if (r.status === 200) return true } catch {}
    await sleep(250)
  }
  return false
}

/** 可控 Pagefind mock 模块（计数挂 globalThis.__pfMock，excerpt 带 <mark> 供高亮测试） */
const MOCK_PAGEFIND_JS = `
globalThis.__pfMock = { options: 0, init: 0, destroy: 0, searches: 0 };
export async function options() { globalThis.__pfMock.options++; }
export async function init() { globalThis.__pfMock.init++; await new Promise((r) => setTimeout(r, 200)); }
export async function destroy() { globalThis.__pfMock.destroy++; }
export async function search(term) {
  globalThis.__pfMock.searches++;
  return {
    results: [{
      data: async () => ({
        url: '/guide/configuration',
        meta: { title: '配置参考' },
        excerpt: '正文包含 <mark>' + term + '</mark> 的片段',
        plain_excerpt: '正文包含 ' + term + ' 的片段',
      }),
    }],
  };
}
`

const deepCount = `(() => {
  let n = 0;
  const walk = (r) => { for (const e of r.querySelectorAll('*')) { if (e.tagName === 'MARK') n++; if (e.shadowRoot) walk(e.shadowRoot); } };
  walk(document);
  return n;
})()`

let devChild: ChildProcess | null = null

async function stopDevChild() {
  if (!devChild || devChild.exitCode !== null) return
  const exited = new Promise((r) => devChild!.once('exit', r))
  try { devChild.kill() } catch {}
  const ok = await Promise.race([exited.then(() => true), sleep(3000).then(() => false)])
  if (!ok) {
    if (process.platform === 'win32') {
      try { spawnSync('taskkill', ['/PID', String(devChild.pid), '/T', '/F'], { stdio: 'ignore' }) } catch {}
    } else {
      try { devChild.kill('SIGKILL') } catch {}
    }
    // 等进程真正退出再清引用，确保端口释放、临时目录句柄不残留
    await Promise.race([exited, sleep(2000)])
  }
  devChild = null
}

test.use({ viewport: { width: 1280, height: 900 } })

test.describe('审核发现项固化回归', () => {
  test('Pagefind 并发/重试/观察器 + md alternate + 下拉 pushState + SPA 竞态 + dev 缓存失效', async () => {
    test.setTimeout(900_000)
    if (!fs.existsSync(path.join(DOCS_DIST, 'index.html'))) throw new Error('docs/dist 未构建，请先 pnpm build')

    let previewServer: { close(): void, closeAllConnections?(): void } | null = null
    let browser: Browser | null = null
    let cleanupOk = true

    try {
      // ── A. 构建产物 preview（搜索加载/重试/观察器、md alternate、下拉 pushState）──
      const { startPreviewServer } = await import(pathToFileURL(path.join(DIST, 'preview.js')).href)
      const previewPort = await findFreePort()
      previewServer = await startPreviewServer({ distDir: DOCS_DIST, port: previewPort, host: '127.0.0.1' }) as { close(): void, closeAllConnections?(): void }
      const base = `http://127.0.0.1:${previewPort}`

      browser = await chromium.launch()

      // A1：#6 预热与输入并发进入 ensurePagefind → options/init 只跑一次
      {
        const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } })
        const page = await ctx.newPage()
        await page.route('**/pagefind/pagefind.js*', (route) =>
          route.fulfill({ status: 200, contentType: 'application/javascript', body: MOCK_PAGEFIND_JS }),
        )
        await page.goto(`${base}/guide/configuration`, { waitUntil: 'networkidle' })
        await page.click('#docs-search-trigger')
        await page.waitForFunction(() => document.getElementById('docs-search-command')?.hasAttribute('open'))
        await page.keyboard.type('容器') // 150ms 防抖后在 init 的 200ms 窗口内并发调用 ensurePagefind
        await page.waitForFunction(() => (globalThis.__pfMock?.searches ?? 0) >= 1, null, { timeout: 10000 })
        await sleep(300)
        const m = await page.evaluate(() => globalThis.__pfMock)
        check('Pagefind 并发预热+检索只执行一次 options 与 init', m.options === 1 && m.init === 1 && m.searches >= 1, JSON.stringify(m))
        await ctx.close()
      }

      // A1b：修复批再审竞态——首次 init 未完成时触发 reset（语言切换）再发起新检索，
      // 要求串行队列保证 init 与 destroy 零重叠、且最终 search 绝不落在已 destroy 的实例上
      {
        const RACE_MOCK_JS = `
globalThis.__pfRace = { active: 0, overlap: false, searches: 0, searchedDestroyed: false, inited: false };
export async function options() {}
export async function init() {
  const s = globalThis.__pfRace;
  s.active++; if (s.active > 1) s.overlap = true;
  await new Promise((r) => setTimeout(r, 280));
  s.inited = true;
  s.active--;
}
export async function destroy() {
  const s = globalThis.__pfRace;
  s.active++; if (s.active > 1) s.overlap = true;
  await new Promise((r) => setTimeout(r, 50));
  s.inited = false;
  s.active--;
}
export async function search(term) {
  const s = globalThis.__pfRace;
  if (!s.inited) { s.searchedDestroyed = true; throw new Error('search on non-ready/destroyed instance'); }
  s.searches++;
  return { results: [] };
}
`
        const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } })
        const page = await ctx.newPage()
        await page.route('**/pagefind/pagefind.js*', (route) =>
          route.fulfill({ status: 200, contentType: 'application/javascript', body: RACE_MOCK_JS }),
        )
        await page.goto(`${base}/guide/configuration`, { waitUntil: 'networkidle' })
        await page.click('#docs-search-trigger')
        await page.waitForFunction(() => document.getElementById('docs-search-command')?.hasAttribute('open'))
        await sleep(80) // 确保第一次 init（280ms）正在进行中
        await page.evaluate(() => {
          // 触发组件内置的语言变化监听 → onLangChange → resetPagefindForLang
          document.documentElement.setAttribute('lang', 'en')
        })
        // 紧接着输入触发新一轮 ensurePagefind（排在旧 init 与 reset destroy 之后）
        await page.keyboard.type('容器')
        await page.waitForFunction(() => (globalThis.__pfRace?.searches ?? 0) >= 1 || globalThis.__pfRace?.searchedDestroyed === true, null, { timeout: 15000 })
        await sleep(400)
        const race = await page.evaluate(() => globalThis.__pfRace)
        check('init 途中 reset 并发新检索：生命周期串行零重叠且不在已销毁实例上检索', race && race.overlap === false && race.searchedDestroyed === false && race.searches >= 1, JSON.stringify(race))
        await ctx.close()
      }

      // A2：#1 dev 语义下首次 import 失败（503）后第二次自动重试成功（失败 Promise 不缓存）
      {
        const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } })
        const page = await ctx.newPage()
        let pfRequests = 0
        await page.route('**/pagefind/pagefind.js*', (route) => {
          pfRequests++
          if (pfRequests === 1) return route.fulfill({ status: 503, contentType: 'text/plain', body: 'index not ready yet' })
          return route.fulfill({ status: 200, contentType: 'application/javascript', body: MOCK_PAGEFIND_JS })
        })
        await page.goto(`${base}/guide/configuration`, { waitUntil: 'networkidle' })
        await page.evaluate(() => {
          // 打开 dev 搜索重试语义标记（data-search-dev 为 layout 在 dev 写入的同一属性）
          document.getElementById('docs-search-command')?.setAttribute('data-search-dev', '')
        })
        await page.click('#docs-search-trigger')
        await page.waitForFunction(() => document.getElementById('docs-search-command')?.hasAttribute('open'))
        await sleep(400) // 给首次预热失败留够时间落定
        await page.keyboard.type('容器')
        await page.waitForFunction(() => (globalThis.__pfMock?.searches ?? 0) >= 1, null, { timeout: 10000 }).catch(() => {})
        await sleep(300)
        const m = await page.evaluate(() => globalThis.__pfMock ?? null)
        check('dev 搜索首次索引 503 失败后重试重新拉取并检索成功（pfRequests=2 且 search 执行）', pfRequests === 2 && m !== null && m.searches >= 1, `requests=${pfRequests} mock=${JSON.stringify(m)}`)

        // A3：#5 懒加载升级后观察器已挂载：模拟组件重渲染把描述节点清空为无 <mark> 文本 → 自动补回高亮
        const beforeMarks = await page.evaluate(deepCount)
        await page.evaluate(() => {
          const nodes: Element[] = []
          const walk = (r: ParentNode) => { for (const e of r.querySelectorAll('[part="option-desc"]')) nodes.push(e); for (const e of r.querySelectorAll('*')) { const sr = (e as HTMLElement & { shadowRoot?: ShadowRoot | null }).shadowRoot; if (sr) walk(sr) } }
          walk(document)
          globalThis.__descCount = nodes.length
          for (const d of nodes) {
            // 模拟组件重渲染写回纯文本描述（移除已应用标记、清空子节点）
            d.removeAttribute('data-docs-excerpt-applied')
            d.textContent = (d.textContent ?? '').replace(/容器/g, '容器')
          }
        })
        await sleep(400)
        const afterMarks = await page.evaluate(deepCount)
        const descCount = await page.evaluate(() => globalThis.__descCount)
        check('摘要高亮观察器在懒加载后已挂到真实结果树（重渲染清掉后自动补回 <mark>）', beforeMarks >= 1 && descCount >= 1 && afterMarks >= beforeMarks, `before=${beforeMarks} after=${afterMarks} desc=${descCount}`)
        await ctx.close()
      }

      // A4：#2 SPA 换页后 head 的 markdown 镜像 alternate href 与新页一致
      {
        const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } })
        const page = await ctx.newPage()
        // 出发页用带侧栏的文档页（门面首页侧栏隐藏，真鼠标点侧栏链接须在文档页上进行）
        await page.goto(`${base}/guide/introduction`, { waitUntil: 'networkidle' })
        await page.evaluate(() => { (window as unknown as Record<string, string>).__altKeep = '1' })
        await page.click('#docs-nav-desktop a.oas-sidenav-link[href="/guide/getting-started"]')
        await page.waitForFunction(() => location.pathname === '/guide/getting-started' && document.querySelector('main h1') !== null, null, { timeout: 10000 })
        await sleep(300)
        const domHrefs = await page.$$eval('link[rel="alternate"][type="text/markdown"]', (els) => els.map((e) => e.getAttribute('href')))
        const freshHtml = await (await fetch(`${base}/guide/getting-started`)).text()
        const expectedHrefs = [...freshHtml.matchAll(/<link rel="alternate" type="text\/markdown" href="([^"]+)"[^>]*>/g)].map((m) => m[1])
        const kept = await page.evaluate(() => (window as unknown as Record<string, string>).__altKeep === '1')
        check('SPA 换页后 head 的 markdown 镜像 alternate 同步为新页 href（无旧页残留）', kept && domHrefs.length === expectedHrefs.length && domHrefs.every((h, i) => h === expectedHrefs[i]) && domHrefs.length >= 1, `dom=${JSON.stringify(domHrefs)} expected=${JSON.stringify(expectedHrefs)}`)
        await ctx.close()
      }

      // A5：#4 顶栏分组下拉鼠标点击与键盘 Enter：pushState 各仅 1 次
      for (const mode of ['mouse', 'keyboard']) {
        const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
        const page = await ctx.newPage()
        await page.goto(`${base}/`, { waitUntil: 'networkidle' })
        await page.evaluate(() => {
          const w = window as unknown as Record<string, unknown>
          w.__pushCount = 0
          const orig = history.pushState.bind(history)
          history.pushState = (...args: Parameters<typeof history.pushState>) => { w.__pushCount = ((w.__pushCount as number) ?? 0) + 1; return orig(...args) }
        })
        // 顶栏「示例」分组按钮（键盘路径用已验证的 Enter 打开 → ↓ 首项 → Enter 选中序列）
        if (mode === 'mouse') {
          await page.locator('.docs-topbar .docs-nav-dropdown button').first().click()
          await page.waitForTimeout(500)
          await page.getByRole('menuitem', { name: '组件演示' }).click()
        } else {
          await page.locator('.docs-topbar .docs-nav-dropdown button').first().focus()
          await page.keyboard.press('Enter')
          await page.waitForTimeout(400)
          await page.keyboard.press('ArrowDown')
          await page.keyboard.press('Enter')
        }
        await page.waitForFunction(() => location.pathname === '/components/demo', null, { timeout: 10000 })
        await sleep(500)
        const pushCount = await page.evaluate(() => (window as unknown as Record<string, number>).__pushCount)
        check(`顶栏分组下拉（${mode === 'mouse' ? '鼠标点击' : '键盘导航'}）跳转仅 pushState 1 次`, pushCount === 1, `pushCount=${pushCount} path=/components/demo`)
        await ctx.close()
      }

      // A6：SPA 同帧快速连续导航（applyA 已捕获待调度时 applyB 同步接管）——
      // 旧实现浏览器随后仍执行旧 updateCallback 把 DOM 覆盖回 A 页（URL=B 内容=A），
      // 代次守卫下旧回调变 no-op，最终停在最后点击的 B 页内容
      {
        const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
        const page = await ctx.newPage()
        const rapidErrors: string[] = []
        page.on('pageerror', (e) => rapidErrors.push(e.message))
        await page.goto(`${base}/`, { waitUntil: 'networkidle' })
        // 先真实预取 A / B 两页进 router 缓存：后续两次点击都走纯缓存同步路径，
        // click A 的 pushState 与 startViewTransition（applyA 捕获）在同一任务内完成
        for (const href of ['/guide/getting-started', '/components/demo']) {
          const resp = page.waitForResponse((r) => r.url().includes(href) && r.request().resourceType() === 'fetch' && r.status() === 200, { timeout: 15000 })
          await page.locator(`#docs-nav-desktop a.oas-sidenav-link[href="${href}"]`).dispatchEvent('pointerenter')
          await resp
        }
        await sleep(300) // 等 prefetch .then 写 cache 完成
        await page.evaluate(() => {
          // sidenav 是 light-DOM 组件（connectedCallback 直写 innerHTML，无 shadowRoot）：
          // 锚点直接从宿主 light DOM 取
          const w = window as unknown as Record<string, string>
          const linkA = document.querySelector('#docs-nav-desktop a[href="/guide/getting-started"]')
          const linkB = document.querySelector('#docs-nav-desktop a[href="/components/demo"]')
          if (!linkA || !linkB) throw new Error('sidenav 链接缺失')
          w.__rapidMark = 'kept'
          linkA.click() // 缓存命中：pushState + startViewTransition 同步完成，applyA 已捕获
          if (location.pathname !== '/guide/getting-started') {
            throw new Error('A 页 pushState 未在同一任务内同步完成（预取缓存未命中）')
          }
          linkB.click() // 同一同步任务内立即接管：applyB 取代 applyA
        })
        await page.waitForFunction(() => location.pathname === '/components/demo', null, { timeout: 10000 })
        await sleep(800) // 等被调度的旧 updateCallback 落定（旧实现此处会把 DOM 覆盖回 A）
        const rapid = await page.evaluate(() => ({
          path: location.pathname,
          h1: document.querySelector('main.docs-content h1')?.textContent?.trim() ?? '',
          mark: (window as unknown as Record<string, string>).__rapidMark ?? null,
        }))
        check(
          '同帧快速连续导航：最终停在最后点击的 B 页（URL 与正文 h1 一致，不回跳 A 页内容）',
          rapid.path === '/components/demo' && rapid.h1 === '组件演示' && rapid.mark === 'kept',
          JSON.stringify(rapid),
        )
        check('快速连续导航全程无 pageerror', rapidErrors.length === 0, rapidErrors.slice(0, 2).join(' | '))
        await ctx.close()
      }

      await browser.close()
      browser = null
      previewServer.close()
      previewServer.closeAllConnections?.()
      previewServer = null

      // ── B. dev 下预取缓存失效（#3）：先预取 /page-b 再改磁盘文件，点击须拿到新内容 ──
      const CONTENT = path.join(TMP, 'content')
      fs.mkdirSync(CONTENT, { recursive: true })
      fs.writeFileSync(path.join(TMP, 'package.json'), JSON.stringify({ name: 'review-reg-tmp', private: true, type: 'module' }, null, 2), 'utf8')
      fs.symlinkSync(path.join(ROOT, 'docs', 'node_modules'), path.join(TMP, 'node_modules'), 'junction')
      fs.writeFileSync(
        path.join(TMP, 'oaspress.config.ts'),
        [
          "import type { DocsConfig } from 'oaspress'",
          'export default {',
          "  title: '缓存失效测试',",
          "  contentDir: './content',",
          "  sidebar: [{ text: '组', items: [{ text: '首页', link: '/' }, { text: '第二页', link: '/page-b' }] }],",
          '} satisfies DocsConfig',
          '',
        ].join('\n'),
        'utf8',
      )
      fs.writeFileSync(path.join(CONTENT, 'index.md'), '---\ntitle: 首页\n---\n\n# 首页\n\n起点。\n', 'utf8')
      fs.writeFileSync(path.join(CONTENT, 'page-b.md'), '---\ntitle: 第二页\n---\n\n# 第二页\n\nOLD_B_CONTENT_MARKER\n', 'utf8')
      // 回归前置：dev 启动前就存在 reborn.md（进入启动内容快照），之后删后重建
      fs.writeFileSync(path.join(CONTENT, 'reborn.md'), '---\ntitle: 重生页\n---\n\n# 重生页\n\nREBORN_V1\n', 'utf8')

      const devPort = await findFreePort()
      devChild = spawn(process.execPath, [CLI, 'dev', '--config', path.join(TMP, 'oaspress.config.ts'), '--port', String(devPort), '--host', '127.0.0.1'], { cwd: TMP, stdio: ['ignore', 'pipe', 'pipe'] })
      const devBase = `http://127.0.0.1:${devPort}`
      check('临时 dev server 就绪（/ 200）', await waitHttp(`${devBase}/`))

      browser = await chromium.launch()
      const page: Page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage()
      await page.goto(`${devBase}/`, { waitUntil: 'networkidle' })

      // 真实触发悬停预取，确保 /page-b 已进 router 的 HTML 缓存
      const prefetchResp = page.waitForResponse((r) => r.url().includes('/page-b') && r.request().resourceType() === 'fetch' && r.status() === 200, { timeout: 15000 })
      await page.locator('#docs-nav-desktop a.oas-sidenav-link[href="/page-b"]').dispatchEvent('pointerenter')
      await prefetchResp
      await sleep(300) // 等 prefetch .then 写 cache 完成

      // 修改磁盘上的 page-b.md 并确认 dev 服务端已渲染出新内容
      fs.writeFileSync(path.join(CONTENT, 'page-b.md'), '---\ntitle: 第二页\n---\n\n# 第二页\n\nNEW_B_CONTENT_UPDATED\n', 'utf8')
      await (async () => {
        const end = Date.now() + 15000
        while (Date.now() < end) {
          try { const r = await fetch(`${devBase}/page-b`, { cache: 'no-store' }); if (r.status === 200 && (await r.text()).includes('NEW_B_CONTENT_UPDATED')) return } catch {}
          await sleep(200)
        }
        throw new Error('dev 服务端未在限时内渲染出修改后的 page-b 内容')
      })()
      // 等浏览器收到 content-changed 并完成缓存失效（当前页原地刷新完成）
      await sleep(1500)

      await page.evaluate(() => { (window as unknown as Record<string, string>).__cacheSpaMarker = 'kept' })
      await page.click('#docs-nav-desktop a.oas-sidenav-link[href="/page-b"]')
      await page.waitForFunction(() => location.pathname === '/page-b' && document.querySelector('main h1') !== null, null, { timeout: 10000 })
      await sleep(500)
      const state = await page.evaluate(() => ({
        hasNew: document.querySelector('main')?.textContent?.includes('NEW_B_CONTENT_UPDATED') ?? false,
        hasOld: document.querySelector('main')?.textContent?.includes('OLD_B_CONTENT_MARKER') ?? false,
        spa: (window as unknown as Record<string, string>).__cacheSpaMarker === 'kept',
      }))
      check('dev 预取过其它页后发生内容变更：点击跳转拿到新内容而非旧预取缓存', state.hasNew && !state.hasOld, JSON.stringify(state))

      // ── 删后重建回归：unlink 把路径移出启动快照，同名重建文件的热更新不被吞 ──
      await page.goto(`${devBase}/reborn`, { waitUntil: 'networkidle' })
      await page.evaluate(() => { (window as unknown as Record<string, string>).__rebornMark = 'pre' })
      fs.unlinkSync(path.join(CONTENT, 'reborn.md'))
      // 等 dev 服务端对该路由返回 404，且客户端已按兜底整页刷新落到 404 页
      await (async () => {
        const end = Date.now() + 15000
        while (Date.now() < end) {
          try {
            const r = await fetch(`${devBase}/reborn`, { cache: 'no-store', signal: AbortSignal.timeout(3000) })
            if (r.status === 404) return
          } catch {}
          await sleep(200)
        }
        throw new Error('删除后 dev 未在限时内对 /reborn 返回 404')
      })()
      await page.waitForFunction(() => (document.querySelector('main')?.textContent ?? '').includes('404'), null, { timeout: 15000 })
      // 404 兜底整页刷新已发生：此刻设置标记，后续「原地热更」必须保留它（再整页刷新即失败）
      await page.evaluate(() => { (window as unknown as Record<string, string>).__rebornMark = 'kept' })
      // 同路径重建文件：修复后 add 事件正常处理 → 原地热更出现新内容；旧快照 bug 会把 add 吞掉
      fs.writeFileSync(path.join(CONTENT, 'reborn.md'), '---\ntitle: 重生页\n---\n\n# 重生页\n\nREBORN_V2_UNIQUE\n', 'utf8')
      await page.waitForFunction(
        () => (document.querySelector('main')?.textContent ?? '').includes('REBORN_V2_UNIQUE') && (window as unknown as Record<string, string>).__rebornMark === 'kept',
        null,
        { timeout: 15000 },
      )
      const rebornState = await page.evaluate(() => ({
        hasNew: (document.querySelector('main')?.textContent ?? '').includes('REBORN_V2_UNIQUE'),
        kept: (window as unknown as Record<string, string>).__rebornMark === 'kept',
      }))
      check('删后重建同名文件：原地热更出现新内容且标记保留（启动快照不再吞重建的 add）', rebornState.hasNew && rebornState.kept, JSON.stringify(rebornState))
      fs.rmSync(path.join(CONTENT, 'reborn.md'), { force: true })
    } finally {
      if (browser) await browser.close().catch(() => {})
      if (previewServer) {
        previewServer.close()
        previewServer.closeAllConnections?.()
      }
      await stopDevChild()
      try { fs.unlinkSync(path.join(TMP, 'node_modules')) } catch {}
      try { fs.rmSync(TMP, { recursive: true, force: true }) } catch {}
      const cleaned = !fs.existsSync(TMP)
      const sharedIntact = fs.existsSync(path.join(ROOT, 'docs', 'node_modules', '@oas-ui', 'theme'))
      console.log(`[review-regression] 临时目录清理=${cleaned}，共享依赖完好=${sharedIntact}`)
      if (!cleaned || !sharedIntact) cleanupOk = false
    }

    // 清场核验裁决（finally 之后：不吞原始异常）
    if (!cleanupOk) throw new Error('[review-regression] 清场核验失败：临时目录未删净或共享依赖受损')
  })
})
