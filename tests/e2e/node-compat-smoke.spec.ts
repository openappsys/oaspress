import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { expect, test } from '@playwright/test'
import { check } from './helpers'

/**
 * Node 版本兼容冒烟（tests/node-compat-smoke.test.mjs 迁入标准 runner）：
 * 用当前运行的 Node 加载框架编译产物，对一个临时小站点完整走一遍
 * loadConfig（Vite 打包执行 TS 配置与本地 import）→ buildSite（含 Pagefind 索引）
 * → startDevServer（fetch 首页含 SSR 侧栏）→ startPreviewServer（fetch 产物），
 * 全部断言通过即测试通过；finally 清理临时目录并核验共享依赖完好。
 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const DIST = path.join(ROOT, 'packages', 'oaspress', 'dist')
const TMP = path.join(ROOT, `.tmp-node-compat-${process.pid}`)
const CONTENT = path.join(TMP, 'content')
const CONFIG_PATH = path.join(TMP, 'oaspress.config.ts')
const OUT_DIR = path.join(TMP, 'dist')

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

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

test.describe('Node 版本兼容冒烟', () => {
  test('loadConfig → buildSite → dev → preview 全链路（临时小站点，收尾清理）', async () => {
    console.log(`[node-compat] Node ${process.version} (${process.platform}-${process.arch})`)
    let tmpGone = false
    let sharedIntact = false
    try {
      for (const file of ['config.js', 'ssg.js', 'dev.js', 'preview.js']) {
        if (!fs.existsSync(path.join(DIST, file))) {
          throw new Error(`缺少编译产物 ${file}——先运行 pnpm --filter oaspress build`)
        }
      }
      const { loadConfig } = await import(pathToFileURL(path.join(DIST, 'config.js')).href)
      const { buildSite } = await import(pathToFileURL(path.join(DIST, 'ssg.js')).href)
      const { startDevServer } = await import(pathToFileURL(path.join(DIST, 'dev.js')).href)
      const { startPreviewServer } = await import(pathToFileURL(path.join(DIST, 'preview.js')).href)

      // ── 临时站点（带 TS 类型标注与本地 import 的配置，验证 loadConfigFromFile 打包执行）──
      fs.mkdirSync(CONTENT, { recursive: true })
      fs.writeFileSync(path.join(TMP, 'package.json'), JSON.stringify({ name: 'node-compat-tmp', private: true, type: 'module' }, null, 2), 'utf8')
      fs.writeFileSync(
        path.join(TMP, 'nav-dep.ts'),
        `export interface NavItemLite { text: string; link: string }\nexport const navItems: NavItemLite[] = [{ text: '首页', link: '/' }]\n`,
        'utf8',
      )
      fs.writeFileSync(
        CONFIG_PATH,
        [
          "import type { DocsConfig } from 'oaspress'",
          "import { navItems } from './nav-dep.ts'",
          '',
          'const guideItems: Array<{ text: string; link: string }> = [',
          "  { text: '快速开始', link: '/guide/getting-started' },",
          ']',
          '',
          'export default {',
          "  title: `兼容站点 ${navItems.length + guideItems.length} 页`,",
          "  lang: 'zh-CN',",
          "  contentDir: './content',",
          `  outDir: ${JSON.stringify(OUT_DIR)},`,
          "  search: true,",
          "  sidebar: [{ text: '指南', items: [...navItems, ...guideItems] }],",
          '} satisfies DocsConfig',
          '',
        ].join('\n'),
        'utf8',
      )
      fs.writeFileSync(path.join(CONTENT, 'index.md'), '---\ntitle: 介绍\n---\n\n# 兼容冒烟首页\n\n正文。\n', 'utf8')
      fs.mkdirSync(path.join(CONTENT, 'guide'), { recursive: true })
      fs.writeFileSync(path.join(CONTENT, 'guide', 'getting-started.md'), '---\ntitle: 快速开始\n---\n\n# 快速开始\n\n正文。\n', 'utf8')
      fs.symlinkSync(path.join(ROOT, 'docs', 'node_modules'), path.join(TMP, 'node_modules'), 'junction')

      // ── 1. loadConfig ──
      const loaded = await loadConfig(CONFIG_PATH, TMP, { command: 'build' })
      check('loadConfig：TS 配置与本地 import 打包执行成功', typeof loaded.config?.title === 'string' && loaded.config.title.includes('兼容站点'), JSON.stringify(loaded.config?.title))
      check('loadConfig：本地依赖纳入 configDeps', loaded.dependencies.some((dep: string) => dep.endsWith('nav-dep.ts')), JSON.stringify(loaded.dependencies))

      // ── 2. buildSite（含 Pagefind 索引）──
      const buildStart = Date.now()
      await buildSite({ config: loaded.config, configDir: TMP })
      const indexHtml = fs.readFileSync(path.join(OUT_DIR, 'index.html'), 'utf8')
      check('buildSite：首页产物存在且含 SSR 侧栏', indexHtml.length > 1000 && indexHtml.includes('<oas-sidenav'), `len=${indexHtml.length}`)
      check('buildSite：快速开始页产物存在', fs.existsSync(path.join(OUT_DIR, 'guide', 'getting-started', 'index.html')))
      const pagefindEntry = path.join(OUT_DIR, 'pagefind', 'pagefind.js')
      const pagefindFiles = fs.readdirSync(path.join(OUT_DIR, 'pagefind'))
      check('buildSite：Pagefind 索引在当前 Node 下建成（入口非空 + 产物齐全）', fs.existsSync(pagefindEntry) && fs.statSync(pagefindEntry).size > 0 && pagefindFiles.length >= 5, `files=${pagefindFiles.length} entry=${fs.statSync(pagefindEntry)?.size ?? 0}B ${Date.now() - buildStart}ms`)

      // ── 3. dev server ──
      const devPort = await findFreePort()
      const devServer = await startDevServer({
        config: loaded.config,
        configDir: TMP,
        port: devPort,
        configPath: CONFIG_PATH,
        configDeps: loaded.dependencies,
      })
      try {
        let devHtml: string | null = null
        let lastDevProbe: { status: number; text: string } | null = null
        for (let i = 0; i < 40 && devHtml === null; i++) {
          const r = await fetchOk(`http://127.0.0.1:${devPort}/`)
          lastDevProbe = r
          if (r.status === 200 && r.text.includes('<oas-sidenav')) devHtml = r.text
          else await sleep(300)
        }
        if (devHtml === null) {
          // 诊断加固（CI 可诊断性）：dev 就绪探针失败时输出最后状态码与 HTML 片段
          console.error(`[node-compat] dev 就绪探针失败：最后 status=${lastDevProbe?.status}，body 片段=${lastDevProbe?.text.slice(0, 300).replace(/\n/g, ' | ')}`)
        }
        check('startDevServer：首页 200 且含 SSR 侧栏', devHtml !== null)
        const guide = await fetchOk(`http://127.0.0.1:${devPort}/guide/getting-started`)
        check('startDevServer：子路由渲染 200', guide.status === 200 && guide.text.includes('快速开始'), `status=${guide.status}`)
      } finally {
        await devServer.close()
        // 验证端口确实释放（轮询到连接失败为止，最多等 5s）
        let portClosed = false
        for (let i = 0; i < 25; i++) {
          const r = await fetchOk(`http://127.0.0.1:${devPort}/`)
          if (r.status === 0) { portClosed = true; break }
          await sleep(200)
        }
        check('startDevServer：close() 后 dev 端口停止监听', portClosed)
      }

      // ── 4. preview server ──
      const previewPort = await findFreePort()
      const previewServer = await startPreviewServer({ distDir: OUT_DIR, port: previewPort })
      try {
        const r = await fetchOk(`http://127.0.0.1:${previewPort}/`)
        check('startPreviewServer：产物首页 200', r.status === 200 && r.text.includes('<oas-sidenav'), `status=${r.status}`)
      } finally {
        previewServer.close()
        previewServer.closeAllConnections?.()
        let previewClosed = false
        for (let i = 0; i < 25; i++) {
          const r = await fetchOk(`http://127.0.0.1:${previewPort}/`)
          if (r.status === 0) { previewClosed = true; break }
          await sleep(200)
        }
        check('startPreviewServer：close() 后 preview 端口停止监听', previewClosed)
      }
    } finally {
      // ── 清理：先解除 junction 再删目录，校验共享依赖完好 ──
      try {
        fs.unlinkSync(path.join(TMP, 'node_modules'))
      } catch { /* 可能已清理 */ }
      try {
        fs.rmSync(TMP, { recursive: true, force: true })
      } catch { /* 尽力清理 */ }
      tmpGone = !fs.existsSync(TMP)
      sharedIntact = fs.existsSync(path.join(ROOT, 'docs', 'node_modules', '@oas-ui', 'theme'))
      console.log(`[node-compat] 临时目录清理=${tmpGone}，共享依赖完好=${sharedIntact}`)
    }
    // 原脚本对「TMP 残留 / 共享依赖受损」置退出码非 0，此处由 expect 承接
    expect(tmpGone && sharedIntact, '临时目录已清理且共享依赖完好').toBe(true)
  })
})
