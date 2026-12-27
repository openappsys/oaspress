import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { expect, test } from '@playwright/test'
import { check } from './helpers'

/**
 * 构建期死链检查回归（tests/dead-links.test.mjs 迁入标准 runner；纯 Node 快测 + CLI 端到端，
 * 无浏览器依赖）：
 *  1. 纯函数用例：对临时 fixture 目录直接调 collectDeadLinks——合法集零误报
 *     （协议链接 / 协议相对 / 相对路径 / query+hash 实体 / URL 编码锚点 / 静态文件 /
 *     路由别名 / 空 href）、死路由 / 死相对 / 死锚点（跨页与本页）、script / 注释 /
 *     转义代码防误报、ignoreDeadLinks 数组豁免与 true 跳过、路径逃逸安全；
 *  2. CLI 端到端：干净站 build 通过 → 注入坏链接 build 失败（消息含链接与源页）→
 *     数组豁免恢复 → true 跳过恢复 → 多语言侧栏回退死链被拦截（en 缺翻译页）；
 *  3. 清理：junction 先 unlink 再删目录，校验共享依赖完好、临时目录零残留。
 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const DIST = path.join(ROOT, 'packages', 'oaspress', 'dist')
const CLI = path.join(DIST, 'cli.js')
const TMP = path.join(ROOT, `.tmp-dead-links-${process.pid}`)

/** 纯函数 fixture：写入 outDir 文件集合并调用 collectDeadLinks。 */
function scanFixture(root: string, files: Record<string, string>, ignoreDeadLinks?: string[] | boolean) {
  for (const [rel, content] of Object.entries(files)) {
    const file = path.join(root, ...rel.split('/'))
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, content, 'utf8')
  }
  return collector({ outDir: root, ignoreDeadLinks })
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- collectDeadLinks 为编译产物动态导入，无静态类型
let collector: any = null
async function ensureCollector() {
  if (collector === null) {
    const mod = await import(pathToFileURL(path.join(DIST, 'dead-links.js')).href)
    collector = mod.collectDeadLinks
  }
  return collector
}

/** 纯函数用例公共页面骨架（每页含 docs-main 与分区锚点）。 */
const PAGE_SHELL = (title: string, body: string, ids: string[] = []) =>
  [
    `<!doctype html>`,
    `<html lang="zh-CN"><head><title>${title}</title></head>`,
    `<body id="docs-main">`,
    body,
    `</body></html>`,
  ].join('\n')

async function pureFunctionCases(): Promise<void> {
  const collect = await ensureCollector()
  const root = path.join(TMP, 'fixture-legal')

  // ── 1. 合法集：一次断言 issues.length === 0 ──
  // 目录结构与真实 buildSite 产物一致（<route>/index.html 目录式输出 + 根 404.html + 少量静态直链 .html）
  const legalFiles: Record<string, string> = {
    'index.html': PAGE_SHELL(
      '首页',
      [
        '<main id="docs-main"><h1 id="sec-top">首页</h1></main>',
        '<a href="/guide/a">指南页</a>',
        '<a href="/guide/a/index.html">目录 index.html 直链</a>',
        '<a href="/index.html">根 index.html 直链</a>',
        '<a href="/custom.html">磁盘静态 html 页</a>',
        '<a href="/favicon.svg">图标</a>',
        '<a href="/assets-manual/manual.pdf">手册</a>',
        '<a href="/files/手册.pdf">中文路径文件</a>',
        '<a href="/files/%E6%89%8B%E5%86%8C.pdf">URL 编码中文路径文件</a>',
        '<a href="https://external.example/x">外链</a>',
        '<a href="mailto:a@b.c">邮件</a>',
        '<a href="tel:123">电话</a>',
        '<a href="//cdn.example/x">协议相对</a>',
        '<a href="">空链接</a>',
        '<a href="#sec-top">本页锚点</a>',
      ].join('\n'),
      ['sec-top'],
    ),
    '404.html': PAGE_SHELL('404', '<main id="docs-main"><a href="#docs-main">跳到正文</a></main>', ['docs-main']),
    'guide/a/index.html': PAGE_SHELL(
      'A 页',
      [
        '<main id="docs-main"><h2 id="sec-1">第一节</h2><h2 id="锚点">编码锚点</h2></main>',
        '<a href="#sec-1">本页锚点</a>',
        '<a href="/guide/a#sec-1">跨页锚点</a>',
        '<a href="/guide/b">相邻页</a>',
        '<a href="./b">相对相邻</a>',
        '<a href="../top">上级目录页</a>',
        '<a href="/guide/a#%E9%94%9A%E7%82%B9">URL 编码中文锚点</a>',
        '<a href="/guide/a?x=1&amp;y=2#sec-1">query 含实体</a>',
        '<a href="#docs-main">skip link</a>',
      ].join('\n'),
      ['sec-1', '锚点', 'docs-main'],
    ),
    'guide/b/index.html': PAGE_SHELL('B 页', '<main id="docs-main"><p>b</p></main>', ['docs-main']),
    'top/index.html': PAGE_SHELL('顶层', '<main id="docs-main"><p>top</p></main>', ['docs-main']),
    'custom.html': PAGE_SHELL('自定义', '<main id="docs-main"><p>custom</p></main>', ['docs-main']),
    'assets-manual/manual.pdf': '%PDF-fake',
    'files/手册.pdf': '%PDF-unicode',
    'favicon.svg': '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
  }
  const legal = scanFixture(root, legalFiles)
  const legalResult = collect({ outDir: root, ignoreDeadLinks: legal })
  check('纯函数：合法集（协议/相对/index.html/中文与编码静态文件/锚点/空 href）零误报', legalResult.issues.length === 0, JSON.stringify(legalResult.issues.slice(0, 5)))
  check('纯函数：合法集扫描计数（页面 6、链接恰 23）', legalResult.checkedPages === 6 && legalResult.checkedLinks === 23, JSON.stringify({ pages: legalResult.checkedPages, links: legalResult.checkedLinks }))

  // 与 preview 静态服务一致：clean-URL 页面只有 /guide/a/index.html 时，/guide/a.html 在磁盘不存在 → preview 返回 404 → 判死链
  const cleanUrlRoot = path.join(TMP, 'fixture-clean-url-html-ext')
  const cleanUrlFiles: Record<string, string> = {
    'guide/a/index.html': PAGE_SHELL('A 页', '<main id="docs-main"><a href="/guide/a.html">错误 html 后缀链接</a></main>'),
  }
  for (const [rel, content] of Object.entries(cleanUrlFiles)) {
    const file = path.join(cleanUrlRoot, ...rel.split('/'))
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, content, 'utf8')
  }
  const cleanUrlResult = collect({ outDir: cleanUrlRoot })
  check('纯函数：clean-URL 产物下不存在的 /guide/a.html 后缀链接判死链（与 preview 404 一致）', cleanUrlResult.issues.length === 1 && cleanUrlResult.issues[0].href === '/guide/a.html', JSON.stringify(cleanUrlResult.issues))

  // ── 2. 死路由 ──
  const deadRouteRoot = path.join(TMP, 'fixture-dead-route')
  const deadRouteFiles: Record<string, string> = {
    'guide/a.html': PAGE_SHELL('A 页', '<main id="docs-main"><a href="/no-such-page">坏链接</a></main>', ['docs-main']),
  }
  for (const [rel, content] of Object.entries(deadRouteFiles)) {
    const file = path.join(deadRouteRoot, ...rel.split('/'))
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, content, 'utf8')
  }
  const deadRouteResult = collect({ outDir: deadRouteRoot })
  check('纯函数：死路由 /no-such-page 恰报 1 条 kind=route', deadRouteResult.issues.length === 1 && deadRouteResult.issues[0].kind === 'route' && deadRouteResult.issues[0].from === '/guide/a', JSON.stringify(deadRouteResult.issues))
  check('纯函数：死路由 reason 与 target 正确', deadRouteResult.issues[0].target === '/no-such-page' && deadRouteResult.issues[0].reason.includes('/no-such-page'), deadRouteResult.issues[0].reason)

  // ── 3. 死相对链接（./missing 从 /guide/a 解析为 /guide/missing）──
  const deadRelRoot = path.join(TMP, 'fixture-dead-rel')
  for (const [rel, content] of Object.entries({
    'guide/a.html': PAGE_SHELL('A 页', '<main id="docs-main"><a href="./missing">坏相对</a></main>', ['docs-main']),
  })) {
    const file = path.join(deadRelRoot, ...rel.split('/'))
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, content, 'utf8')
  }
  const deadRel = collect({ outDir: deadRelRoot })
  check('纯函数：死相对 ./missing 解析为 /guide/missing 并报 route', deadRel.issues.length === 1 && deadRel.issues[0].target === '/guide/missing', JSON.stringify(deadRel.issues))

  // ── 4. 死锚点（跨页与本页）──
  const deadAnchorRoot = path.join(TMP, 'fixture-dead-anchor')
  for (const [rel, content] of Object.entries({
    'guide/a.html': PAGE_SHELL('A 页', '<main id="docs-main"><a href="/guide/b#不存在锚点">跨页死锚点</a><a href="#本页无此id">本页死锚点</a></main>', ['docs-main']),
    'guide/b.html': PAGE_SHELL('B 页', '<main id="docs-main"><p>b</p></main>', ['docs-main']),
  })) {
    const file = path.join(deadAnchorRoot, ...rel.split('/'))
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, content, 'utf8')
  }
  const deadAnchor = collect({ outDir: deadAnchorRoot })
  check('纯函数：跨页与本页死锚点各报 1 条 kind=anchor', deadAnchor.issues.length === 2 && deadAnchor.issues.every((issue: any) => issue.kind === 'anchor'), JSON.stringify(deadAnchor.issues))
  check('纯函数：死锚点 reason 写明缺失锚点名', deadAnchor.issues.every((issue: any) => issue.reason.includes('缺少锚点')), JSON.stringify(deadAnchor.issues.map((i: any) => i.reason)))

  // ── 5. 防误报：script / 注释 / 转义代码 ──
  const falsePositiveRoot = path.join(TMP, 'fixture-false-positive')
  for (const [rel, content] of Object.entries({
    'index.html': [
      '<!doctype html><html lang="zh-CN"><head><title>fp</title>',
      '<script>const s = \'<a href="/in-script-dead">\';</script>',
      '<!-- <a href="/in-comment"> -->',
      '</head><body id="docs-main">',
      '<pre><code>&lt;a href="/escaped-code"&gt;</code></pre>',
      '<p><a href="/">真链接</a></p>',
      '</body></html>',
    ].join('\n'),
  })) {
    fs.mkdirSync(path.dirname(path.join(falsePositiveRoot, ...rel.split('/'))), { recursive: true })
    fs.writeFileSync(path.join(falsePositiveRoot, ...rel.split('/')), content, 'utf8')
  }
  const falsePositive = collect({ outDir: falsePositiveRoot })
  check('纯函数：script / 注释 / 转义代码内的链接文本零误报', falsePositive.issues.length === 0, JSON.stringify(falsePositive.issues))

  // ── 6. ignoreDeadLinks 数组豁免（精确 + 前缀）──
  const ignoreRoot = path.join(TMP, 'fixture-ignore')
  for (const [rel, content] of Object.entries({
    'index.html': [
      '<main id="docs-main">',
      '<a href="/no-such-page">精确豁免</a>',
      '<a href="/dead-prefix-1">前缀豁免 1</a>',
      '<a href="/dead-prefix-abc">前缀豁免 2</a>',
      '<a href="/still-dead">未豁免死链</a>',
      '</main>',
    ].join('\n'),
  })) {
    fs.mkdirSync(path.dirname(path.join(ignoreRoot, ...rel.split('/'))), { recursive: true })
    fs.writeFileSync(path.join(ignoreRoot, ...rel.split('/')), content, 'utf8')
  }
  const ignoreList = collect({ outDir: ignoreRoot, ignoreDeadLinks: ['/no-such-page', '/dead-prefix-*'] })
  check('纯函数：数组豁免（精确 + 前缀）后只报未豁免的 1 条', ignoreList.issues.length === 1 && ignoreList.issues[0].href === '/still-dead', JSON.stringify(ignoreList.issues))
  const ignoreTrue = collect({ outDir: ignoreRoot, ignoreDeadLinks: true })
  check('纯函数：ignoreDeadLinks=true 完全跳过（issues 0）', ignoreTrue.issues.length === 0 && ignoreTrue.checkedLinks === 0)

  // ── 7. 路径逃逸安全：/../outside-secret 即使外文件存在也报死链 ──
  const escapeRoot = path.join(TMP, 'fixture-escape')
  fs.writeFileSync(path.join(TMP, 'outside-secret.txt'), '外部文件', 'utf8')
  for (const [rel, content] of Object.entries({
    'index.html': PAGE_SHELL('首页', '<main id="docs-main"><a href="/../outside-secret">路径逃逸</a></main>', ['docs-main']),
  })) {
    fs.mkdirSync(path.dirname(path.join(escapeRoot, ...rel.split('/'))), { recursive: true })
    fs.writeFileSync(path.join(escapeRoot, ...rel.split('/')), content, 'utf8')
  }
  const escapeResult = collect({ outDir: escapeRoot })
  check('纯函数：/../ 路径逃逸不查外部文件、按死链报告', escapeResult.issues.length === 1 && escapeResult.issues[0].kind === 'route' && escapeResult.issues[0].reason.includes('/../outside-secret') === false, JSON.stringify(escapeResult.issues))

  // ── 8. 补充分立用例（编码锚点 / query 实体 / 尾斜杠 / 目录跳过 / 404 路由 / 空模式）──
  // URL 编码中文锚点单独用例
  const encRoot = path.join(TMP, 'fixture-enc-anchor')
  for (const [rel, content] of Object.entries({
    'guide/p.html': PAGE_SHELL('编码锚点页', '<main id="docs-main"><h2 id="锚点">锚点标题</h2><a href="/guide/p#%E9%94%9A%E7%82%B9">编码链接</a></main>', ['锚点', 'docs-main']),
  })) {
    fs.mkdirSync(path.dirname(path.join(encRoot, ...rel.split('/'))), { recursive: true })
    fs.writeFileSync(path.join(encRoot, ...rel.split('/')), content, 'utf8')
  }
  const enc = collect({ outDir: encRoot })
  check('纯函数：URL 编码中文锚点解码后命中 id（0 误报）', enc.issues.length === 0, JSON.stringify(enc.issues))

  // query 含 &amp; 实体单独用例
  const queryRoot = path.join(TMP, 'fixture-query-entity')
  for (const [rel, content] of Object.entries({
    'guide/q.html': PAGE_SHELL('query 页', '<main id="docs-main"><h2 id="sec">小节</h2><a href="/guide/q?x=1&amp;y=2#sec">实体 query</a></main>', ['sec', 'docs-main']),
  })) {
    fs.mkdirSync(path.dirname(path.join(queryRoot, ...rel.split('/'))), { recursive: true })
    fs.writeFileSync(path.join(queryRoot, ...rel.split('/')), content, 'utf8')
  }
  const query = collect({ outDir: queryRoot })
  check('纯函数：query 中 &amp; 实体解码后正常（0 误报）', query.issues.length === 0, JSON.stringify(query.issues))

  // 尾斜杠链接命中路由（normRoute 归一）
  const trailingRoot = path.join(TMP, 'fixture-trailing-slash')
  for (const [rel, content] of Object.entries({
    'index.html': PAGE_SHELL('首页', '<main id="docs-main"><a href="/guide/t/">尾斜杠链接</a></main>', ['docs-main']),
    'guide/t.html': PAGE_SHELL('T 页', '<main id="docs-main"><p>t</p></main>', ['docs-main']),
  })) {
    fs.mkdirSync(path.dirname(path.join(trailingRoot, ...rel.split('/'))), { recursive: true })
    fs.writeFileSync(path.join(trailingRoot, ...rel.split('/')), content, 'utf8')
  }
  const trailing = collect({ outDir: trailingRoot })
  check('纯函数：尾斜杠链接 /guide/t/ 归一命中路由（0 误报）', trailing.issues.length === 0, JSON.stringify(trailing.issues))

  // pagefind / .vite 目录跳过
  const skipDirsRoot = path.join(TMP, 'fixture-skip-dirs')
  for (const [rel, content] of Object.entries({
    'index.html': PAGE_SHELL('首页', '<main id="docs-main"><p>ok</p></main>', ['docs-main']),
    'pagefind/dead.html': PAGE_SHELL('pagefind', '<main><a href="/pagefind-internal-dead">x</a></main>'),
    '.vite/dead.html': PAGE_SHELL('vite', '<main><a href="/vite-internal-dead">x</a></main>'),
  })) {
    fs.mkdirSync(path.dirname(path.join(skipDirsRoot, ...rel.split('/'))), { recursive: true })
    fs.writeFileSync(path.join(skipDirsRoot, ...rel.split('/')), content, 'utf8')
  }
  const skipDirs = collect({ outDir: skipDirsRoot })
  check('纯函数：pagefind / .vite 目录内的页面不参与扫描', skipDirs.checkedPages === 1 && skipDirs.issues.length === 0, JSON.stringify({ pages: skipDirs.checkedPages, issues: skipDirs.issues }))

  // 404 页面对应路由 /404 进路由表（skip link 不误报）+ 死链 from 可为 /404
  const notFoundRoot = path.join(TMP, 'fixture-404')
  for (const [rel, content] of Object.entries({
    '404.html': PAGE_SHELL('404', '<main id="docs-main"><a href="#docs-main">skip</a><a href="/no-such-x">死链</a></main>', ['docs-main']),
  })) {
    fs.mkdirSync(path.dirname(path.join(notFoundRoot, ...rel.split('/'))), { recursive: true })
    fs.writeFileSync(path.join(notFoundRoot, ...rel.split('/')), content, 'utf8')
  }
  const notFound = collect({ outDir: notFoundRoot })
  check('纯函数：404 页路由 /404 进表（skip link 不误报）且死链 from=/404', notFound.issues.length === 1 && notFound.issues[0].from === '/404' && notFound.issues[0].href === '/no-such-x', JSON.stringify(notFound.issues))

  // 空 href 也计入扫描计数
  const emptyHrefRoot = path.join(TMP, 'fixture-empty-href')
  for (const [rel, content] of Object.entries({
    'index.html': PAGE_SHELL('首页', '<main id="docs-main"><a href="">空</a></main>', ['docs-main']),
  })) {
    fs.mkdirSync(path.dirname(path.join(emptyHrefRoot, ...rel.split('/'))), { recursive: true })
    fs.writeFileSync(path.join(emptyHrefRoot, ...rel.split('/')), content, 'utf8')
  }
  const emptyHref = collect({ outDir: emptyHrefRoot })
  check('纯函数：空 href 计入扫描数且不报错', emptyHref.checkedLinks === 1 && emptyHref.issues.length === 0, JSON.stringify(emptyHref))

  // 空串豁免模式被过滤（不豁免任何链接）
  const emptyPatternRoot = path.join(TMP, 'fixture-empty-pattern')
  for (const [rel, content] of Object.entries({
    'index.html': PAGE_SHELL('首页', '<main id="docs-main"><a href="/no-such-y">死链</a></main>', ['docs-main']),
  })) {
    fs.mkdirSync(path.dirname(path.join(emptyPatternRoot, ...rel.split('/'))), { recursive: true })
    fs.writeFileSync(path.join(emptyPatternRoot, ...rel.split('/')), content, 'utf8')
  }
  const emptyPattern = collect({ outDir: emptyPatternRoot, ignoreDeadLinks: [''] })
  check('纯函数：空串豁免模式被过滤（仍报死链）', emptyPattern.issues.length === 1, JSON.stringify(emptyPattern.issues))

  // 豁免匹配路径部分（href 带 hash 时 pathPart 命中即豁免）
  const ignorePathPartRoot = path.join(TMP, 'fixture-ignore-path-part')
  for (const [rel, content] of Object.entries({
    'index.html': PAGE_SHELL('首页', '<main id="docs-main"><a href="/no-such-z#section">带 hash 的豁免</a></main>', ['docs-main']),
  })) {
    fs.mkdirSync(path.dirname(path.join(ignorePathPartRoot, ...rel.split('/'))), { recursive: true })
    fs.writeFileSync(path.join(ignorePathPartRoot, ...rel.split('/')), content, 'utf8')
  }
  const ignorePathPart = collect({ outDir: ignorePathPartRoot, ignoreDeadLinks: ['/no-such-z'] })
  check('纯函数：豁免匹配路径部分（href 带 hash 仍命中模式）', ignorePathPart.issues.length === 0, JSON.stringify(ignorePathPart.issues))
}

/** CLI 端到端用例（独立临时站点 + junction 依赖）。 */
async function cliCases(): Promise<void> {
  const site = path.join(TMP, 'site')
  const content = path.join(site, 'content')
  fs.mkdirSync(path.join(content, 'guide'), { recursive: true })
  fs.writeFileSync(path.join(TMP, 'package.json'), JSON.stringify({ name: 'dead-links-tmp', private: true, type: 'module' }, null, 2), 'utf8')
  fs.symlinkSync(path.join(ROOT, 'docs', 'node_modules'), path.join(TMP, 'node_modules'), 'junction')

  const configPath = path.join(site, 'oaspress.config.ts')
  const writeConfig = (extra = '') => {
    fs.writeFileSync(
      configPath,
      [
        "import type { DocsConfig } from 'oaspress'",
        '',
        'export default {',
        "  title: '死链冒烟',",
        "  lang: 'zh-CN',",
        "  contentDir: './content',",
        `  outDir: ${JSON.stringify(path.join(site, 'dist').replace(/\\/g, '/'))},`,
        "  search: false,",
        "  sidebar: [",
        "    { text: '指南', items: [",
        "      { text: '介绍', link: '/' },",
        "      { text: '快速开始', link: '/guide/getting-started' },",
        "      { text: '自定义页', link: '/custom' },",
        '    ] },',
        '  ],',
        extra,
        '} satisfies DocsConfig',
        '',
      ].join('\n'),
      'utf8',
    )
  }
  writeConfig()

  fs.writeFileSync(
    path.join(content, 'index.md'),
    [
      '---',
      'title: 欢迎',
      'layout: home',
      'hero:',
      '  text: 首页主标题',
      '  actions:',
      '    - text: 快速开始',
      '      link: /guide/getting-started',
      'features:',
      '  - title: 特性一',
      '    link: /custom',
      '---',
      '',
      '首页正文，含[自定义页](/custom)与[中文锚点](/guide/getting-started#中文锚点)。',
    ].join('\n'),
    'utf8',
  )
  fs.writeFileSync(
    path.join(content, 'guide', 'getting-started.md'),
    ['---', 'title: 快速开始', '---', '', '## 安装', '', '内容。', '', '## 中文锚点', '', '锚点内容。'].join('\n'),
    'utf8',
  )
  fs.writeFileSync(
    path.join(content, 'custom.html'),
    ['---', 'title: 自定义页', '---', '', '<p>自定义页内容，返回<a href="/">首页</a>。</p>'].join('\n'),
    'utf8',
  )

  const runBuild = () =>
    spawnSync(process.execPath, [CLI, 'build', '--config', configPath], { cwd: site, encoding: 'utf8', shell: false, timeout: 180_000 })

  // ── 干净站通过 ──
  let r = runBuild()
  check('CLI：干净站 build exit 0', r.status === 0, (r.stderr || r.stdout).slice(-400))
  check('CLI：stdout 含「死链检查通过」', (r.stdout || '').includes('死链检查通过'), r.stdout.slice(-300))

  // ── 注入坏链接：失败并列出链接与源页 ──
  const indexPath = path.join(content, 'index.md')
  const originalIndex = fs.readFileSync(indexPath, 'utf8')
  fs.writeFileSync(indexPath, `${originalIndex}\n[坏链接](/definitely-missing-xyz)\n`, 'utf8')
  r = runBuild()
  const combined = `${r.stderr || ''}\n${r.stdout || ''}`
  check('CLI：坏链接 build 退出码非 0', r.status !== 0, String(r.status))
  check('CLI：错误消息含死链链接与源页路由', combined.includes('/definitely-missing-xyz') && combined.includes('[/]'), combined.slice(-500))
  check('CLI：错误消息含标题行与扫描计数', combined.includes('构建期死链检查未通过') && combined.includes('共扫描'), combined.slice(0, 200))
  fs.writeFileSync(indexPath, originalIndex, 'utf8')

  // ── 数组豁免恢复 ──
  writeConfig("  ignoreDeadLinks: ['/definitely-missing-xyz'],")
  // 坏链接仍在（恢复原文后再注入一次以验证豁免真实作用于死链而非文件变化）
  fs.writeFileSync(indexPath, `${originalIndex}\n[坏链接](/definitely-missing-xyz)\n`, 'utf8')
  r = runBuild()
  check('CLI：ignoreDeadLinks 数组豁免后 build exit 0', r.status === 0, (r.stderr || r.stdout).slice(-400))

  // ── true 完全跳过 ──
  writeConfig('  ignoreDeadLinks: true,')
  r = runBuild()
  check('CLI：ignoreDeadLinks=true 完全跳过后 build exit 0', r.status === 0, (r.stderr || r.stdout).slice(-400))

  // ── 多语言侧栏回退死链拦截（en 缺翻译页）──
  fs.mkdirSync(path.join(content, 'en'), { recursive: true })
  fs.writeFileSync(path.join(content, 'en', 'index.md'), '---\ntitle: Home\n---\n\nHome page.\n', 'utf8')
  writeConfig(
    [
      "  locales: {",
      "    root: { label: '简体中文', lang: 'zh-CN' },",
      "    en: { label: 'English', lang: 'en' },",
      '  },',
    ].join('\n'),
  )
  r = runBuild()
  const multiCombined = `${r.stderr || ''}\n${r.stdout || ''}`
  check('CLI：多语言侧栏回退死链拦截（en 缺翻译页 build 非 0）', r.status !== 0, String(r.status))
  check('CLI：多语言死链错误列出 /en/guide/getting-started', multiCombined.includes('/en/guide/getting-started'), multiCombined.slice(-600))
}

test.describe('构建期死链检查回归', () => {
  test('纯函数用例 + CLI 端到端（临时 fixture 与站点，收尾清理）', async () => {
    let cleaned = false
    let sharedIntact = false
    try {
      fs.mkdirSync(TMP, { recursive: true })
      await ensureCollector()
      await pureFunctionCases()
      await cliCases()
    } finally {
      // 清理：junction 先 unlink 再删目录，校验共享依赖完好
      try { fs.unlinkSync(path.join(TMP, 'node_modules')) } catch { /* 可能未创建 */ }
      try { fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 3, retryDelay: 300 }) } catch { /* 尽力清理 */ }
      cleaned = !fs.existsSync(TMP)
      sharedIntact = fs.existsSync(path.join(ROOT, 'docs', 'node_modules', '@oas-ui', 'theme'))
      console.log(`[dead-links] 临时目录清理=${cleaned}，共享依赖完好=${sharedIntact}`)
    }
    // 原脚本对「TMP 残留 / 共享依赖受损」置退出码非 0，此处由 expect 承接
    expect(cleaned && sharedIntact, '临时目录已清理且共享依赖完好').toBe(true)
  })
})
