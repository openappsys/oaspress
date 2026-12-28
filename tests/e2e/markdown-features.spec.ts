import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { expect, test, type Browser } from '@playwright/test'
import { AxeBuilder } from '@axe-core/playwright'
import { check, AXE_TAGS } from './helpers'

/**
 * markdown 功能回归（tests/markdown-features.test.mjs 迁入标准 runner；容器插件 /
 * 代码组 / 脚注 / GitHub 式提示块 / 任务列表 / markdown 配置钩子与 dev 函数型配置热重载）。
 *
 * 三层验证，独立临时站点（.tmp-md-feat-<pid>，node_modules junction 指向 docs/，
 * 收尾先 unlink junction 再删除目录并核验共享依赖完好）：
 *  1. 单元级：直接实例化 MarkdownPipeline（构建期高亮器预载）断言 HTML 产物结构；
 *  2. 完整站点 build + preview：真实浏览器点击代码组第 2 个标签（面板显隐）、
 *     脚注锚点定位、复制按钮、axe light/dark 全扫 0 violation、console 零告警；
 *  3. dev：只改配置里 markdown.config 函数体（MARKER_A → MARKER_B，两个配置对象
 *     JSON 序列化相等）→ 必须触发自动重建重载并生效（函数型配置不走 JSON 去重）。
 *
 * 纪律：所有 server 用随机空闲端口、只杀自己 spawn 的进程树；断言 0 恒真、
 * 无失败重放。浏览器由 runner 的 browser fixture 提供（原 chromium.launch 平移）。
 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const DOCS_DIR = path.join(ROOT, 'docs')
const CLI_PATH = path.join(ROOT, 'packages', 'oaspress', 'dist', 'cli.js')
const MARKDOWN_URL = pathToFileURL(path.join(ROOT, 'packages', 'oaspress', 'dist', 'markdown.js')).href

const TMP = path.join(ROOT, `.tmp-md-feat-${process.pid}`)
const CONTENT = path.join(TMP, 'site-content')
const CONFIG_PATH = path.join(TMP, 'oaspress.config.ts')
const PAGE_PATH = path.join(CONTENT, 'features.md')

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

async function waitUntil<T>(fn: () => Promise<T> | T, { timeoutMs = 25000, intervalMs = 200, label = '' } = {}): Promise<T> {
  const deadline = Date.now() + timeoutMs
  let last: T | undefined
  while (Date.now() < deadline) {
    last = await fn()
    if (last) return last
    await sleep(intervalMs)
  }
  throw new Error(`超时未满足条件：${label}（最后返回：${JSON.stringify(last)?.slice(0, 200)}）`)
}

async function fetchText(url: string): Promise<{ status: number; text: string }> {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(15000), cache: 'no-store' })
    return { status: r.status, text: await r.text() }
  } catch {
    return { status: 0, text: '' }
  }
}

/* ── 测试页 markdown（覆盖全部新语法）────────────────────────── */
const F = '```'
const PAGE_MD = [
  '---',
  'title: 新语法总览',
  '---',
  '',
  '# 新语法总览',
  '',
  '## 代码组',
  '',
  '::: code-group',
  `${F}bash [pnpm]`,
  'pnpm install',
  F,
  `${F}sh`,
  'npm install',
  F,
  `${F}ts {1} [bun]`,
  "const runtime = 'bun' // [!code highlight]",
  F,
  ':::',
  '',
  `${F}sh {1}`,
  'echo plain-no-group',
  F,
  '',
  '## 脚注',
  '',
  '正文带脚注引用[^1]，同一脚注再引用一次[^1]，另一个脚注[^long]。',
  '',
  '[^1]: 第一个脚注内容。',
  '[^long]: 长脚注内容，多行说明都可以。',
  '',
  '## 提示块',
  '',
  '> [!NOTE] 自定义标题',
  '> 正文 **粗体** 与 [链接](/)。',
  '',
  '> [!TIP]',
  '> 默认标题提示。',
  '',
  '> [!IMPORTANT]',
  '> 重要事项。',
  '',
  '> [!WARNING]',
  '> 警告事项。',
  '',
  '> [!CAUTION]',
  '> 危险事项。',
  '',
  '> 普通引用保持原生。',
  '',
  '## 任务列表',
  '',
  '- [x] 已完成事项',
  '- [ ] 待办事项',
  '',
  '1. 普通有序列表对照项',
  '',
  '## 行内长代码窄屏断词',
  '',
  '行内地址 `https://oaspress.dev/guide/a` 与无连字符超长标识 `Xk9m2Pq7R4vL8nB1cZ6tY3wS5aD0fGhJ9Kp2Qm7Rx4Lv8Tn1Bz` 在移动端不得撑宽页面。',
  '',
  '## 示例块开闭形态',
  '',
  '独占行写法（经典块级）：',
  '',
  '<oaspress-demo title="独占行示例">',
  '<p>块级示例内容</p>',
  '</oaspress-demo>',
  '',
  '同行成对写法：开头 <oaspress-demo title="同行成对示例"> <p>同行内容</p> </oaspress-demo> 结尾。',
  '',
  '跨行混排：行文开头 <oaspress-demo title="跨行混排示例">',
  '<p>混排内容</p>',
  '</oaspress-demo>',
  '',
  '行内代码提及 `<oaspress-demo>` 与 `</oaspress-demo>` 不应被误认为示例块。',
  '',
  `${F}html`,
  '<oaspress-demo title="围栏内写法">',
  '</oaspress-demo>',
  F,
  '',
  '页面级脚本引用与展示文本（展示文本不得被改写为产物路径）：',
  '',
  '<script type="module" src="/assets/scripts/counter.mjs"></script>',
  '',
  '<p>真实写法展示（html_block 逐字保留真实引号）：<code>&lt;script src="/assets/scripts/counter.mjs"&gt;&lt;/script&gt;</code></p>',
  '',
].join('\n')

const UNIT_SOURCE = [
  '::: tip 提示标题',
  '内容 **粗体** 列表：',
  '',
  '- 甲',
  '- 乙',
  ':::',
  '',
  ':::: warning 外层',
  '::: tip 内层',
  '嵌套内容',
  ':::',
  '外层尾部',
  '::::',
  '',
  `${F}md`,
  '::: tip 围栏内',
  ':::',
  F,
  '',
  ':::foobar 神秘',
  '未知容器',
  ':::',
  '',
  '孤立标记：',
  '',
  ':::',
  '',
  '::: tip 未闭合容器',
  '没有闭合标记',
  '',
  '后续段落',
  '',
  '::: details 折叠标题',
  '折叠内容',
  ':::',
  '',
  '::: details',
  '无标题折叠',
  ':::',
].join('\n')

/** 从渲染产物里提取全部 <pre><code>…</code></pre> 片段（围栏内容审查用）。 */
function codeSnippets(html: string): string[] {
  return [...html.matchAll(/<pre[^>]*><code>([\s\S]*?)<\/code><\/pre>/g)].map((m) => m[1])
}

/* ── 1. 单元级：MarkdownPipeline 直跑 ─────────────────────────── */
async function unitChecks(): Promise<void> {
  console.log('\n[单元级] MarkdownPipeline 产物断言')
  const { collectLanguages, createHighlighterFor, MarkdownPipeline, transformContainers } =
    await import(MARKDOWN_URL)
  const site = { title: 't', sidebar: [] }
  const sources = [UNIT_SOURCE, PAGE_MD]
  const highlighter = await createHighlighterFor(collectLanguages(sources))

  const pipeline = new MarkdownPipeline(highlighter, site)
  const html = pipeline.render(UNIT_SOURCE, '/unit', undefined).bodyHtml

  // 容器核心
  check('tip 容器 → oas-alert type=info + title 属性', html.includes('<oas-alert type="info" title="提示标题">'))
  check('容器内 markdown（粗体 + 列表）正常渲染', html.includes('内容 <strong>粗体</strong>') && html.includes('<li>甲</li>'))
  const opens = [...html.matchAll(/<oas-alert([^>]*)>/g)].map((m) => m[1])
  const closes = html.match(/<\/oas-alert>/g) ?? []
  check('嵌套容器（4 冒号 > 3 冒号）开闭配对且外层尾段在内层外', html.includes('<oas-alert type="warning" title="外层">') && html.includes('<oas-alert type="info" title="内层">') && html.indexOf('外层尾部') > html.indexOf('</oas-alert>\n<p>外层尾部'))
  {
    // 同名同冒号嵌套用更多冒号区分：外层尾部段落必须落在「内层闭」与「外层闭」之间（无裸 ::: 段落）
    const nestedAt = html.indexOf('<oas-alert type="warning" title="外层">')
    const tailAt = html.indexOf('<p>外层尾部</p>')
    const innerCloseAt = html.indexOf('</oas-alert>', nestedAt)
    const outerCloseAt = tailAt === -1 ? -1 : html.indexOf('</oas-alert>', tailAt)
    check('外层尾部段落渲染在内层闭合之后、外层闭合之前（冒号数配对不误关）', nestedAt !== -1 && tailAt !== -1 && innerCloseAt !== -1 && innerCloseAt < tailAt && outerCloseAt !== -1)
    // 嵌套容器区段（外层 open → 外层 close）内不得有裸 ::: 段落（配对干净闭合；孤立 ::: 用例另行断言原样保留）
    const outerCloseEnd = outerCloseAt === -1 ? nestedAt : outerCloseAt + '</oas-alert>'.length
    check('嵌套容器区段内无裸 ::: 段落', nestedAt !== -1 && !/<p>:::<\/p>/.test(html.slice(nestedAt, outerCloseEnd)))
  }
  check('外层尾部段落紧接内层闭合后、外层闭合前（无跨标签吞并）', (() => {
    const o = html.indexOf('<oas-alert type="warning" title="外层">')
    const t = html.indexOf('<p>外层尾部</p>', o)
    const oc = t === -1 ? -1 : html.indexOf('</oas-alert>', t)
    return o !== -1 && t > o && oc > t && /<p>嵌套内容<\/p>\s*<\/oas-alert>\s*<p>外层尾部<\/p>\s*<\/oas-alert>/.test(html.slice(o, oc + '</oas-alert>'.length))
  })())
  check('三层容器嵌套时 alert 开/闭标签数量相等', opens.length === closes.length && opens.length >= 4, `open=${opens.length} close=${closes.length}`)
  // 栈式配对回归：内外层同用 3 个冒号也必须正确嵌套（闭标记先闭内层再闭外层）
  const threeColonSrc = [
    '::: warning 三冒号外层', '', '外层头', '',
    '::: tip 三冒号内层', '', '内层体', ':::', '',
    '回到外层', ':::', '',
    '容器外段落',
  ].join('\n')
  const threeHtml = pipeline.render(threeColonSrc, '/nested3', undefined).bodyHtml
  const oAt3 = threeHtml.indexOf('<oas-alert type="warning" title="三冒号外层">')
  const iAt3 = threeHtml.indexOf('<oas-alert type="info" title="三冒号内层">')
  const firstClose3 = threeHtml.indexOf('</oas-alert>', iAt3)
  const backAt3 = threeHtml.indexOf('<p>回到外层</p>')
  const secondClose3 = threeHtml.indexOf('</oas-alert>', firstClose3 + 1)
  const outAt3 = threeHtml.indexOf('<p>容器外段落</p>')
  check('同写 3 个冒号嵌套（栈式配对）正常闭合且外层尾段在内层外、正文段在容器外',
    oAt3 !== -1 && iAt3 > oAt3 && firstClose3 > iAt3 && backAt3 > firstClose3 && secondClose3 > backAt3 && outAt3 > secondClose3,
    threeHtml.slice(0, 320),
  )
  const enPipeline = new MarkdownPipeline(highlighter, { title: 't', sidebar: [], lang: 'en' })
  const enTaskHtml = enPipeline.render('- [x] done item\n- [ ] todo item\n', '/en-task', undefined).bodyHtml
  check('英文环境任务列表 checkbox aria-label 用英文词表（Completed / Incomplete）',
    enTaskHtml.includes('aria-label="Completed"') && enTaskHtml.includes('aria-label="Incomplete"') && !enTaskHtml.includes('aria-label="已完成"'),
    enTaskHtml.slice(0, 260),
  )
  const noBlankCloseHtml = pipeline.render('::: tip 无外空行\n正文紧接闭标记\n:::\n', '/nob', undefined).bodyHtml
  check('闭标记前无空行也不被吞进前一段落文本', noBlankCloseHtml.includes('<p>正文紧接闭标记</p>') && !/<p>[^<]*:::/.test(noBlankCloseHtml), noBlankCloseHtml)
  const zhPipeline = new MarkdownPipeline(highlighter, { title: 't', sidebar: [], lang: 'zh-CN' })
  const zhTaskHtml = zhPipeline.render('- [x] 完成事项\n', '/zh-task', undefined).bodyHtml
  check('中文环境任务列表 checkbox aria-label 用中文词表', zhTaskHtml.includes('aria-label="已完成"'), '')
  const snippets = codeSnippets(html)
  check('代码围栏内的 ::: 与 ::: tip 原样进入 <code> 文本', snippets.some((c) => c.includes('::: tip 围栏内') && c.includes(':::')), snippets.map((s) => s.slice(0, 80)).join(' | '))
  check('代码围栏内容未产生任何 oas-alert 标签', snippets.every((c) => !c.includes('oas-alert')))
  check('未知容器 :::foobar 按普通文本保留', html.includes(':::foobar 神秘') && html.includes('未知容器'))
  check('孤立的 ::: 闭标记按普通文本保留', html.includes('<p>:::</p>'))
  check('未闭合容器优雅闭合且后续段落不被吞进 alert', html.indexOf('<p>后续段落</p>') > html.indexOf('没有闭合标记') && html.indexOf('</oas-alert>') < html.indexOf('<p>后续段落</p>'))
  check('details 有标题 → header 属性 + default-open', html.includes('<oas-collapsible header="折叠标题" default-open>'))
  check('details 无标题 → 仅 default-open', /<oas-collapsible default-open>/.test(html))

  // 容器类型映射与历史契约一致
  const mappingSource = ['::: tip a', ':::', '::: info a', ':::', '::: success a', ':::', '::: warning a', ':::', '::: danger a', ':::', '::: error a', ':::'].join('\n')
  const mappingHtml = new MarkdownPipeline(highlighter, site).render(mappingSource, '/map', undefined).bodyHtml
  check('容器映射 tip→info / info→info / success→success', mappingHtml.includes('type="info"') && (mappingHtml.match(/type="info"/g) ?? []).length === 2 && mappingHtml.includes('type="success"'))
  check('容器映射 warning→warning / danger→error / error→error', (mappingHtml.match(/type="warning"/g) ?? []).length === 1 && (mappingHtml.match(/type="error"/g) ?? []).length === 2)

  // 代码组（页面源：PAGE_MD）
  const pagePipeline = new MarkdownPipeline(highlighter, site)
  const pageHtml = pagePipeline.render(PAGE_MD, '/features', undefined).bodyHtml
  check('code-group → oas-tabs（docs-code-group 类 + active 指向首面板）', pageHtml.includes('<oas-tabs class="docs-code-group" active="cg-1-0">'))
  check('code-group 面板标签取 [标签]（pnpm/bun），无标签回退语言名（bash）', pageHtml.includes('label="pnpm"') && pageHtml.includes('label="bun"') && pageHtml.includes('label="bash"'))
  check('code-group 面板 value 页内唯一（cg-1-0/1/2）', pageHtml.includes('value="cg-1-0"') && pageHtml.includes('value="cg-1-1"') && pageHtml.includes('value="cg-1-2"'))
  check('code-group 面板外的普通围栏不受影响', pageHtml.includes('<oas-tab-panel') && codeSnippets(pageHtml).some((c) => c.includes('plain-no-group')))
  check('code-group 的 [标签] 不残留在产物（不进 Shiki meta）', !pageHtml.includes('[pnpm]') && !pageHtml.includes('[bun]'))
  check('code-group 复用行高亮增强（meta {1} → highlighted 行）', /value="cg-1-2"[\s\S]*?class="line highlighted"/.test(pageHtml))
  check('code-group 无标签围栏回退规范化语言名（sh → bash）', pageHtml.includes('label="bash"'))

  // 脚注
  const refs = pageHtml.match(/<sup class="footnote-ref">/g) ?? []
  check('脚注引用上标 3 处（含重复引用）', refs.length === 3)
  check('重复引用 caption 带子序号（[1:1]）且指向同脚注', pageHtml.includes('[1:1]') && pageHtml.includes('id="fnref1:1"'))
  check('文末脚注区（hr.footnotes-sep + section.footnotes + ol.footnotes-list）', pageHtml.includes('hr class="footnotes-sep"') && pageHtml.includes('<section class="footnotes">') && pageHtml.includes('footnotes-list'))
  check('脚注返回锚点 href 指向引用位（#fnref1）', pageHtml.includes('href="#fnref1" class="footnote-backref"'))

  // GitHub 式提示块
  check('NOTE → info + 自定义标题（同行文本）', pageHtml.includes('<oas-alert type="info" title="自定义标题">'))
  check('TIP → success + 默认标题 Tip', pageHtml.includes('<oas-alert type="success" title="Tip">'))
  check('IMPORTANT → warning + 默认标题 Important', pageHtml.includes('<oas-alert type="warning" title="Important">'))
  check('WARNING → warning + 默认标题 Warning', pageHtml.includes('<oas-alert type="warning" title="Warning">'))
  check('CAUTION → error + 默认标题 Caution', pageHtml.includes('<oas-alert type="error" title="Caution">'))
  check('提示块正文 markdown（粗体 + 链接）正常渲染', pageHtml.includes('<strong>粗体</strong>') && /title="自定义标题"[\s\S]*?<a href="\/"/.test(pageHtml))
  const bq = pageHtml.match(/<blockquote>([\s\S]*?)<\/blockquote>/g) ?? []
  check('普通引用保持原生 blockquote 且不被转成 alert', bq.length === 1 && bq[0].includes('普通引用保持原生'))

  // 任务列表
  const boxes = [...pageHtml.matchAll(/<input type="checkbox" class="docs-task-checkbox"([^>]*)>/g)].map((m) => m[1])
  check('任务列表 2 个禁用 checkbox（1 checked 1 未选）', boxes.length === 2 && / disabled/.test(boxes[0]) && / disabled checked/.test(boxes[0]) && !/ checked/.test(boxes[1] ?? ''), JSON.stringify(boxes))
  check('任务 checkbox 带可读 aria-label（未设 lang 夹具回落英文词表 Completed / Incomplete）', /aria-label="Completed"/.test(boxes[0]) && /aria-label="Incomplete"/.test(boxes[1]), JSON.stringify(boxes))
  check('任务前缀剥除（[x] 不残留）且内容保留', pageHtml.includes('已完成事项') && !pageHtml.includes('[x]'))
  check('任务列表 / 任务项类名（docs-task-list / docs-task-item）', /<(ul|ol) class="docs-task-list">/.test(pageHtml) && (pageHtml.match(/li class="docs-task-item">/g) ?? []).length === 2)
  const plainLiWithoutTaskClass = [...pageHtml.matchAll(/<li([^>]*)>([\s\S]*?)<\/li>/g)].some((m) => m[2].includes('普通有序列表对照项') && !String(m[1]).includes('docs-task-item'))
  check('普通列表项不误伤（无任务类、独立列表）', plainLiWithoutTaskClass)

  // 示例块开闭形态：独占行 / 同行成对 / 跨行混排全捕获 + 防误认护栏
  const demoEls = [...pageHtml.matchAll(/<oaspress-demo([^>]*)>/g)].map((m) => m[1])
  check(
    '示例块三形态全部捕获且均带 data-source（独占行 / 同行成对 / 跨行混排）',
    (pageHtml.match(/<oaspress-demo/g) ?? []).length === 3 &&
      demoEls.every((a) => a.includes('data-source=')) &&
      demoEls.some((a) => a.includes('title="独占行示例"')) &&
      demoEls.some((a) => a.includes('title="同行成对示例"')) &&
      demoEls.some((a) => a.includes('title="跨行混排示例"')),
    JSON.stringify(demoEls),
  )
  check('同行成对示例的前文与后文行文保留', pageHtml.includes('同行成对写法：开头') && pageHtml.includes('结尾。'))
  check('跨行混排示例的开标签前行文保留', pageHtml.includes('跨行混排：行文开头'))
  check('行内代码提及不误认（转义文本原样保留）', pageHtml.includes('<code>&lt;oaspress-demo&gt;</code>'))
  check('围栏内示例写法原样进入 code 文本（不捕获）', codeSnippets(pageHtml).some((c) => c.replace(/<[^>]+>/g, '').includes('&#x3C;oaspress-demo title="围栏内写法"')), codeSnippets(pageHtml).map((s) => s.replace(/<[^>]+>/g, '').slice(0, 60)).join(' | '))
  check('页面脚本真实标签与展示文本在 pipeline 级均原样（改写只发生在构建期）', pageHtml.includes('src="/assets/scripts/counter.mjs"') && pageHtml.includes('&lt;script src="/assets/scripts/counter.mjs"&gt;'))

  // markdown.options 覆盖与用户钩子
  const noHtml = new MarkdownPipeline(highlighter, { ...site, markdown: { options: { html: false } } })
    .render('文本 <b>加粗</b> 结束', '/nohtml', undefined).bodyHtml
  check('markdown.options.html=false 时原始 HTML 转义为文本', noHtml.includes('&lt;b&gt;加粗&lt;/b&gt;') && !noHtml.includes('<b>'))
  const hookPipeline = new MarkdownPipeline(highlighter, {
    ...site,
    markdown: {
      config(md: any) {
        md.renderer.rules.paragraph_open = (tokens: any, idx: number, options: any, _env: any, self: any) =>
          self.renderToken(tokens, idx, options).replace(/^<p>/, '<p data-md-hook="yes">')
      },
    },
  })
  const hookHtml = hookPipeline.render('段落文本', '/hook', undefined).bodyHtml
  check('markdown.config 用户钩子被调用且输出生效', hookHtml.includes('<p data-md-hook="yes">段落文本</p>'))
  check('transformContainers 旧导出仍存在（deprecated 保留）', typeof transformContainers === 'function')

  await highlighter.dispose()
}

/* ── 2. 完整站点：build + preview + 浏览器 ───────────────────── */
function writeConfig(marker: string): void {
  const src = [
    "import type { DocsConfig } from 'oaspress'",
    '',
    'export default {',
    "  title: 'MdFeatSite',",
    "  lang: 'zh-CN',",
    "  contentDir: './site-content',",
    "  sidebar: [{ text: '功能', items: [{ text: '新语法总览', link: '/features' }] }],",
    '  markdown: {',
    '    config(md) {',
    '      md.renderer.rules.paragraph_open = (tokens, idx, options, env, self) => {',
    "        const inner = self.renderToken(tokens, idx, options)",
    `        return inner.replace(/^<p>/, '<p data-md-hook="${marker}">')`,
    '      }',
    '    },',
    '  },',
    '} satisfies DocsConfig',
    '',
  ].join('\n')
  fs.writeFileSync(CONFIG_PATH, src, 'utf8')
}

async function buildPreviewChecks(browser: Browser): Promise<void> {
  console.log('\n[build+preview] 站点产物与浏览器交互')
  const build = spawnSync(process.execPath, [CLI_PATH, 'build'], {
    cwd: TMP, shell: false, encoding: 'utf8', timeout: 240000, stdio: ['ignore', 'pipe', 'pipe'],
  })
  check('临时站点 oaspress build 成功（exit 0，含死链检查）', build.status === 0, (build.stdout + build.stderr).slice(-900))
  const builtHtml = fs.readFileSync(path.join(TMP, 'dist', 'features', 'index.html'), 'utf8')
  check('build 产物含 data-md-hook 用户钩子标记', builtHtml.includes('data-md-hook="MARKER_A"'))
  check('build 产物含代码组结构与全部面板', builtHtml.includes('class="docs-code-group"') && builtHtml.includes('value="cg-1-0"') && builtHtml.includes('label="bun"'))

  // 页面级脚本标签边界感知改写：真实标签 → 产物路径；展示文本与注释不动
  //（产物文件名取 Vite 输入键 pageScript<N>-<hash>.js，非源文件名）
  const rewrittenSrc = builtHtml.match(/<script type="module" src="\.\.\/assets\/[^"]+"/)
  check('页面脚本 src 改写为带 hash 产物相对路径（真实 script 标签）', rewrittenSrc !== null && String(rewrittenSrc[0]).includes('pageScript'), (builtHtml.match(/<script[^>]*src="[^"]*"/g) ?? []).join(' | '))
  check('展示用转义文本的 src 不被改写（保留原始内容根路径）', builtHtml.includes('&lt;script src="/assets/scripts/counter.mjs"&gt;') && !builtHtml.includes('<script type="module" src="/assets/scripts/counter.mjs"'))
  check('示例块三形态在构建产物中均带 data-source（同行成对被捕获）', (builtHtml.match(/<oaspress-demo/g) ?? []).length === 3 && builtHtml.includes('title="同行成对示例" data-source='), String((builtHtml.match(/<oaspress-demo/g) ?? []).length))

  const port = await findFreePort()
  const preview = spawn(process.execPath, [CLI_PATH, 'preview', '--port', String(port)], {
    cwd: TMP, stdio: ['ignore', 'pipe', 'pipe'],
  })
  let previewOutput = ''
  preview.stdout?.on('data', (c) => { previewOutput += c })
  preview.stderr?.on('data', (c) => { previewOutput += c })
  const base = `http://127.0.0.1:${port}`
  let previewExitedOk = false
  try {
    await waitUntil(async () => (await fetchText(`${base}/features`)).status === 200, { label: 'preview ready', timeoutMs: 30000 })
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
    const page = await context.newPage()
    const consoleIssues: string[] = []
    const pageErrors: string[] = []
    page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') consoleIssues.push(`${m.type()}: ${m.text()}`) })
    page.on('pageerror', (e) => pageErrors.push(e.message))

    await page.goto(`${base}/features`, { waitUntil: 'networkidle' })
    await page.waitForFunction(() => {
      const tabs = document.querySelector('oas-tabs.docs-code-group')
      return tabs && tabs.shadowRoot !== null
    }, null, { timeout: 15000 })
    check('oas-tabs 组件按需加载升级（shadowRoot 就绪）', true)

    const panels = page.locator('oas-tabs.docs-code-group > oas-tab-panel, oas-tabs.docs-code-group oas-tab-panel')
    const panelCount = await panels.count()
    check('页面渲染 3 个代码组面板', panelCount === 3, `count=${panelCount}`)
    const hiddenBefore = await page.evaluate(() => [...document.querySelectorAll('oas-tabs.docs-code-group oas-tab-panel')].map((p) => p.hidden))
    check('初始态：第 1 面板可见、其余 hidden', hiddenBefore[0] === false && hiddenBefore[1] === true && hiddenBefore[2] === true, JSON.stringify(hiddenBefore))

    // 真鼠标点击第 2 个标签（穿透 shadow 的 .tab 按钮）
    const tabButtons = page.locator('oas-tabs.docs-code-group .tab')
    await tabButtons.nth(1).click()
    await page.waitForFunction(() => {
      const ps = [...document.querySelectorAll('oas-tabs.docs-code-group oas-tab-panel')]
      return ps[1] && ps[1].hidden === false && ps[0].hidden === true
    }, null, { timeout: 8000 })
    check('真点击第 2 个标签 → 面板 2 可见、面板 1 隐藏', true)
    const activeAttr = await page.evaluate(() => document.querySelector('oas-tabs.docs-code-group')?.getAttribute('active'))
    check('点击后宿主 active 同步为第 2 面板 value（cg-1-1）', activeAttr === 'cg-1-1', String(activeAttr))

    const highlightInPanel = await page.evaluate(() => {
      const p = [...document.querySelectorAll('oas-tabs.docs-code-group oas-tab-panel')][2]
      return p.querySelector('.docs-code .line.highlighted') !== null
    })
    check('面板内代码为 Shiki 高亮产物（span.line 结构）', await page.evaluate(() => document.querySelectorAll('oas-tabs.docs-code-group .docs-code .line').length >= 3))
    check('代码组面板内行高亮（meta {1}）生效', highlightInPanel)
    const copyLabel = await page.locator('oas-tabs.docs-code-group .docs-code-copy').first().getAttribute('aria-label')
    check('复制按钮 aria-label 走词表（复制代码）', copyLabel === '复制代码', String(copyLabel))

    // 脚注：引用 → 文末条目 → 返回锚点
    const refHref = await page.locator('sup.footnote-ref a').first().getAttribute('href')
    check('脚注引用 href 指向 #fn1', refHref === '#fn1', String(refHref))
    await page.locator('sup.footnote-ref a').first().click()
    await page.waitForFunction(() => location.hash === '#fn1' && document.getElementById('fn1') !== null, null, { timeout: 8000 })
    check('点击脚注引用 → hash 定位到文末脚注条目', true)
    const backHref = await page.locator('section.footnotes .footnote-backref').first().getAttribute('href')
    check('脚注返回锚点 href（#fnref1）', backHref === '#fnref1', String(backHref))

    // GitHub 式提示块与任务列表（DOM 核对；oas-alert 升级后移除宿主 title 属性防
    // 原生 tooltip 双渲染，标题读 shadow 内 [part="title"] 文本）
    const alertTypes = await page.evaluate(() => [...document.querySelectorAll('.docs-content oas-alert')].map((a) => `${a.getAttribute('type')}|${a.shadowRoot?.querySelector('[part="title"]')?.textContent ?? ''}`))
    for (const want of ['info|自定义标题', 'success|Tip', 'warning|Important', 'warning|Warning', 'error|Caution']) {
      check(`页面 Alert：${want}`, alertTypes.includes(want), JSON.stringify(alertTypes))
    }
    check('普通引用保持原生 blockquote（DOM）', await page.evaluate(() => document.querySelector('.docs-content blockquote') !== null && document.querySelector('.docs-content blockquote').textContent.includes('普通引用保持原生')))
    const taskState = await page.evaluate(() => [...document.querySelectorAll('.docs-task-checkbox')].map((c) => ({ checked: c.hasAttribute('checked'), disabled: c.hasAttribute('disabled'), label: c.getAttribute('aria-label') })))
    check('任务列表 DOM：2 checkbox、disabled、1 checked', taskState.length === 2 && taskState[0].checked && taskState[1].checked === false && taskState.every((t) => t.disabled), JSON.stringify(taskState))
    const listStyle = await page.evaluate(() => getComputedStyle(document.querySelector('.docs-task-list')).listStyleType)
    check('任务列表无圆点（list-style-type: none）', listStyle === 'none', String(listStyle))

    // axe：light + dark 全扫（与旧 a11y 门禁同规则集，0 忽略）
    await page.waitForTimeout(400)
    const lightScan = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze()
    check('axe light：新语法页 0 violation', lightScan.violations.length === 0, JSON.stringify(lightScan.violations.map((v) => `${v.id}(${v.nodes.length})`)))
    await page.evaluate(() => document.documentElement.classList.add('dark'))
    await page.waitForTimeout(400)
    const darkScan = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze()
    check('axe dark：新语法页 0 violation', darkScan.violations.length === 0, JSON.stringify(darkScan.violations.map((v) => `${v.id}(${v.nodes.length})`)))
    await page.evaluate(() => document.documentElement.classList.remove('dark'))

    // 移动端（390×844）行内长代码断词回归：无连字符长 URL / 超长 token 不得撑宽全页；
    // 块级 pre code 保持横向滚动而非折行。撤掉 base.css 的 overflow-wrap: anywhere 本组必红。
    await page.setViewportSize({ width: 390, height: 844 })
    await page.waitForTimeout(200)
    const inlineWrap = await page.evaluate(() => {
      const inline = [...document.querySelectorAll('main.docs-content :not(pre) > code')].find((c) => (c.textContent || '').startsWith('Xk9m2Pq7'))
      const blockCode = document.querySelector('main.docs-content pre code')
      const doc = document.documentElement
      return {
        foundInline: Boolean(inline),
        inlineOverflowWrap: inline ? getComputedStyle(inline).overflowWrap : null,
        blockWhiteSpace: blockCode ? getComputedStyle(blockCode).whiteSpace : null,
        docScrollWidth: doc.scrollWidth,
        docClientWidth: doc.clientWidth,
      }
    })
    check('移动端行内 code overflow-wrap = anywhere（长 token 可断词）', inlineWrap.foundInline && inlineWrap.inlineOverflowWrap === 'anywhere', JSON.stringify(inlineWrap))
    check('移动端 390px 下 documentElement 无横向溢出（scrollWidth <= clientWidth）', inlineWrap.docScrollWidth <= inlineWrap.docClientWidth, JSON.stringify(inlineWrap))
    check('块级代码 pre code 仍为 pre 不折行（代码块横向滚动语义未破坏）', inlineWrap.blockWhiteSpace === 'pre', String(inlineWrap.blockWhiteSpace))

    check('全程 pageerror = 0', pageErrors.length === 0, JSON.stringify(pageErrors.slice(0, 3)))
    check('全程 console error/warning = 0', consoleIssues.length === 0, JSON.stringify(consoleIssues.slice(0, 5)))
    await context.close()
  } finally {
    // Windows 上 kill() 终止的子进程 signalCode='SIGTERM' 而 exitCode 恒 null，退出判定两者都查
    const previewExited = () => preview.exitCode !== null || preview.signalCode !== null
    if (!previewExited()) {
      preview.kill()
      try {
        await waitUntil(previewExited, { timeoutMs: 6000, intervalMs: 150, label: 'preview graceful exit' })
      } catch {}
      if (!previewExited()) {
        if (process.platform === 'win32') {
          try { spawnSync('taskkill', ['/PID', String(preview.pid), '/T', '/F'], { stdio: 'ignore' }) } catch {}
        } else {
          try { preview.kill('SIGKILL') } catch {}
        }
        try {
          await waitUntil(previewExited, { timeoutMs: 6000, intervalMs: 150, label: 'preview forced exit' })
        } catch {}
      }
    }
    previewExitedOk = previewExited()
  }
  check('preview 进程已退出（清场）', previewExitedOk)
}

/* ── 3. dev：只改 markdown.config 函数体 → 热重载生效 ───────────── */
function startDev(port: number) {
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
  const child = spawn(process.execPath, ['--input-type=module', '-e', wrapper, CONFIG_PATH, String(port)], {
    cwd: TMP, stdio: ['ignore', 'pipe', 'pipe', 'ipc'], shell: false,
  })
  let output = ''
  child.stdout?.on('data', (c) => { output += c.toString() })
  child.stderr?.on('data', (c) => { output += c.toString() })
  return { child, getOutput: () => output }
}

async function stopTree(child: any): Promise<void> {
  if (!child || child.exitCode !== null) return
  const exited = new Promise((resolve) => child.once('exit', resolve))
  if (child.connected) child.send('close')
  const graceful = await Promise.race([exited.then(() => true), sleep(8000).then(() => false)])
  if (!graceful) {
    if (process.platform === 'win32') {
      try { spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }) } catch {}
      if (child.exitCode === null) child.kill('SIGKILL')
    } else {
      try { child.kill('SIGKILL') } catch {}
    }
    await Promise.race([exited, sleep(3000)])
  }
}

async function devReloadChecks(): Promise<void> {
  console.log('\n[dev] 函数型配置热重载（MARKER_A → MARKER_B）')
  writeConfig('MARKER_A')
  const port = await findFreePort()
  const base = `http://localhost:${port}`
  const started = startDev(port)
  const child = started.child
  let devExitedOk = false
  try {
    await waitUntil(async () => {
      const r = await fetchText(`${base}/features`)
      return r.status === 200 && r.text.includes('data-md-hook="MARKER_A"') ? r.text : null
    }, { label: 'dev ready with MARKER_A', timeoutMs: 90000 })
    check('dev 启动且初始页面含 MARKER_A（用户钩子生效）', true)

    const before = fs.readFileSync(CONFIG_PATH, 'utf8')
    writeConfig('MARKER_B')
    const after = fs.readFileSync(CONFIG_PATH, 'utf8')
    check('配置变更仅为函数体内标记词（除 MARKER 外逐字节相同 → JSON 序列化相等的前提成立）', before.replace(/MARKER_A/g, 'MARKER_B') === after)

    await waitUntil(() => started.getOutput().includes('配置已重载'), { label: 'config reload log', timeoutMs: 30000 })
    check('dev 自动重启重建（日志出现「配置已重载」）', started.getOutput().includes('restarting server...'))
    const reloadedHtml = await waitUntil(async () => {
      const r = await fetchText(`${base}/features`)
      return r.status === 200 && r.text.includes('data-md-hook="MARKER_B"') && !r.text.includes('MARKER_A') ? r.text : null
    }, { label: 'page with MARKER_B', timeoutMs: 30000 })
    check('重载后页面含 MARKER_B 且不再含 MARKER_A', reloadedHtml.includes('data-md-hook="MARKER_B"'))
    check('同一进程（PID 不变）完成函数配置热重载', child.exitCode === null && child.pid > 0)
  } finally {
    await stopTree(child)
    devExitedOk = child.exitCode !== null
  }
  check('dev 进程已优雅退出（IPC close）', devExitedOk)
}

/* ── test 主体（原 main 平移）──────────────────────────────────── */
test.describe('markdown 功能回归', () => {
  test('单元级 MarkdownPipeline + build/preview 浏览器交互 + dev 函数型配置热重载', async ({ browser }) => {
    fs.mkdirSync(CONTENT, { recursive: true })
    fs.writeFileSync(path.join(TMP, 'package.json'), JSON.stringify({ name: 'md-feat-tmp', private: true, type: 'module' }, null, 2), 'utf8')
    fs.symlinkSync(path.join(DOCS_DIR, 'node_modules'), path.join(TMP, 'node_modules'), 'junction')
    fs.writeFileSync(PAGE_PATH, PAGE_MD, 'utf8')
    fs.writeFileSync(path.join(CONTENT, 'index.md'), '---\ntitle: 首页\n---\n\n# 首页\n\n临时站点首页（供脚注示例链接与死链检查锚定）。\n', 'utf8')
    // 页面级脚本 fixture：features.md 里的真实 script 标签引用它（构建期收集打包并改写 src）
    fs.mkdirSync(path.join(CONTENT, 'assets', 'scripts'), { recursive: true })
    fs.writeFileSync(path.join(CONTENT, 'assets', 'scripts', 'counter.mjs'), "document.documentElement.dataset.counterScriptRan = '1'\n", 'utf8')
    writeConfig('MARKER_A')

    let tmpGone = false
    let junctionIntact = false
    try {
      await unitChecks()
      await buildPreviewChecks(browser)
      await devReloadChecks()
    } finally {
      // 浏览器实例由 runner 的 browser fixture 管理（原 browser.close 平移删除）
      try { fs.unlinkSync(path.join(TMP, 'node_modules')) } catch {}
      try { fs.rmSync(TMP, { recursive: true, force: true }) } catch {}
      tmpGone = !fs.existsSync(TMP)
      junctionIntact = fs.existsSync(path.join(DOCS_DIR, 'node_modules', '@oas-ui', 'theme'))
        && fs.existsSync(path.join(DOCS_DIR, 'node_modules', 'oaspress'))
      console.log(`\n[markdown-features-test] 临时站点清理=${tmpGone}，共享依赖完好=${junctionIntact}`)
    }
    // 原脚本对「TMP 残留 / 共享依赖受损」置退出码非 0，此处由 expect 承接
    expect(tmpGone && junctionIntact, '临时站点已清理且共享依赖完好').toBe(true)
  })
})
