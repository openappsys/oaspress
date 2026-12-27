#!/usr/bin/env node
/**
 * Node 版本兼容冒烟（无 Playwright、无浏览器依赖，可在任意 Node 二进制下直跑）：
 * 用当前运行的 Node 加载框架编译产物，对一个临时小站点完整走一遍
 * loadConfig（Vite 打包执行 TS 配置与本地 import）→ buildSite（含 Pagefind 索引）
 * → startDevServer（fetch 首页含 SSR 侧栏）→ startPreviewServer（fetch 产物），
 * 全部通过 exit 0，任何一步失败 exit 1；finally 清理临时目录并核验共享依赖完好。
 */
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DIST = path.join(ROOT, 'packages', 'oaspress', 'dist')
const TMP = path.join(ROOT, `.tmp-node-compat-${process.pid}`)
const CONTENT = path.join(TMP, 'content')
const CONFIG_PATH = path.join(TMP, 'oaspress.config.ts')
const OUT_DIR = path.join(TMP, 'dist')

let exitCode = 0
const results = []
function check(name, ok, detail = '') {
  results.push({ name, ok: !!ok })
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}  ${ok ? '' : String(detail).slice(0, 300)}`)
  if (!ok) exitCode = 1
}

function findFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer()
    srv.once('error', reject)
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address()
      srv.close(() => resolve(port))
    })
  })
}

async function fetchOk(url) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(15000), cache: 'no-store' })
    return { status: r.status, text: await r.text() }
  } catch (error) {
    return { status: 0, text: String(error) }
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function main() {
  console.log(`[node-compat] Node ${process.version} (${process.platform}-${process.arch})`)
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
  check('loadConfig：本地依赖纳入 configDeps', loaded.dependencies.some((dep) => dep.endsWith('nav-dep.ts')), JSON.stringify(loaded.dependencies))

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
    let devHtml = null
    for (let i = 0; i < 40 && devHtml === null; i++) {
      const r = await fetchOk(`http://localhost:${devPort}/`)
      if (r.status === 200 && r.text.includes('<oas-sidenav')) devHtml = r.text
      else await sleep(300)
    }
    check('startDevServer：首页 200 且含 SSR 侧栏', devHtml !== null)
    const guide = await fetchOk(`http://localhost:${devPort}/guide/getting-started`)
    check('startDevServer：子路由渲染 200', guide.status === 200 && guide.text.includes('快速开始'), `status=${guide.status}`)
  } finally {
    await devServer.close()
    // 验证端口确实释放（轮询到连接失败为止，最多等 5s）
    let portClosed = false
    for (let i = 0; i < 25; i++) {
      const r = await fetchOk(`http://localhost:${devPort}/`)
      if (r.status === 0) { portClosed = true; break }
      await sleep(200)
    }
    check('startDevServer：close() 后 dev 端口停止监听', portClosed)
  }

  // ── 4. preview server ──
  const previewPort = await findFreePort()
  const previewServer = await startPreviewServer({ distDir: OUT_DIR, port: previewPort })
  try {
    const r = await fetchOk(`http://localhost:${previewPort}/`)
    check('startPreviewServer：产物首页 200', r.status === 200 && r.text.includes('<oas-sidenav'), `status=${r.status}`)
  } finally {
    previewServer.close()
    previewServer.closeAllConnections?.()
    let previewClosed = false
    for (let i = 0; i < 25; i++) {
      const r = await fetchOk(`http://localhost:${previewPort}/`)
      if (r.status === 0) { previewClosed = true; break }
      await sleep(200)
    }
    check('startPreviewServer：close() 后 preview 端口停止监听', previewClosed)
  }

  console.log(`[node-compat] 结果：Node ${process.version} 下 ${results.filter((r) => r.ok).length}/${results.length} 通过`)
}

try {
  await main()
} catch (error) {
  console.error('[node-compat] 异常：', error instanceof Error ? error.message : error)
  exitCode = 1
} finally {
  // ── 清理：先解除 junction 再删目录，校验共享依赖完好 ──
  try {
    fs.unlinkSync(path.join(TMP, 'node_modules'))
  } catch { /* 可能已清理 */ }
  try {
    fs.rmSync(TMP, { recursive: true, force: true })
  } catch { /* 尽力清理 */ }
  const sharedIntact = fs.existsSync(path.join(ROOT, 'docs', 'node_modules', '@oas-ui', 'theme'))
  console.log(`[node-compat] 临时目录清理=${!fs.existsSync(TMP)}，共享依赖完好=${sharedIntact}`)
  if (fs.existsSync(TMP) || !sharedIntact) exitCode = 1
  // dev server 若有未解除的句柄导致事件循环不空转，显式退出保证 CI 不挂起
  process.exit(exitCode)
}
