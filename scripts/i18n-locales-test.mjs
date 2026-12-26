#!/usr/bin/env node
/**
 * 多语言界面词表回归（词表层 + SSR 产物 + 浏览器视觉与顶栏窄屏门禁）。
 *
 * Part A（Node 词表层，直接 import `packages/oaspress/dist/i18n.js`）：
 *  - 17 个语种（zh-CN、zh-Hant、en、ja、ko、de、fr、es、pt、pt-BR、ru、ar、
 *    hi、th、uk、he、fa）的词表键集合与 en 完全一致、每个字段均为非空字符串、
 *    `searchNoResults` 保留 `{query}` 占位符；
 *  - zh / en 内置值保持原值不变；与组件库 `@oas-ui/i18n` 同名语义词条精确复用
 *    （合成值等于语言包消息值）；文档专属词条（目录 / 编辑此页等）为日语 / 法语等；
 *  - 回退链（`fr-CA` → `fr`、`de-AT` → `de`、`pt-AO` → `pt`、未知 → en）、
 *    `zh-TW` / `zh-HK` 别名到繁体、大小写写法不敏感、原型链键名安全；
 *  - `effectiveUiStrings`：locale.ui 覆写优先级最高，未覆写键保留内置词表值；
 *  - RTL 方向推导（ar / he / fa → rtl，ja → ltr）。
 *
 * Part B（自建临时多语言站点，root zh-CN + ja + fr，配 3 个社交链接与 editLink）：
 *  - `build` exit 0（默认死链检查通过）；
 *  - 产物 HTML：ja 页面目录标题 / 搜索入口 / 编辑此页均为日语且无中文残留，
 *    fr 页面含法语「编辑此页」，root 页面保持中文基线；
 *  - Playwright：桌面视口 3 个社交链接可见；390×844 移动视口社交链接全部隐藏、
 *    顶栏搜索 / 主题 / 语言 / 汉堡控件可见、全页横向溢出为 0；
 *  - axe（规则集与 a11y-check.mjs 相同）：/ja 桌面与 /fr 移动端各 0 violation；
 *  - 全程 pageerror 0、console error/warning 0；截图 2 张存归档目录。
 *
 * 纪律：临时目录收尾先删 junction 再删目录并验证共享依赖完好；
 * preview 端口随机，只 kill 本脚本 spawn 的进程。
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { chromium } from '@playwright/test'
import { AxeBuilder } from '@axe-core/playwright'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DOCS_DIR = path.join(ROOT, 'docs')
const DOCS_NODE_MODULES = path.join(DOCS_DIR, 'node_modules')
const PKG_DIST = path.join(ROOT, 'packages', 'oaspress', 'dist')
const CLI_PATH = path.join(PKG_DIST, 'cli.js')
const I18N_DIST = path.join(ROOT, 'packages', 'oaspress', 'node_modules', '@oas-ui', 'i18n', 'dist')
/** 截图归档目录（默认按会话归档约定；可用环境变量覆盖）。 */
const SHOTS_DIR =
  process.env.I18N_TEST_SHOTS_DIR ??
  path.join(os.tmpdir(), 'opencode', 'archive-2026-12-26', 'round2-batch2-logs', 'shots')
const TMP = path.join(os.tmpdir(), `oaspress-i18n-locales-test-${process.pid}`)
/** axe 规则集（与 scripts/a11y-check.mjs 一致）。 */
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

const results = []
function check(name, ok, detail = '') {
  results.push({ name, ok, detail })
  console.log(`  ${ok ? '✓' : '✗'} ${name}${ok || detail === '' ? '' : ` → ${detail}`}`)
}

/* ── Part A：Node 词表层 ─────────────────────────────────────────── */

async function partA() {
  console.log('[i18n] Part A：词表层断言（dist/i18n.js）')
  const { uiStrings, effectiveUiStrings, dirForLang } = await import(
    pathToFileURL(path.join(PKG_DIST, 'i18n.js')).href
  )
  const loadPack = async (name) =>
    (await import(pathToFileURL(path.join(I18N_DIST, `${name}.js`)).href)).default

  const TAGS = [
    'zh-CN', 'zh-Hant', 'en', 'ja', 'ko', 'de', 'fr', 'es', 'pt', 'pt-BR',
    'ru', 'ar', 'hi', 'th', 'uk', 'he', 'fa',
  ]
  const en = uiStrings('en')
  const enKeys = Object.keys(en).sort().join(',')
  for (const tag of TAGS) {
    const s = uiStrings(tag)
    const keysMatch = Object.keys(s).sort().join(',') === enKeys
    const nonEmpty = Object.values(s).every((v) => typeof v === 'string' && v !== '')
    const hasQuery = s.searchNoResults.includes('{query}')
    check(
      `词表 ${tag}：键集合 = en 且全字段非空且 searchNoResults 含 {query}`,
      keysMatch && nonEmpty && hasQuery,
      JSON.stringify({ keysMatch, nonEmpty, hasQuery, sample: s.tocHeading }),
    )
  }

  // zh / en 内置值保持原值（词表扩展不得篡改既有两套）
  const zh = uiStrings('zh-CN')
  check('zh-CN pagerPrev 原值「上一页」', zh.pagerPrev === '上一页', zh.pagerPrev)
  check('zh-CN copy 原值「复制」', zh.copy === '复制', zh.copy)
  check('zh-CN tocHeading 原值「本页目录」', zh.tocHeading === '本页目录', zh.tocHeading)
  check('en pagerPrev 原值 Previous', en.pagerPrev === 'Previous', en.pagerPrev)
  check('en copy 原值 Copy', en.copy === 'Copy', en.copy)
  check('en tocHeading 原值 On this page', en.tocHeading === 'On this page', en.tocHeading)

  // 与组件库语言包同名语义词条精确复用（合成值 === 语言包消息值）
  const reuse = [
    ['ja', 'pagerPrev', 'pagination.prev'],
    ['fr', 'backTop', 'backTop.backToTop'],
    ['fr', 'searchLabel', 'searchBar.search'],
    ['de', 'pagerNext', 'pagination.next'],
    ['zh-Hant', 'copy', 'code.copy'],
    ['ko', 'breadcrumbLabel', 'breadcrumb.nav'],
    ['ru', 'themeLight', 'themeEditor.light'],
    ['ar', 'themeDark', 'themeEditor.dark'],
  ]
  for (const [tag, field, i18nKey] of reuse) {
    const pack = await loadPack(tag)
    const packValue = pack.messages[i18nKey]
    const merged = uiStrings(tag)[field]
    check(
      `${tag}.${field} 精确复用 @oas-ui/i18n「${i18nKey}」`,
      typeof packValue === 'string' && packValue !== '' && merged === packValue,
      `merged=${JSON.stringify(merged)} pack=${JSON.stringify(packValue)}`,
    )
  }

  // 文档专属词条（组件库无对应 key，取文档字典翻译）
  check('ja.editLink =「このページを編集」', uiStrings('ja').editLink === 'このページを編集', uiStrings('ja').editLink)
  check('ja.tocHeading =「目次」', uiStrings('ja').tocHeading === '目次', uiStrings('ja').tocHeading)
  check('fr.editLink =「Modifier cette page」', uiStrings('fr').editLink === 'Modifier cette page', uiStrings('fr').editLink)
  check('zh-Hant.searchNoResults 保留 {query}', uiStrings('zh-Hant').searchNoResults.includes('{query}'), uiStrings('zh-Hant').searchNoResults)

  // 回退链：精确码未命中逐段截断（主语言前缀），未知语言回落 en
  check('fr-CA → fr（同一对象）', uiStrings('fr-CA') === uiStrings('fr'), '')
  check('de-AT → de（同一对象）', uiStrings('de-AT') === uiStrings('de'), '')
  check('pt-AO → pt（同一对象）', uiStrings('pt-AO') === uiStrings('pt'), '')
  check('xx-YY → en（未知语言回落英文）', uiStrings('xx-YY') === uiStrings('en'), '')
  check("'' → en（空串回落英文）", uiStrings('') === uiStrings('en'), '')
  check("'  en  ' trim 后命中 en", uiStrings('  en  ') === uiStrings('en'), '')

  // 繁体别名与大小写写法不敏感
  check('zh-TW → 繁体词表（tocHeading 本頁目錄）', uiStrings('zh-TW').tocHeading === '本頁目錄', uiStrings('zh-TW').tocHeading)
  check('zh-HK → 繁体词表（editLink 編輯此頁）', uiStrings('zh-HK').editLink === '編輯此頁', uiStrings('zh-HK').editLink)
  check("'JA' 大小写不敏感命中 ja", uiStrings('JA') === uiStrings('ja'), '')
  check("'pt-br' 大小写不敏感命中 pt-BR", uiStrings('pt-br') === uiStrings('pt-BR'), '')
  check("'FR-ca' 截断回退命中 fr", uiStrings('FR-ca') === uiStrings('fr'), '')

  // 原型链键名安全（不得命中 Object 原型属性）
  check("'constructor' → en（原型链安全）", uiStrings('constructor') === uiStrings('en'), '')
  check("'toString' → en（原型链安全）", uiStrings('toString') === uiStrings('en'), '')

  // effectiveUiStrings：ui 覆写优先级最高，未覆写键保留内置词表值
  const locale = {
    key: 'ja', lang: 'ja', prefix: '/ja', dir: 'ltr', label: '日本語',
    ui: { searchLabel: '自定义搜索' },
  }
  const eff = effectiveUiStrings(locale)
  check('effectiveUiStrings：ui 覆写生效（searchLabel = 自定义搜索）', eff.searchLabel === '自定义搜索', eff.searchLabel)
  check('effectiveUiStrings：未覆写键保留日语内置（pagerPrev）', eff.pagerPrev === uiStrings('ja').pagerPrev, eff.pagerPrev)
  check('effectiveUiStrings：未覆写键保留日语内置（tocHeading 目次）', eff.tocHeading === '目次', eff.tocHeading)

  // RTL 方向推导与词表语种一致（ar / he / fa 内置词表 + rtl 方向）
  check("dirForLang('ar') = rtl", dirForLang('ar') === 'rtl', dirForLang('ar'))
  check("dirForLang('he') = rtl", dirForLang('he') === 'rtl', dirForLang('he'))
  check("dirForLang('fa') = rtl", dirForLang('fa') === 'rtl', dirForLang('fa'))
  check("dirForLang('ja') = ltr", dirForLang('ja') === 'ltr', dirForLang('ja'))
}

/* ── Part B：临时多语言站点（build + HTML + 浏览器）────────────── */

function findFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })
}

function spawnCli(args, cwd) {
  const child = spawn(process.execPath, [CLI_PATH, ...args], {
    cwd,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let output = ''
  child.stdout.on('data', (chunk) => { output += chunk })
  child.stderr.on('data', (chunk) => { output += chunk })
  return { child, getOutput: () => output }
}

async function waitForExit(child, timeoutMs = 120_000) {
  const exited = new Promise((resolve) => child.once('exit', resolve))
  const timer = new Promise((resolve) => setTimeout(() => resolve('timeout'), timeoutMs))
  const code = await Promise.race([exited, timer])
  return code
}

async function waitForServerReady(port, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs
  const url = `http://127.0.0.1:${port}/`
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(2000) })
      if (response.ok) return
    } catch { /* 尚未就绪 */ }
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  throw new Error(`preview 服务器 ${timeoutMs}ms 内未就绪：${url}`)
}

async function stopServer(child) {
  if (child.exitCode !== null || child.killed) return
  child.kill()
  const exited = new Promise((resolve) => child.once('exit', resolve))
  await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 3000))])
  if (child.exitCode === null) child.kill('SIGKILL')
  await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 1000))])
}

/** 临时站点配置：root zh-CN（无 ui）+ ja + fr（均故意不配 ui，走内置词表）。 */
function writeSiteConfig() {
  const sidebarOf = (group, intro, quick) => [
    { text: group, items: [{ text: intro, link: '/' }, { text: quick, link: '/guide/getting-started' }] },
  ]
  const config = `import type { DocsConfig } from 'oaspress'

export default {
  title: 'Doc Site',
  description: 'multilingual ui strings regression site',
  lang: 'zh-CN',
  search: true,
  editLink: { pattern: 'https://example.com/edit/main/:path' },
  socialLinks: [
    { icon: 'github', text: 'GitHub', link: 'https://example.com/github' },
    { icon: 'x', text: 'X', link: 'https://example.com/x' },
    { text: '社区', link: 'https://example.com/community' },
  ],
  nav: [{ text: '首页', link: '/' }],
  sidebar: ${JSON.stringify(sidebarOf('指南', '介绍', '快速开始'))},
  locales: {
    root: { label: '简体中文', lang: 'zh-CN' },
    ja: {
      label: '日本語',
      lang: 'ja',
      title: 'ドキュメントサイト',
      nav: [{ text: 'ホーム', link: '/' }],
      sidebar: ${JSON.stringify(sidebarOf('ガイド', 'はじめに', 'クイックスタート'))},
    },
    fr: {
      label: 'Français',
      lang: 'fr',
      nav: [{ text: 'Accueil', link: '/' }],
      sidebar: ${JSON.stringify(sidebarOf('Guide', 'Introduction', 'Démarrage rapide'))},
    },
  },
} satisfies DocsConfig
`
  fs.writeFileSync(path.join(TMP, 'oaspress.config.ts'), config, 'utf8')
}

function writeContent(dir, files) {
  for (const [rel, body] of files) {
    const abs = path.join(dir, rel)
    fs.mkdirSync(path.dirname(abs), { recursive: true })
    fs.writeFileSync(abs, body, 'utf8')
  }
}

async function partB() {
  console.log('[i18n] Part B：临时多语言站点（build + HTML + 浏览器）')
  const junction = path.join(TMP, 'node_modules')
  let server = null
  let browser = null
  try {
    fs.mkdirSync(TMP, { recursive: true })
    // junction 共享示例站 node_modules（配置 import 'oaspress' 类型 + 依赖解析）
    fs.symlinkSync(DOCS_NODE_MODULES, junction, 'junction')
    // Windows 上经 junction 深访问内部 symlink 子路径时 existsSync 不可靠，
    // 用 readdirSync 验证链接与关键条目可见
    const junctionOk =
      fs.lstatSync(junction).isSymbolicLink() &&
      fs.readdirSync(junction).includes('oaspress') && fs.existsSync(path.join(junction, '@oas-ui', 'theme')) &&
      fs.readdirSync(junction).includes('typescript')
    check('临时站点 node_modules junction 创建成功', junctionOk, '')

    writeSiteConfig()
    writeContent(TMP, [
      ['index.md', '---\ntitle: 介绍\n---\n\n# 介绍\n\n这是多语言界面词表回归站点的首页。\n'],
      ['guide/getting-started.md', '---\ntitle: 快速开始\n---\n\n# 快速开始\n\n从安装到构建的说明。\n'],
      ['ja/index.md', '---\ntitle: はじめに\n---\n\n# はじめに\n\nこれは多言語テストサイトのホームです。\n'],
      ['ja/guide/getting-started.md', '---\ntitle: クイックスタート\n---\n\n# クイックスタート\n\nインストールからビルドまで。\n'],
      ['fr/index.md', '---\ntitle: Introduction\n---\n\n# Introduction\n\nCeci est la page d’accueil du site de test multilingue.\n'],
      ['fr/guide/getting-started.md', '---\ntitle: Démarrage rapide\n---\n\n# Démarrage rapide\n\nDe l’installation à la construction.\n'],
    ])

    // build：exit 0（默认死链检查通过）
    const build = spawnCli(['build', '--config', path.join(TMP, 'oaspress.config.ts')], TMP)
    const buildCode = await waitForExit(build.child)
    check('build exit 0（含默认死链检查）', buildCode === 0, `exit=${buildCode}\n${build.getOutput().slice(-800)}`)

    const dist = path.join(TMP, 'dist')
    const readHtml = (rel) => fs.readFileSync(path.join(dist, rel), 'utf8')

    // ja 产物：日语壳层 + 无中文残留
    const jaHtml = readHtml(path.join('ja', 'index.html'))
    check('ja <title> 含日语站点标题', jaHtml.includes('<title>はじめに · ドキュメントサイト</title>'), (jaHtml.match(/<title>[^<]*<\/title>/) ?? [''])[0])
    check('ja 目录 aside aria-label =「目次」', jaHtml.includes('<aside class="docs-toc" aria-label="目次"'), (jaHtml.match(/<aside class="docs-toc"[^>]*>/) ?? [''])[0])
    check('ja 搜索入口 aria-label =「ドキュメントを検索（Ctrl K）」', jaHtml.includes('aria-label="ドキュメントを検索（Ctrl K）"'), (jaHtml.match(/<button class="docs-search-trigger"[^>]*>/) ?? [''])[0])
    check('ja「このページを編集」（editLink 词条真实渲染）', jaHtml.includes('このページを編集'), '')
    check('ja 无中文残留「本页目录」', !jaHtml.includes('本页目录'), '')
    check('ja 无中文残留「编辑此页」', !jaHtml.includes('编辑此页'), '')

    // fr 产物：法语编辑此页词条
    const frHtml = readHtml(path.join('fr', 'index.html'))
    check('fr 含「Modifier cette page」（editLink 词条真实渲染）', frHtml.includes('Modifier cette page'), '')

    // root 产物：中文基线未被污染
    const rootHtml = readHtml(path.join('index.html'))
    check('root 含「本页目录」（中文基线不变）', rootHtml.includes('本页目录'), '')

    // preview + 浏览器验证
    const port = await findFreePort()
    server = spawnCli(['preview', '--config', path.join(TMP, 'oaspress.config.ts'), '--port', String(port)], TMP)
    await waitForServerReady(port)
    const base = `http://127.0.0.1:${port}`

    fs.mkdirSync(SHOTS_DIR, { recursive: true })
    browser = await chromium.launch()
    const consoleIssues = []

    // 桌面视口：/ja 社交链接可见 + 语言方向正确
    const desktop = await browser.newContext({ viewport: { width: 1280, height: 800 } })
    const deskPage = await desktop.newPage()
    collectConsole(deskPage, consoleIssues)
    await deskPage.goto(`${base}/ja`, { waitUntil: 'load', timeout: 20_000 })
    await deskPage.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {})
    await deskPage.waitForTimeout(500)

    const deskSocial = await deskPage.evaluate(() => {
      const links = [...document.querySelectorAll('.docs-social-link')]
      return {
        count: links.length,
        hidden: links.filter((el) => getComputedStyle(el).display === 'none').length,
      }
    })
    check('桌面 /ja：3 个社交链接渲染', deskSocial.count === 3, `count=${deskSocial.count}`)
    check('桌面 /ja：社交链接全部可见（display ≠ none）', deskSocial.count > 0 && deskSocial.hidden === 0, `hidden=${deskSocial.hidden}`)
    const langDir = await deskPage.evaluate(() => ({
      lang: document.documentElement.getAttribute('lang'),
      dir: document.documentElement.getAttribute('dir'),
    }))
    check('桌面 /ja：html lang = ja', langDir.lang === 'ja', langDir.lang)
    check('桌面 /ja：html dir = ltr', langDir.dir === 'ltr', langDir.dir)
    await deskPage.screenshot({ path: path.join(SHOTS_DIR, 'ja-desktop-social-visible.png'), fullPage: false })

    // axe（桌面 /ja）
    const jaDeskAxe = await new AxeBuilder({ page: deskPage }).withTags(AXE_TAGS).analyze()
    check('axe /ja 桌面：0 violation', jaDeskAxe.violations.length === 0, formatViolations(jaDeskAxe.violations))
    await desktop.close()

    // 移动视口 390×844：社交链接隐藏、控件可见、无横向溢出
    const mobile = await browser.newContext({ viewport: { width: 390, height: 844 } })
    const mobPage = await mobile.newPage()
    collectConsole(mobPage, consoleIssues)
    await mobPage.goto(`${base}/ja`, { waitUntil: 'load', timeout: 20_000 })
    await mobPage.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {})
    await mobPage.waitForTimeout(500)

    const mobSocial = await mobPage.evaluate(() => {
      const links = [...document.querySelectorAll('.docs-social-link')]
      return {
        count: links.length,
        hidden: links.filter((el) => getComputedStyle(el).display === 'none').length,
      }
    })
    check('移动 /ja：3 个社交链接全部 display none', mobSocial.count === 3 && mobSocial.hidden === 3, JSON.stringify(mobSocial))

    const controls = await mobPage.evaluate(() => {
      const visible = (sel) => {
        const el = document.querySelector(sel)
        if (el === null) return false
        const rect = el.getBoundingClientRect()
        return rect.width > 0 && rect.height > 0
      }
      return {
        search: visible('#docs-search-trigger'),
        theme: visible('#docs-theme-select') || visible('.docs-theme-icon-trigger'),
        lang: visible('#docs-lang-switch') || visible('.docs-lang-icon-trigger'),
      }
    })
    // 汉堡钮在 oas-app-bar shadow 内：原生 querySelector 不穿透 shadow，
    // 用 Playwright locator（可穿透 open shadow）判定可见性
    const menuVisible = await mobPage.locator('.docs-topbar [part="menu-button"]').isVisible()
    check('移动 /ja：搜索入口可见', controls.search, JSON.stringify(controls))
    check('移动 /ja：主题控件可见', controls.theme, JSON.stringify(controls))
    check('移动 /ja：语言控件可见', controls.lang, JSON.stringify(controls))
    check('移动 /ja：汉堡钮可见', menuVisible, `menuVisible=${menuVisible}`)

    const overflow = await mobPage.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    )
    check('移动 /ja：全页横向溢出 = 0', overflow === 0, `overflow=${overflow}px`)
    await mobPage.screenshot({ path: path.join(SHOTS_DIR, 'ja-mobile-390-social-hidden.png'), fullPage: false })

    // axe（移动 /fr）：多语言 html lang 下规则集全过
    await mobPage.goto(`${base}/fr`, { waitUntil: 'load', timeout: 20_000 })
    await mobPage.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {})
    await mobPage.waitForTimeout(500)
    const frMobAxe = await new AxeBuilder({ page: mobPage }).withTags(AXE_TAGS).analyze()
    check('axe /fr 移动：0 violation', frMobAxe.violations.length === 0, formatViolations(frMobAxe.violations))
    await mobile.close()

    check('全程 pageerror 0、console error/warning 0', consoleIssues.length === 0, consoleIssues.slice(0, 5).join(' | '))
  } finally {
    if (browser !== null) await browser.close().catch(() => {})
    if (server !== null) await stopServer(server.child)
    // 清场：先删 junction（只删链接本身），再删临时目录，最后验证共享依赖完好
    try {
      fs.rmSync(junction, { force: true })
      fs.rmSync(TMP, { recursive: true, force: true })
    } catch (error) {
      console.error(`[i18n] 临时目录清理失败：${error instanceof Error ? error.message : String(error)}`)
    }
    const sharedOk =
      fs.existsSync(path.join(DOCS_DIR, 'node_modules', '@oas-ui', 'i18n', 'package.json')) &&
      fs.existsSync(path.join(DOCS_DIR, 'node_modules', 'typescript'))
    check('共享依赖完好（junction 未带走示例站 node_modules）', sharedOk && !fs.existsSync(TMP), `shared=${sharedOk} tmpLeft=${fs.existsSync(TMP)}`)
  }
}

/** 收集 pageerror 与 console error/warning。 */
function collectConsole(page, bucket) {
  page.on('pageerror', (error) => bucket.push(`pageerror: ${error.message}`))
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') {
      bucket.push(`console.${message.type()}: ${message.text()}`)
    }
  })
}

/** axe violations 摘要（用于失败明细）。 */
function formatViolations(violations) {
  if (violations.length === 0) return ''
  return violations
    .map((v) => `${v.id}(${(v.nodes ?? []).length})`)
    .slice(0, 8)
    .join(', ')
}

async function main() {
  if (!fs.existsSync(CLI_PATH)) {
    console.error(`[i18n] 找不到 CLI：${CLI_PATH}（先 pnpm --filter oaspress build）`)
    process.exitCode = 1
    return
  }
  await partA()
  await partB()
  const failed = results.filter((r) => !r.ok)
  console.log(`\n[i18n] 断言 ${results.length} 条，通过 ${results.length - failed.length} 条，失败 ${failed.length} 条`)
  if (failed.length > 0) {
    for (const f of failed) console.error(`  ✗ ${f.name}${f.detail === '' ? '' : ` → ${f.detail}`}`)
    process.exitCode = 1
  } else {
    console.log('[i18n] 全部通过')
  }
}

await main()
