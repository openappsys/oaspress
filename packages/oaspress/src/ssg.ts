/**
 * 静态站点构建：扫描 markdown → 渲染页面 → Vite 产出客户端资源 → 套 layout 写 dist。
 * 多语言：contentDir 顶层文件属 root locale，`<locale>/**` 目录属对应 locale
 * （`en/index.md` → `/en`、`en/guide/authoring.md` → `/en/guide/authoring`）。
 */

import { brotliCompressSync, gzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import { readdir, readFile, mkdir, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import {
  extractInlineModuleScripts,
  inlineKeyFor,
  inlineScriptPlaceholder,
  inlineVirtualId,
  createInlineScriptsPlugin,
  type ExtractedInlineScript,
} from './page-inline-scripts.js'
import path from 'node:path'
import { build } from 'vite'
import { collectLanguages, createHighlighterFor, MarkdownPipeline, parseFrontmatter, renderCustomHtmlPage } from './markdown.js'
import { buildPager, relPrefix, renderLayout, type LayoutInput, type PageAssets } from './layout.js'
import { localeForRoute, localeLink, resolveLocales, uiStrings, effectiveSidebar, effectiveUiStrings, type ResolvedLocale } from './i18n.js'
import {
  assertUniqueRoutes,
  blogDateOrderedPager,
  blogSyntheticLayoutFields,
  buildBlogIndex,
  buildBlogListBody,
  buildBlogTagBody,
  buildRssFeed,
  localePrefix,
  normalizeTags,
  parsePostDate,
  plainExcerpt,
  type BlogIndex,
  type BlogPostMeta,
} from './blog.js'
import { withBase } from './base.js'
import { buildSearchIndex } from './search-index.js'
import { createClientPlugin, CLIENT_VIRTUAL_ID, userClientEntryPath } from './client-plugin.js'
import { collectPluginClientScripts, collectPluginHead, collectPluginPageHead, copyPluginPublicAssets } from './plugins.js'
import { resolvePageMetaExtras } from './page-meta.js'
import { collectDeadLinks } from './dead-links.js'
import { findScriptSrcMatches, rewriteScriptSrc } from './page-scripts.js'
import { runBuildEndHooks, runTransformHeadHooks, runTransformHtmlHooks } from './plugins.js'
import {
  buildVersionConfigView,
  computeVersionSwitchLinks,
  filterMainContentFiles,
  findMainVersionRouteConflicts,
  localVersionPrefixes,
  resolveLocalVersions,
  versionFileRoute,
} from './versions.js'
import {
  buildLlmsFullTxt,
  buildLlmsTxt,
  buildRobotsTxt,
  buildSitemapXml,
  normalizeSiteUrl,
  type LlmsLocaleSection,
} from './seo.js'
import type { DocsConfig, HeadTag, RenderedPage, ResolvedDocsConfig } from './types.js'

export interface SitePaths {
  contentDir: string
  outDir: string
}

/** 解析内容目录与输出目录（相对配置文件目录）。 */
export function resolvePaths(config: DocsConfig, configDir: string): SitePaths {
  return {
    contentDir: path.resolve(configDir, config.contentDir ?? '.'),
    outDir: path.resolve(configDir, config.outDir ?? 'dist'),
  }
}

/**
 * flatHtml 扁平产物路径推导（`flatHtml` 开启时 writePage 双写用；导出供单测
 * 直接验证）：开启且路由非根时返回 `<outDir>/<route>.html` 绝对路径；根路由
 * `/` 的产物本就是 `index.html`（扁平形态）不重复写 → null；开关关闭（缺省
 * / `false`）恒返回 null——产物布局与历史版本一字不变。404 页不走本函数
 * （其产物 `404.html` 天然扁平，在 buildSite 里单独直写）。
 */
export function flatHtmlArtifactFor(config: DocsConfig, route: string, outDir: string): string | null {
  if (config.flatHtml !== true || route === '/') return null
  return path.join(outDir, `${route.replace(/^\/+/, '')}.html`)
}

// public 是 Vite 静态资源目录约定（原样进产物，不参与页面扫描，
// 其中的 .md / .html 也不会被当成内容页）。另跳过点目录与 `_` 前缀目录——
// 与静态站生成器通行的「非内容区」约定一致：站点内的
// 内部草稿 / 流程文档放 `_` 前缀目录（如 docs/_internals）即可不进页面 /
// sitemap / llms / 搜索全链
const SKIP_DIR_NAMES = new Set(['node_modules', '.git', 'dist', 'public'])

/** 递归收集内容目录下全部内容文件：.md（markdown 页）与 .html（自定义页）。 */
async function walkContent(dir: string, acc: string[]): Promise<void> {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP_DIR_NAMES.has(entry.name)) continue
      if (entry.name.startsWith('_') || entry.name.startsWith('.')) continue
      await walkContent(path.join(dir, entry.name), acc)
    } else if (entry.isFile() && (entry.name.endsWith('.md') || entry.name.endsWith('.html'))) {
      acc.push(path.join(dir, entry.name))
    }
  }
}

/** 递归收集内容目录下全部内容文件（.md / .html）。 */
export async function scanContentFiles(contentDir: string): Promise<string[]> {
  const files: string[] = []
  await walkContent(contentDir, files)
  return files.sort()
}

/**
 * 内容文件路径 → 路由。所有目录末尾的 `index` 段一律归一为目录式路由
 * （与 resolveRouteFile 的解析方向一致，前后对称）：
 * - `index.md` → `/`；`components/index.md` → `/components`；`components/index.html` → `/components`；
 * - `en/index.md` → `/en`；`en/components/index.md` → `/en/components`；
 * - 非 index 文件原样映射：`guide/authoring.md` → `/guide/authoring`；custom.html 同理。
 *
 * localeDirKeys 参数保留在签名里以兼容既有调用方，归一规则对全部目录统一适用，
 * 不再区分 locale 目录。
 */
export function routeFromPath(
  contentDir: string,
  file: string,
  _localeDirKeys: readonly string[] = [],
): string {
  const rel = path.relative(contentDir, file).replace(/\\/g, '/')
  const withoutExt = rel.replace(/\.(md|html)$/, '')
  const segs = withoutExt.split('/')
  if (segs[segs.length - 1] === 'index') segs.pop()
  return segs.length === 0 ? '/' : `/${segs.join('/')}`
}

/** 页面路由清单按 locale key 分组（多语言语言切换与 hreflang 依赖）。 */
export function groupRoutesByLocale(
  routes: string[],
  localeDirKeys: readonly string[],
): Record<string, string[]> {
  const map: Record<string, string[]> = {}
  for (const route of routes) {
    const first = route.split('/').filter(Boolean)[0] ?? ''
    const key = first !== '' && localeDirKeys.includes(first) ? first : 'root'
    ;(map[key] ??= []).push(route)
  }
  return map
}

/**
 * blog 文章 meta 收集（build / serve / dev 三态共用一份实现，永不漂移）：
 * blog 配置开启时，contentDir 下 `<dir>/` 与 `<locale>/<dir>/` 内的 .md 视为文章——
 * date 必填校验（缺失 / 非法抛错，含文件路径）、tags 归一去重、slug 推导
 * （frontmatter slug 覆写 > 文件名）、description 回退正文首段纯文本；
 * draft 仅标记不门控（门控由调用方按部署形态决定：build / serve 排除，dev 渲染）。
 * 未配置 blog → undefined（该目录按普通页面处理，行为与历史版本一致）。
 */
export function collectBlogPostMeta(options: {
  config: ResolvedDocsConfig
  contentDir: string
  localeDirKeys: readonly string[]
  file: string
  route: string
  localeKey: string
  source: string
}): BlogPostMeta | undefined {
  const { config, contentDir, localeDirKeys, file, route, localeKey, source } = options
  const blog = config.blog
  if (blog === undefined) return undefined
  const rel = path.relative(contentDir, file).replace(/\\/g, '/')
  const segs = rel.split('/')
  const inBlogDir =
    segs[0] === blog.dir ||
    (segs.length >= 2 && segs[0] !== undefined && localeDirKeys.includes(segs[0]) && segs[1] === blog.dir)
  if (!inBlogDir) return undefined
  const { data, body } = parseFrontmatter(source)
  const slugOverride =
    typeof data.slug === 'string' && data.slug.trim() !== '' ? data.slug.trim() : undefined
  // 路由安全：slug 只允许单段（无路径 / URL / Windows 分隔符与控制字符，非 . / ..）——
  // 防止经 slug 把产物写出 blog 目录或产出不可寻址 / 语义漂移的路由
  if (
    slugOverride !== undefined &&
    (!/^[^/\\?#%:*"<>|\x00-\x1f]+$/.test(slugOverride) || slugOverride === '.' || slugOverride === '..')
  ) {
    throw new Error(
      `${rel}: frontmatter slug 非法（只允许单一 Unicode 路由段；/ \\ ? # % : * " < > | 与控制字符不允许，收到：${slugOverride}）`,
    )
  }
  const slug = slugOverride ?? path.basename(file, '.md')
  const title =
    typeof data.title === 'string' && data.title.trim() !== ''
      ? data.title
      : (body.match(/^#\s+(.+)$/m)?.[1] ?? slug)
  // slug 覆写折算进路由：整段覆写为 `<locale前缀>/<dir>/<slug>`（扁平落在目录根，
  // 通行静态站语义）；未覆写时沿用文件路径推导的 route
  const blogBase = `${localeKey === 'root' ? '' : `/${localeKey}`}/${blog.dir}`
  const finalRoute = slugOverride !== undefined ? `${blogBase}/${slugOverride}` : route
  return {
    route: finalRoute,
    locale: localeKey,
    slug,
    source: rel,
    title,
    date: parsePostDate(data.date, rel),
    tags: data.tags === undefined ? [] : normalizeTags(data.tags, rel),
    description:
      typeof data.description === 'string' && data.description.trim() !== ''
        ? data.description.trim()
        : plainExcerpt(body),
    draft: data.draft === true,
  }
}

interface ManifestEntry {
  file: string
  src?: string
  css?: string[]
  isEntry?: boolean
  name?: string
  imports?: string[]
  dynamicImports?: string[]
}

/**
 * 内置 500 兜底页：零外部依赖的自包含 HTML（渲染管线故障时资产与布局不可信，
 * 页面必须不依赖任何 /assets/* 产物即可呈现），跟随系统明暗偏好。
 * 站点可在 contentDir 根提供 `500.md` 覆写（渲染核预渲染，本页为缺省回退）。
 */
export const INTERNAL_ERROR_HTML = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>500 · 服务暂时不可用</title>
<style>
:root { color-scheme: light dark }
body { margin: 0; min-height: 100vh; display: grid; place-items: center; font-family: system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, "PingFang SC", "Microsoft YaHei", sans-serif; background: #fff; color: #1a1a1a }
main { text-align: center; padding: 2rem }
.code { margin: 0; font-size: clamp(4rem, 16vw, 7rem); font-weight: 700; letter-spacing: .08em; color: #9ca3af }
h1 { margin: .5rem 0 1rem; font-size: 1.25rem }
p { margin: 0; color: #6b7280 }
@media (prefers-color-scheme: dark) { body { background: #111318; color: #e5e7eb } }
</style>
</head>
<body>
<main>
<p class="code">500</p>
<h1>服务暂时不可用</h1>
<p>服务器遇到内部错误，请稍后重试。</p>
</main>
</body>
</html>
`

/** 读取 Vite manifest 并移除内部目录。 */
async function consumeManifest(outDir: string): Promise<Record<string, ManifestEntry>> {
  const manifestPath = path.join(outDir, '.vite', 'manifest.json')
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as Record<string, ManifestEntry>
  await rm(path.join(outDir, '.vite'), { recursive: true, force: true })
  return manifest
}

/** 精确全量入口导入（引号内就是 '@oas-ui/ui' 本体；子路径 '@oas-ui/ui/xxx' 不匹配）。 */
const BARREL_IMPORT_RE = /["']@oas-ui\/ui["']/

/**
 * build 门禁：客户端入口禁止全量导入 '@oas-ui/ui'（会把全部组件打进单文件）。
 * 只允许子路径按需导入（如 import '@oas-ui/ui/basic/button'）。
 * allowBarrelImport 为 true（DocsConfig 显式开启）时跳过门禁——仅适合需要整库注册
 * 全量组件的站点（如组件库自己的文档站），代价是客户端包包含全部组件。
 */
async function assertSubpathImports(
  clientEntry: string,
  allowBarrelImport: boolean = false,
): Promise<void> {
  if (allowBarrelImport) return
  let source: string
  try {
    source = await readFile(clientEntry, 'utf8')
  } catch {
    return // 入口文件缺失交给后续 Vite 构建报错
  }
  if (BARREL_IMPORT_RE.test(source)) {
    throw new Error(
      `客户端入口 ${clientEntry} 包含全量入口导入 '@oas-ui/ui'：` +
        '请改为子路径按需导入（如 import \'@oas-ui/ui/basic/button\'），避免把组件库全部组件打入客户端包' +
        '（确需整库注册时在配置里开启 allowBarrelImport）',
    )
  }
}

/** 页面级模块脚本允许的扩展名（.ts / .mts / .js / .mjs）。 */
const PAGE_SCRIPT_EXT_RE = /\.(?:ts|mts|js|mjs)$/

/** 内联 module script 依赖门禁（与客户端入口同口径：禁 '@oas-ui/ui' 全量导入）。 */
export function assertInlineScriptImports(
  code: string,
  label: string,
  allowBarrelImport: boolean = false,
): void {
  if (allowBarrelImport) return
  if (BARREL_IMPORT_RE.test(code)) {
    throw new Error(
      `${label} 包含全量入口导入 '@oas-ui/ui'：` +
        '请改为子路径按需导入（如 import \'@oas-ui/ui/basic/button\'），避免把组件库全部组件打入客户端包' +
        '（确需整库注册时在配置里开启 allowBarrelImport）',
    )
  }
}

/** 判断 src 是否为「内容根绝对路径」（/ 开头且非协议相对）。 */
function isContentAbsoluteSrc(src: string): boolean {
  return src.startsWith('/') && !src.startsWith('//')
}

/**
 * 收集页面级模块脚本：扫描所有页面 bodyHtml 里的 `<script src="/...">`，
 * src 为内容根绝对路径、扩展名合法且文件真实存在于 contentDir 下才收录；
 * 未收录的绝对 src 原样保留（交给作者 / 浏览器报错）。
 *
 * 返回：
 * - bySrc：src（如 `/assets/scripts/counter.ts`）→ contentDir 内文件绝对路径（去重）
 * - perPage：每个页面引用到的 src 清单（与页面一一对应，供构建后按页改写）
 */
async function collectPageScripts(
  pages: Array<{ route: string; rendered: RenderedPage }>,
  contentDir: string,
): Promise<{
  bySrc: Map<string, string>
  perPage: Map<string, Array<{ src: string; file: string }>>
}> {
  const bySrc = new Map<string, string>()
  const perPage = new Map<string, Array<{ src: string; file: string }>>()
  /** 探测失败（不存在 / 非法路径）的 src：原样保留，不重复探测 */
  const missed = new Set<string>()

  const resolveScript = async (src: string): Promise<string | null> => {
    const cached = bySrc.get(src)
    if (cached !== undefined) return cached
    if (missed.has(src)) return null
    const file = path.resolve(contentDir, `.${src}`)
    // 防目录穿越：解析结果必须落在 contentDir 内
    const rel = path.relative(contentDir, file)
    if (rel.startsWith('..') || path.isAbsolute(rel)) {
      missed.add(src)
      return null
    }
    const found = await stat(file)
      .then((s) => (s.isFile() ? file : null))
      .catch(() => null)
    if (found === null) {
      missed.add(src)
      return null
    }
    bySrc.set(src, found)
    return found
  }

  for (const page of pages) {
    const used: Array<{ src: string; file: string }> = []
    // 标签边界感知扫描：只认真实 script 开标签（跳过注释区间；展示文本已被转义，天然不匹配）
    for (const match of findScriptSrcMatches(page.rendered.bodyHtml)) {
      const src = match.src
      if (!isContentAbsoluteSrc(src) || !PAGE_SCRIPT_EXT_RE.test(src)) continue
      const file = await resolveScript(src)
      if (file !== null && !used.some((item) => item.src === src)) {
        used.push({ src, file })
      }
    }
    if (used.length > 0) perPage.set(page.route, used)
  }

  return { bySrc, perPage }
}

/** 从 manifest 找页面脚本入口：先按键（相对内容根路径）查，再按 src 字段兜底。 */
function findManifestEntry(
  manifest: Record<string, ManifestEntry>,
  relPath: string,
): ManifestEntry | undefined {
  return manifest[relPath] ?? Object.values(manifest).find((entry) => entry.src === relPath)
}

/**
 * 从 manifest 定位客户端入口 entry。实测 Vite 8.4.5（rolldown）对虚拟模块入口
 * 的 manifest：key 是 root 相对形态 `"../virtual:oaspress-client"`（虚拟 id 被
 * 当作相对路径相对化），entry 字段 isEntry=true、name=input key（"client"）、
 * src=同 key、css 为该入口全部 CSS 数组。因此按实测顺序兜底：
 * ① input key 'client'（防未来版本回到以 input key 为键）；
 * ② isEntry 且 name==='client' 或 src 匹配虚拟模块 id（实测命中的稳定路径）；
 * ③ 旧版布局键 'assets/client.ts'（历史站点产物兼容路径，防御性保留）。
 */
function findClientManifestEntry(
  manifest: Record<string, ManifestEntry>,
): ManifestEntry | undefined {
  return (
    manifest['client'] ??
    Object.values(manifest).find(
      (entry) =>
        entry.isEntry === true &&
        (entry.name === 'client' || entry.src === CLIENT_VIRTUAL_ID),
    ) ??
    manifest['assets/client.ts']
  )
}

/** 文本产物预压缩旁车（.gz / .br）：静态分发按 Accept-Encoding 协商。 */
export async function precompressStaging(dir: string): Promise<void> {
  const COMPRESSIBLE = new Set(['.html', '.js', '.css', '.json', '.svg', '.txt', '.xml', '.md'])
  const walk = async (current: string): Promise<void> => {
    for (const entry of await readdir(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name)
      if (entry.isDirectory()) {
        await walk(full)
        continue
      }
      if (!COMPRESSIBLE.has(path.extname(entry.name).toLowerCase())) continue
      const content = await readFile(full)
      await writeFile(`${full}.gz`, gzipSync(content))
      await writeFile(`${full}.br`, brotliCompressSync(content))
    }
  }
  await walk(dir)
}

/** 静态构建结果（build 驱动返回值）。 */
export interface BuildSiteResult {
  /** 构建输出目录绝对路径。 */
  outDir: string
  /** 构建的页面数（不含 404）。 */
  pageCount: number
  /** 首屏静态依赖图全部 JS 产物路径（相对 outDir 的正斜杠路径，含入口与 manifest imports 递归依赖）。 */
  clientJs: string[]
  /** 客户端入口关联的全部样式产物路径（相对 outDir 的正斜杠路径，按级联顺序）。 */
  clientCss: string[]
  /**
   * 构建末尾默认执行内部死链检查（扫描渲染产物 `<a href>` 的页面路由 / 静态文件 /
   * 页内锚点；发现死链直接抛错中止构建）。`ignoreDeadLinks` 可配置完全跳过或按
   * 模式豁免；跳过时本检查不产生任何输出。
   */
}

/**
 * 站点渲染器：**单渲染核、双驱动**——一套内容管线 + static / 按需两个 driver
 * 的统一形态（同型架构：内容管线与分发驱动解耦，build 与 serve 永不漂移）。`buildSite`（build：全量遍历写盘）与
 * `startServeServer`（serve：按请求实时渲染）共用本渲染核，永不漂移。
 *
 * 初始化 = 内容扫描 / versions / locales / Markdown 管线 / 高亮器 / 逐页内存渲染
 * + 页面脚本收集；`buildAssets` 做一次 Vite 资产构建与按页脚本 src 改写；
 * `renderRoute` / `render404` 按请求产出完整 HTML（含插件 head / html 钩子，
 * 每次调用新鲜渲染——serve 按需 SSR 的核心入口，同时进公共 API 供宿主自建
 * Node 服务）；`writeStaticArtifacts` 落盘静态产物形态（页面 / 404 / sitemap /
 * robots / llms / 镜像）。死链检查与 `plugins.buildEnd` 是 build 驱动专属门禁。
 */
/** 文本产物预压缩旁车（.gz / .br）：静态分发按 Accept-Encoding 协商。 */

export interface SiteRenderer {
  /** 主站 + 本地版本页的全部路由（不含 404）。 */
  routes(): readonly string[]
  /**
   * 按请求渲染单页完整 HTML：未路由 → 404 页（status 404）。
   * 路由匹配顺序：先精确匹配（覆盖 `foo.html` 这类真实路由），
   * 再做归一（trailing slash / index.html / .html alias）。
   */
  renderRoute(pathname: string): Promise<{ status: number; html: string }>
  /** 404 页完整 HTML。 */
  render404(): Promise<string>
  /** 500 页完整 HTML：站点 contentDir 根 `500.md` 存在则管线预渲染，缺省内置自包含页。 */
  render500(): Promise<string>
  /** 一次 Vite 资产构建 + manifest 映射 + 按页脚本 src 改写 + 插件资产拷贝。
   *  渲染核为 one-shot：重复 / 并发调用直接抛错（重刷新请新建渲染器实例）。 */
  buildAssets(): Promise<void>
  /** 静态产物落盘：逐页 HTML（含 flatHtml 双写）+ 404 + sitemap / robots / llms / 镜像。 */
  writeStaticArtifacts(): Promise<void>
  /** 路由归一（trailing slash / index.html / .html alias → 路由键；serve 缓存键同源）。 */
  normalizeRoute(pathname: string): string
  /** 静态资源缓存策略：manifest 可确认的 hash 产物 → immutable 长缓存；其余 → no-cache。 */
  cacheControlFor(pathname: string): string
  /** 结构签名（高亮语言集合 + 页面脚本集合）：serve 判断是否需要重建资产。 */
  structuralSignature(): string
  /** 构建页数（不含 404）。 */
  readonly pageCount: number
  /** 首屏静态 JS 产物（相对 outDir 的正斜杠路径；buildAssets 后有效）。 */
  readonly clientJs: readonly string[]
  /** 首屏 CSS 产物（相对 outDir 的正斜杠路径；buildAssets 后有效）。 */
  readonly clientCss: readonly string[]
}

/** 创建站点渲染器（build 与 serve 的共同入口；重内容初始化 + 逐页内存渲染）。 */
export async function createSiteRenderer(options: {
  /** 归一化配置（title 必为字符串，见 normalizeUserConfig 兜底）。 */
  config: ResolvedDocsConfig
  configDir: string
  /**
   * 告警出口（可选）：serve 传入结构化 logger，保证「全行 JSON」采集契约不被
   * 裸 console.warn 纯文本打破；缺省回退 console.warn（build CLI 人读形态）。
   */
  logger?: { warn(message: string): void; info?(message: string, attrs?: Record<string, unknown>): void }
}): Promise<SiteRenderer> {
  const { config, configDir } = options
  const warn = options.logger?.warn ?? ((message: string) => console.warn(message))
  const { contentDir, outDir } = resolvePaths(config, configDir)
  const { locales, localeDirKeys } = resolveLocales(config)

  // 本地版本目录：主内容扫描先剔除版本目录子树（防嵌套版本目录被扫成重复页面），
  // 版本页单独扫描后按 /<prefix>/... 路由构建一次
  const localVersions = resolveLocalVersions(config, configDir)
  const files = filterMainContentFiles(await scanContentFiles(contentDir), config, configDir)
  // 本地版本 prefix 与主内容顶层路由段同名 → 版本页与主内容页写同一 dist 路径
  // 静默互相覆盖：构建期明确报错中止，不静默吞掉（dev 启动同口径检查）
  const conflicts = findMainVersionRouteConflicts(files, contentDir, config)
  if (conflicts.length > 0) {
    throw new Error(
      'versions 本地版本 prefix 与主内容路由段冲突：' + conflicts.join('、') +
        '（这些顶层路径段已被主内容占用，请修改 versions.items 的 prefix 或主内容目录/文件名）',
    )
  }
  const versionFiles: Array<{ version: (typeof localVersions)[number]; files: string[] }> = []
  for (const version of localVersions) {
    versionFiles.push({ version, files: await scanContentFiles(version.dirAbs) })
  }
  // 站点自定义客户端入口（存在才参与门禁与打包语义）；缺省走包内默认入口
  //（虚拟模块引用包内 dist 产物，自身只用子路径导入，天然满足门禁）
  const clientEntry = userClientEntryPath(contentDir)
  if (existsSync(clientEntry)) {
    await assertSubpathImports(clientEntry, config.allowBarrelImport === true)
  }

  // 高亮语言集合只来自 markdown 页（自定义 HTML 页不参与 markdown 管线）；
  // 版本页 markdown 一并收集（版本页同样构建期高亮）
  const mdFiles = files.filter((file) => file.endsWith('.md'))
  const versionMdFiles = versionFiles.flatMap(({ files: vFiles }) =>
    vFiles.filter((file) => file.endsWith('.md')),
  )
  const mdSources = new Map(
    await Promise.all(
      [...mdFiles, ...versionMdFiles].map(async (file) => [file, await readFile(file, 'utf8')] as const),
    ),
  )
  const languageList = Array.from(collectLanguages([...mdSources.values()]))
  const highlighter = await createHighlighterFor(languageList)
  const pipeline = new MarkdownPipeline(highlighter, config)

  const pages: Array<{ route: string; rendered: RenderedPage; env: Record<string, unknown>; versionConfig?: ResolvedDocsConfig }> = []
  const mdSourceByRoute = new Map<string, { source: string; file: string }>()
  // 页面源文件路径（.md 与 .html 都记录）：「编辑此页 / 最后更新」按源文件解析
  const sourceFileByRoute = new Map<string, string>()
  // 插件全站 head：构建期算一次，每页复用（plugins[].head，见 collectPluginHead）
  const pluginHead = collectPluginHead(config.plugins)
  // blog（v0.1.3）posts 收集：build / serve 生产语义排除 draft（dev 渲染，
  // 经 includeDrafts 传入）；collector 三态共用（见模块级 collectBlogPostMeta）。
  const blogPosts: BlogPostMeta[] = []
  /** route → md 内联 module script 抽取结果（构建期打包后回填产物地址；dev 侧自行处理）。 */
  const inlineScriptsByRoute = new Map<string, ExtractedInlineScript[]>()
  /** 站点自定义 500 错误页（contentDir 根 500.md 管线预渲染；写坏 / 不存在 → undefined 回内置页）。 */
  let page500: { rendered: RenderedPage; env: Record<string, unknown> } | undefined
  for (const file of files) {
    const relFile = path.relative(contentDir, file).replace(/\\/g, '/')
    // 根 500.md 是错误页模板：不进常规页面收集（sitemap / llms / pagefind / .md
    // 镜像全链不穿透），但内联 module script 与页面脚本 src 与常规页**同口径**
    // 抽取 / 门禁 / 打包回填（route '/500'）——否则 500.html 直出原始内联脚本
    //（CSP 不兼容、依赖不打包、门禁绕过）；渲染失败不阻断站点——兜底链回内置页
    if (relFile === '500.md') {
      const source500 = mdSources.get(file) ?? ''
      const inline500 = extractInlineModuleScripts(source500)
      const env500: Record<string, unknown> = {}
      try {
        const rendered500 = pipeline.render(inline500.source, '/500', locales[0]!, env500)
        // 注册内联 script（参与门禁 / 打包回填）放在渲染成功之后：坏 500.md 回退
        // 内置页时不留无引用的虚拟入口与门禁副作用（兜底链不递归失败）
        if (inline500.scripts.length > 0) {
          inlineScriptsByRoute.set('/500', inline500.scripts)
        }
        page500 = { rendered: rendered500, env: env500 }
      } catch {
        page500 = undefined
      }
      continue
    }
    const route = routeFromPath(contentDir, file, localeDirKeys)
    const locale = localeForRoute(locales, route)
    sourceFileByRoute.set(route, file)
    if (file.endsWith('.html')) {
      pages.push({
        route,
        rendered: renderCustomHtmlPage(await readFile(file, 'utf8'), route, config, locale),
        // 自定义 HTML 页不经过 markdown 管线：插件 markdownIt 置标不发生，
        // env 为空对象（pageHead 收到空 env，按「无标记」口径决定不注入）
        env: {},
      })
    } else {
      const source = mdSources.get(file) ?? ''
      // blog 文章：draft 生产语义（build / serve）整条排除——页面 / 列表 / feed /
      // sitemap / llms / .md 镜像均不产出（dev 渲染走 dev 自有管线 + 徽标 + noindex）
      const blogMeta = collectBlogPostMeta({
        config,
        contentDir,
        localeDirKeys,
        file,
        route,
        localeKey: locale.key,
        source,
      })
      if (blogMeta !== undefined && blogMeta.draft) continue
      if (blogMeta !== undefined) blogPosts.push(blogMeta)
      // slug 覆写：页面路由整段折算（渲染 / 产物 / 路由表同源），文件推导路由弃用
      const finalRoute = blogMeta?.route ?? route
      if (finalRoute !== route) sourceFileByRoute.delete(route)
      sourceFileByRoute.set(finalRoute, file)
      mdSourceByRoute.set(finalRoute, { source, file })
      // md 内联 module script 抽取（管线前；占位注释过境，构建期打包后回填产物地址）
      const inlineExtraction = extractInlineModuleScripts(source)
      if (inlineExtraction.scripts.length > 0) {
        inlineScriptsByRoute.set(finalRoute, inlineExtraction.scripts)
      }
      // per-page env：贯穿本次渲染（插件 markdownIt 可置标），渲染后
      // 持有给 plugins[].pageHead 按页收集 head
      const env: Record<string, unknown> = {}
      pages.push({ route: finalRoute, rendered: pipeline.render(inlineExtraction.source, finalRoute, locale, env), env })
    }
  }
  // 主站页面清单（llms.txt / llms-full.txt / .md 镜像只聚焦当前主版本内容）
  const mainPages = [...pages]
  // 路由 → 所属版本 prefix（版本页面包屑 / 品牌链接回版本首页用）
  const versionPrefixByRoute = new Map<string, string>()
  // 本地版本页：route = 语言前缀 + 版本前缀 + 版本内路径（如 /v0-1/guide/a、/en/v0-2/x）；
  // 渲染走版本配置视图（侧栏套版本前缀，localeLink 再加语言前缀），
  // markdownHref 不传（版本页不写 .md 镜像，llms 也不收录——避免旧版内容混入主版）
  for (const { version, files: vFiles } of versionFiles) {
    const versionConfig = buildVersionConfigView(config, version.item)
    if (versionConfig === null) continue
    for (const file of vFiles) {
      const route = versionFileRoute(localeDirKeys, version.prefix, version.dirAbs, file)
      const locale = localeForRoute(locales, route)
      sourceFileByRoute.set(route, file)
      versionPrefixByRoute.set(route, version.prefix)
      // 版本页与主站页同口径：markdown 页走管线（env 置标存活），.html 页空 env；
      // md 内联 module script 与主站同抽取（占位回填走同一 buildAssets 管线）
      const env: Record<string, unknown> = {}
      let versionRendered: ReturnType<MarkdownPipeline['render']>
      if (file.endsWith('.html')) {
        versionRendered = renderCustomHtmlPage(await readFile(file, 'utf8'), route, versionConfig, locale)
      } else {
        const versionSource = mdSources.get(file) ?? ''
        const versionInline = extractInlineModuleScripts(versionSource)
        if (versionInline.scripts.length > 0) {
          inlineScriptsByRoute.set(route, versionInline.scripts)
        }
        versionRendered = pipeline.render(versionInline.source, route, locale, env)
      }
      pages.push({ route, rendered: versionRendered, env, versionConfig })
    }
  }
  const localeRoutes = groupRoutesByLocale(
    pages.map((page) => page.route),
    localeDirKeys,
  )
  const pagesByRoute = new Map(pages.map((page) => [page.route, page]))

  // ── blog 合成页索引（列表 / 分页 / 标签）：路由判重 + 与既有页面路由冲突检测 ──
  // 列表与标签页是没有源文件的生成路由（404 同款模式），draft 已在收集层排除、永不进索引。
  const publishedBlogPosts = blogPosts
  let blogIndex: BlogIndex | undefined
  let sortedBlogPosts: BlogPostMeta[] = []
  if (config.blog !== undefined) {
    sortedBlogPosts = [...publishedBlogPosts].sort((a, b) => b.date.getTime() - a.date.getTime())
    assertUniqueRoutes(sortedBlogPosts)
    const index = buildBlogIndex(config, sortedBlogPosts)
    const collisions = [...index.listPages.keys(), ...index.tagPages.keys()].filter((route) =>
      pagesByRoute.has(route),
    )
    if (collisions.length > 0) {
      throw new Error(
        `blog 合成路由与既有页面路由冲突：${collisions.join('、')}（请移除 ${config.blog.dir}/ 目录下的同名页面，或调整 blog.dir / postsPerPage 配置）`,
      )
    }
    blogIndex = index
  }
  /** route → 文章 meta（含 dev 草稿；文章页 meta 块 / 日期序上下页用）。 */
  const blogPostByRoute = new Map(blogPosts.map((post) => [post.route, post]))

  // feed autodiscovery（blog + rss + siteUrl 齐备时）：有 posts 的 locale →
  // 该 locale 全部页面 head 注入 <link rel="alternate" type="application/rss+xml">
  const feedHrefByLocale = new Map<string, string>()
  if (blogIndex !== undefined && config.blog?.rss === true && typeof config.siteUrl === 'string') {
    // base 归一形态带尾斜杠（/oaspress/）——去尾斜杠再拼，防双斜杠
    const origin = normalizeSiteUrl(config.siteUrl) + (config.base ?? '').replace(/\/+$/, '')
    for (const listPage of blogIndex.listPages.values()) {
      if (!feedHrefByLocale.has(listPage.locale)) {
        feedHrefByLocale.set(listPage.locale, `${origin}${localePrefix(listPage.locale)}/rss.xml`)
      }
    }
  }
  const feedLinkHead = (route: string): HeadTag[] => {
    const locale = localeForRoute(locales, route)
    const href = feedHrefByLocale.get(locale.key)
    if (href === undefined) return []
    return [['link', { rel: 'alternate', type: 'application/rss+xml', title: locale.title ?? config.title, href }]]
  }

  // 页面级模块脚本：所有页面渲染完成后收集（内容根绝对路径 src 且文件存在），
  // 与客户端入口同样过全量导入门禁，再作为并列入口参与打包。
  // 500 错误页（存在时）同口径参与收集——其 <script src> 一并改写打包。
  const pageScripts = await collectPageScripts(
    page500 !== undefined ? [...pages, { route: '/500', rendered: page500.rendered }] : pages,
    contentDir,
  )
  for (const file of pageScripts.bySrc.values()) {
    await assertSubpathImports(file, config.allowBarrelImport === true)
  }

  // 资产构建状态：manifest / 客户端入口产物 / 按页脚本 css —— buildAssets 后有效，
  // renderRoute（serve 按需渲染）与 writeStaticArtifacts（build 落盘）共用。
  // one-shot 门禁：渲染核渲染态（bodyHtml 已按 hash 改写）随 buildAssets 一次性固化，
  // 重复 / 并发调用会静默提供旧引用——直接抛错显式化（serve 重刷新请新建实例）。
  let assetsBuilt = false
  let entry: ManifestEntry | undefined
  /** manifest 可确认的带 hash 产物（/assets/<file>）：仅这些允许 immutable 长缓存。 */
  const immutableUrls = new Set<string>()
  const clientJsFiles = new Set<string>()
  const clientCssFiles: string[] = []
  const pageScriptCssByRoute = new Map<string, string[]>()
  /** 客户端入口产物取用（buildAssets 前调用即抛错——状态显式化）。 */
  const clientEntryOf = (): ManifestEntry => {
    if (entry === undefined) throw new Error('客户端资产尚未构建（先运行 buildAssets）')
    return entry
  }
  // ── 资产构建：一次 Vite 构建（客户端入口 + 页面级模块脚本 + 插件客户端脚本）
  //    + 插件 public 资产拷贝 + manifest 映射与按页脚本 src 改写 ──
  const buildAssets = async (): Promise<void> => {
    if (assetsBuilt) throw new Error('buildAssets 只能运行一次（内容刷新请创建新的渲染器实例）')
    assetsBuilt = true
  const scriptInputs: Record<string, string> = { client: CLIENT_VIRTUAL_ID }
  let pageScriptIndex = 0
  /** 页面脚本文件 → Vite input 名：manifest 查找的稳定身份（与客户端入口同策略——
   *  Windows 短路径环境下 rolldown 会把 manifest 键写成路径混杂形态，按键/src
   *  匹配会失败；input 名是构造期确定、跨环境恒等） */
  const pageInputNameByFile = new Map<string, string>()
  for (const file of pageScripts.bySrc.values()) {
    const inputName = `pageScript${pageScriptIndex++}`
    scriptInputs[inputName] = file
    pageInputNameByFile.set(file, inputName)
  }
  // md 内联 module script：依赖门禁（禁 '@oas-ui/ui' 全量导入，口径同页面脚本）
  // + 注册 Vite 虚拟模块入口（load 取自 registry，dev/build 共用插件工厂）
  const inlineCodeByKey = new Map<string, string>()
  /** route → script.index → Vite input 名（manifest 键）。 */
  const inlineInputByRouteIndex = new Map<string, Map<number, string>>()
  let inlineSeq = 0
  for (const [route, scripts] of inlineScriptsByRoute) {
    for (const script of scripts) {
      assertInlineScriptImports(script.code, `页面 ${route} 的内联 module script`, config.allowBarrelImport === true)
      const inputName = `inlineScript${inlineSeq}`
      const key = inlineVirtualId(inlineKeyFor(route, script.index))
      scriptInputs[inputName] = key
      inlineCodeByKey.set(key, script.code)
      const byIndex = inlineInputByRouteIndex.get(route) ?? new Map<number, string>()
      byIndex.set(script.index, inputName)
      inlineInputByRouteIndex.set(route, byIndex)
      inlineSeq += 1
    }
  }
  // Vite 构建静默：oaspress 自管配置（configFile: false 不加载内容根下的任何
  // vite.config），不向 stdout 打构建过程文本——serve --log-format json 的
  // 「全行 JSON」采集契约要求运行期零非 JSON 输出（每次启动 / 内容刷新都会
  // 触发一次全量构建，否则 chunk 清单等 ~40 行纯文本反复污染日志流）。
  // 构建信息由注入 logger 以结构化单行输出（缺省静默丢弃）。
  const buildStarted = Date.now()
  await build({
    root: contentDir,
    base: './',
    appType: 'custom',
    configFile: false,
    logLevel: 'silent',
    // 插件客户端脚本并入虚拟入口（dev 同口径；跨插件已保序去重）
    plugins: [
      createClientPlugin({ contentDir, clientScripts: collectPluginClientScripts(config.plugins) }),
      createInlineScriptsPlugin(inlineCodeByKey),
    ],
    build: {
      outDir,
      emptyOutDir: true,
      manifest: true,
      rolldownOptions: {
        input: scriptInputs,
      },
    },
  })
  options.logger?.info?.('资产构建完成', {
    durationMs: Date.now() - buildStarted,
    entries: Object.keys(scriptInputs).length,
  })
  // 插件静态资产拷贝：Vite build（含 public/ 拷贝）之后整目录拷到同一产物根
  // （emptyOutDir 清空与 public 拷贝都发生在 build 内部，此刻落盘安全）；
  // 目标文件冲突抛错不静默覆盖。放在死链检查之前，页面引用的插件资产
  // 不会被误报为死链
  await copyPluginPublicAssets(config.plugins, configDir, outDir)

  const manifest = await consumeManifest(outDir)
  entry = findClientManifestEntry(manifest)
  if (!entry) {
    throw new Error('构建产物缺少客户端入口（manifest 未找到 client 入口）')
  }
  // immutable 白名单：仅 manifest 中落在 assets/ 下的 hash 产物允许长缓存；
  // public/assets/* 与插件拷贝的同名固定文件绝不进白名单（内容变更不得被
  // 浏览器一年缓存卡住）
  for (const item of Object.values(manifest)) {
    if (item.file.startsWith('assets/')) immutableUrls.add(`/${item.file}`)
  }
  // 首屏静态依赖图（沿 manifest imports 递归，排除 dynamicImports 懒加载分包）：
  // 供构建方 / 性能预算门禁精确统计首屏阻断 JS 与 CSS 产物文件
  const visitStaticEntry = (key: string): void => {
    const item = manifest[key]
    if (!item || clientJsFiles.has(item.file)) return
    clientJsFiles.add(item.file)
    for (const css of item.css ?? []) {
      if (!clientCssFiles.includes(css)) clientCssFiles.push(css)
    }
    for (const depKey of item.imports ?? []) visitStaticEntry(depKey)
  }
  const clientEntryKey = Object.keys(manifest).find((k) => manifest[k] === entry)
  if (clientEntryKey) visitStaticEntry(clientEntryKey)
  else for (const css of entry.css ?? []) if (!clientCssFiles.includes(css)) clientCssFiles.push(css)

  // 页面脚本产物：文件绝对路径 → manifest 条目（file 为站点根相对产物路径）。
  // 查找身份以 input 名为准（见 pageInputNameByFile）；relPath 归一化仅作键形态兜底
  const scriptManifestByFile = new Map<string, ManifestEntry>()
  let contentDirReal: string | undefined
  for (const [route, used] of pageScripts.perPage) {
    const css: string[] = []
    for (const { file } of used) {
      let item = scriptManifestByFile.get(file)
      if (!item) {
        // 查找顺序：input 名（isEntry + name，跨路径形态恒等）→ 键形态 → src 兜底
        const inputName = pageInputNameByFile.get(file)
        const byName =
          inputName === undefined
            ? undefined
            : (manifest[inputName] ??
              Object.values(manifest).find((entry) => entry.isEntry === true && entry.name === inputName))
        let relPath: string
        try {
          contentDirReal ??= await realpath(contentDir)
          relPath = path.relative(contentDirReal, await realpath(file)).replace(/\\/g, '/')
        } catch {
          relPath = path.relative(contentDir, file).replace(/\\/g, '/')
        }
        const found = byName ?? findManifestEntry(manifest, relPath)
        if (!found) {
          throw new Error(`构建产物缺少页面脚本入口（manifest 未找到 ${relPath}）`)
        }
        item = found
        scriptManifestByFile.set(file, item)
      }
      css.push(...(item.css ?? []))
    }
    pageScriptCssByRoute.set(route, css)
  }
  // 内联 module script 产物：manifest 按 input 名直查；CSS 并入该页样式槽
  const inlineManifestByInput = new Map<string, ManifestEntry>()
  for (const [route, byIndex] of inlineInputByRouteIndex) {
    const css = [...(pageScriptCssByRoute.get(route) ?? [])]
    for (const inputName of byIndex.values()) {
      const item = manifest[inputName] ??
        Object.values(manifest).find((entry) => entry.isEntry === true && entry.name === inputName)
      if (!item) {
        throw new Error(`构建产物缺少内联 module script 入口（manifest 未找到 ${inputName}）`)
      }
      inlineManifestByInput.set(inputName, item)
      css.push(...(item.css ?? []))
    }
    pageScriptCssByRoute.set(route, [...new Set(css)])
  }

  // 按页改写 bodyHtml 里的页面脚本 src 为构建产物路径（配置 base 时为带前缀的
  // 根绝对地址，否则页面相对，与客户端脚本同策略）；
  // 标签边界感知：只改写真实 script 开标签内 src 值恰为收集 src 的出现（保留原引号
  // 样式），注释与展示文本（转义过的写法）不动，未收录的绝对 src 原样保留。
  // 500 错误页（存在时）同管线改写（route '/500'）。
  for (const page of [
    ...pages,
    ...(page500 !== undefined ? [{ route: '/500', rendered: page500.rendered }] : []),
  ]) {
    // 500.html 落盘在产物根（与 index.html 同级）：资源相对深度按根路由算
    //（与 render500Html 的 assetUrl500 同口径），不用 '/500' 的 '../' 深度——
    // 同页脚本 / 客户端脚本基准一致，任意深度 error_page 托管下都稳定解析
    const rel = relPrefix(page.route === '/500' ? '/' : page.route)
    const scriptUrl = (file: string): string =>
      config.base !== undefined ? withBase(config.base, `/${file}`) : rel + file
    const used = pageScripts.perPage.get(page.route)
    if (used !== undefined) {
      for (const { src, file } of used) {
        const item = scriptManifestByFile.get(file)!
        page.rendered.bodyHtml = rewriteScriptSrc(
          page.rendered.bodyHtml,
          src,
          scriptUrl(item.file),
        )
      }
    }
    // 内联 module script 占位回填为外链产物（CSP 友好；SPA 重执行由 reviveScripts 承载）
    const inlineByIndex = inlineInputByRouteIndex.get(page.route)
    if (inlineByIndex !== undefined) {
      for (const [scriptIndex, inputName] of inlineByIndex) {
        const item = inlineManifestByInput.get(inputName)!
        const url = config.base !== undefined ? withBase(config.base, `/${item.file}`) : rel + item.file
        page.rendered.bodyHtml = page.rendered.bodyHtml
          .split(inlineScriptPlaceholder(scriptIndex))
          .join(`<script type="module" src="${url}"></script>`)
      }
    }
  }
  }

  // 路由归一（serve 缓存键与 renderRoute 匹配同源）：
  const normalizeRoutePath = (pathname: string): string => {
    let route = pathname
    if (route.endsWith('/index.html')) route = route.slice(0, -'index.html'.length)
    else if (route.endsWith('.html')) route = route.slice(0, -'.html'.length)
    if (route.length > 1 && route.endsWith('/')) route = route.slice(0, -1)
    if (route === '') route = '/'
    return route
  }

  // 每页套 layout 写 HTML（资源用页面深度对应的相对路径）
  // 版本切换下拉菜单项按当前路由逐页计算（目标 URL 回退链保证全部真实路由），
  // 按 route 缓存避免重复计算
  const allRoutes = new Set(pages.map((page) => page.route))
  const versionDropdownEnabled = (config.versions?.items.length ?? 0) > 0
  const dropdownCache = new Map<string, NonNullable<LayoutInput['versionDropdown']>>()
  const versionDropdownFor = (route: string): NonNullable<LayoutInput['versionDropdown']> | undefined => {
    if (!versionDropdownEnabled) return undefined
    const cached = dropdownCache.get(route)
    if (cached !== undefined) return cached
    const items = computeVersionSwitchLinks(config, route, allRoutes)
    // 宿主 value = 当前路由所属版本那项的 value（路由本身就是那一项的目标集合），
    // 与客户端 syncVersionDropdown 归属判定同口径
    const current = items.find((entry) => entry.value === route)?.value ?? items[0]?.value ?? '/'
    const data: NonNullable<LayoutInput['versionDropdown']> = {
      items,
      current,
      prefixes: localVersionPrefixes(config),
      locales: [...localeDirKeys],
    }
    dropdownCache.set(route, data)
    return data
  }
  const renderPageHtml = async (page: { route: string; rendered: RenderedPage; env: Record<string, unknown>; versionConfig?: ResolvedDocsConfig }): Promise<string> => {
    const clientEntry = clientEntryOf()
    const rel = relPrefix(page.route)
    const locale = localeForRoute(locales, page.route)
    const pageConfig = page.versionConfig ?? config
    // 产物 URL：子路径部署时输出带 base 的根绝对地址（/oaspress/assets/x.js），
    // 未配置 base 保持页面相对形态（rel + file，历史行为一字不变）
    const assetUrl = (file: string): string =>
      config.base !== undefined ? withBase(config.base, `/${file}`) : rel + file
    // 页面脚本抽取的 css 并入该页样式（与客户端 css 去重）
    const pageStyles = [...new Set([...(clientEntry.css ?? []), ...(pageScriptCssByRoute.get(page.route) ?? [])])]
    const assets: PageAssets = {
      scripts: [assetUrl(clientEntry.file)],
      styles: pageStyles.map((css) => assetUrl(css)),
    }
    const mdFile = mdSourceByRoute.get(page.route)?.file
    // blog 文章页：meta 块（标题 h1 / 日期 / 标签 / 草稿徽标）+ 日期序上下页（共享实现）
    const blogMeta = blogPostByRoute.get(page.route)
    const tagBase = `${locale.prefix === '' ? '' : locale.prefix}/${config.blog?.dir ?? 'posts'}`
    const pager =
      blogMeta === undefined
        ? buildPager(effectiveSidebar(locale, pageConfig), page.route)
        : blogDateOrderedPager(blogMeta, sortedBlogPosts)
    // 版本页面包屑 / 品牌链接指向版本首页（该路由真实存在才覆写，防死链）
    let homeHrefOverride: string | undefined
    const hitPrefix = versionPrefixByRoute.get(page.route)
    if (hitPrefix !== undefined) {
      const homeCandidate = `${locale.prefix === '' ? '' : locale.prefix}/${hitPrefix}`
      if (allRoutes.has(homeCandidate)) homeHrefOverride = homeCandidate
    }
    // 插件钩子（transformHead → renderLayout 注入 head → transformHtml）：
    // transformHtml 发生在写文件与死链检查之前，插件注入的内部 <a> 链接
    // 同样被默认死链检查覆盖
    const pluginCtx = { config, configDir, route: page.route }
    const extraHead = await runTransformHeadHooks(config.plugins, pluginCtx)
    const html = await runTransformHtmlHooks(
      renderLayout({
        ...page.rendered,
        config: pageConfig,
        assets,
        pager,
        blogPost:
          blogMeta === undefined
            ? undefined
            : { date: blogMeta.date, tags: blogMeta.tags, tagBase, draft: blogMeta.draft },
        noindex: blogMeta?.draft === true,
        localeRoutes,
        // markdown 镜像 href 按真实源文件路径给出（如 /components → components/index.md），
        // 保证 head alternate 与实际落盘的镜像文件一致；版本页不在 mdSourceByRoute
        // （不写镜像、不进 llms），markdownHref 自然为 undefined
        markdownHref: mdFile ? `/${path.relative(contentDir, mdFile).replace(/\\/g, '/')}` : undefined,
        // 索引在本函数末尾随构建产出：入口地址交给客户端动态加载
        searchReady: config.search !== false,
        // 编辑此页 / 最后更新（按源文件解析；404 页不传）
        pageMeta: resolvePageMetaExtras(config, configDir, sourceFileByRoute.get(page.route)),
        // 插件 head：全站（构建期算一次）+ 按需（该页 env 置标收集）
        pluginHead,
        pluginPageHead: collectPluginPageHead(config.plugins, page.env),
        extraHead: [...feedLinkHead(page.route), ...extraHead],
        homeHrefOverride,
        versionDropdown: versionDropdownFor(page.route),
      }),
      config.plugins,
      pluginCtx,
    )
    return html
  }

  const render404Html = async (): Promise<string> => {
    const clientEntry = clientEntryOf()
    // 404：挂在站点根（任意深度未知路由都能用根相对资源），
    // 不在 sidebar 中（无上下页、无面包屑），preview / 静态托管按 404 状态返回本页；
    // 404 保持默认语言（root locale）文案（含 locale.ui 覆写）
    const rootLocale = locales[0]!
    const t404 = effectiveUiStrings(rootLocale)
    const rel = relPrefix('/')
    const assetUrl404 = (file: string): string =>
      config.base !== undefined ? withBase(config.base, `/${file}`) : rel + file
  const pluginCtx404 = { config, configDir, route: '/404' }
  const extraHead404 = await runTransformHeadHooks(config.plugins, pluginCtx404)
  const html404 = await runTransformHtmlHooks(
    renderLayout({
      route: '/',
      title: t404.notFoundTitle,
      description: '',
      headings: [],
      bodyHtml: '',
      config,
      assets: {
        scripts: [assetUrl404(clientEntry.file)],
        styles: (clientEntry.css ?? []).map((css) => assetUrl404(css)),
      },
      pager: { prev: null, next: null },
      localeRoutes,
      searchIgnore: true,
      // 404 页不存在于侧栏：传空激活值，「介绍」等任何条目都不高亮（无 aria-current）
      sidebarActive: '',
      // 404 整页不收录：head 输出 robots noindex（正常页无此 meta，SPA 同步 head
      // 时新页缺失即移除，不会残留）
      noindex: true,
      // 404 不进索引（searchIgnore），但搜索入口与弹层与常规页一致（索引随站点产出）
      searchReady: config.search !== false,
      // 多版本站点：404 壳层同样渲染版本切换下拉（勾选态落在当前主版本项）
      versionDropdown: versionDropdownFor('/404'),
      bodyOverride: [
        `<h1>404</h1>`,
        `<p class="docs-404-text">${t404.notFoundText}</p>`,
        `<p><a href="${withBase(config.base, '/')}">${t404.backHome}</a></p>`,
      ].join('\n'),
      // 插件 head：全站 head 照常注入；404 无 markdown 渲染 env（空对象，
      // 插件未置标 → pageHead 按「无标记」口径通常不注入）
      pluginHead,
      pluginPageHead: collectPluginPageHead(config.plugins, {}),
      extraHead: extraHead404,
    }),
    config.plugins,
    pluginCtx404,
  )
    return html404
  }

  // 500 页：站点 contentDir 根 `500.md` 收集期已管线预渲染（含内联 script 抽取与
  // 页面脚本 src 改写，route '/500'），此处只做 layout 组装；缺省内置自包含页；
  // 组装本身失败（插件钩子等）回内置页——兜底链绝不递归失败
  let html500Cache: string | null = null
  const render500Html = async (): Promise<string> => {
    if (html500Cache !== null) return html500Cache
    if (page500 === undefined) {
      html500Cache = INTERNAL_ERROR_HTML
      return html500Cache
    }
    try {
      const clientEntry = clientEntryOf()
      const rootLocale = locales[0]!
      const rel = relPrefix('/')
      const assetUrl500 = (file: string): string =>
        config.base !== undefined ? withBase(config.base, `/${file}`) : rel + file
      // 页面脚本 / 内联 script 抽取的 css 并入（与客户端 css 去重，同常规页口径）
      const pageStyles500 = [...new Set([...(clientEntry.css ?? []), ...(pageScriptCssByRoute.get('/500') ?? [])])]
      const pluginCtx500 = { config, configDir, route: '/500' }
      const extraHead500 = await runTransformHeadHooks(config.plugins, pluginCtx500)
      html500Cache = await runTransformHtmlHooks(
        renderLayout({
          ...page500.rendered,
          // route '/'（覆盖管线路由 '/500'）：同 404 口径——面包屑恒空（500 页不在站点层级里）
          route: '/',
          config,
          assets: {
            scripts: [assetUrl500(clientEntry.file)],
            styles: pageStyles500.map((css) => assetUrl500(css)),
          },
          pager: { prev: null, next: null },
          localeRoutes,
          sidebarActive: '',
          noindex: true,
          searchIgnore: true,
          searchReady: config.search !== false,
          versionDropdown: versionDropdownFor('/500'),
          pluginHead,
          pluginPageHead: collectPluginPageHead(config.plugins, page500.env),
          extraHead: extraHead500,
        }),
        config.plugins,
        pluginCtx500,
      )
    } catch {
      html500Cache = INTERNAL_ERROR_HTML
    }
    return html500Cache
  }

  // blog 合成页渲染（列表 / 标签）：404 同款生成页模式（bodyOverride），按 route 缓存。
  // 资产路径与常规页同口径（页面深度相对 / base 根绝对），可索引（不进 searchIgnore）。
  const blogPageCache = new Map<string, string>()
  const renderBlogPageHtml = async (route: string): Promise<string> => {
    const cached = blogPageCache.get(route)
    if (cached !== undefined) return cached
    const clientEntry = clientEntryOf()
    if (blogIndex === undefined) throw new Error(`blog 未启用（route=${route}）`)
    const listPage = blogIndex.listPages.get(route)
    const tagPage = blogIndex.tagPages.get(route)
    if (listPage === undefined && tagPage === undefined) {
      throw new Error(`未知 blog 合成路由：${route}`)
    }
    const locale = localeForRoute(locales, route)
    const fields = blogSyntheticLayoutFields(
      listPage ?? tagPage!,
      locale.title ?? config.title,
      locale.description ?? config.description ?? '',
      config.base,
      { prev: effectiveUiStrings(locale).pagerPrev, next: effectiveUiStrings(locale).pagerNext, nav: effectiveUiStrings(locale).pagerNavLabel },
    )
    const rel = relPrefix(route)
    const assetUrl = (file: string): string =>
      config.base !== undefined ? withBase(config.base, `/${file}`) : rel + file
    const pluginCtx = { config, configDir, route }
    const extraHead = await runTransformHeadHooks(config.plugins, pluginCtx)
    const html = await runTransformHtmlHooks(
      renderLayout({
        route,
        ...fields,
        config,
        assets: {
          scripts: [assetUrl(clientEntry.file)],
          styles: (clientEntry.css ?? []).map((css) => assetUrl(css)),
        },
        localeRoutes,
        searchReady: config.search !== false,
        versionDropdown: versionDropdownFor(route),
        pluginHead,
        pluginPageHead: collectPluginPageHead(config.plugins, {}),
        extraHead: [...feedLinkHead(route), ...extraHead],
      }),
      config.plugins,
      pluginCtx,
    )
    blogPageCache.set(route, html)
    return html
  }

  // ── 静态产物落盘：逐页 HTML（含 flatHtml 双写）+ 404 页 + SEO 产物
  //    （sitemap / robots / llms / 每页 .md 镜像）——build 驱动落盘；
  //    serve 驱动在内容变更后调用本方法刷新磁盘快照（pagefind 与静态兜底）──
  const writeStaticArtifacts = async (): Promise<void> => {
    for (const page of pages) {
      const html = await renderPageHtml(page)
      const outFile =
        page.route === '/' ? path.join(outDir, 'index.html') : path.join(outDir, page.route, 'index.html')
      await mkdir(path.dirname(outFile), { recursive: true })
      await writeFile(outFile, html, 'utf8')
      // flatHtml 开启：同一 HTML 额外写一份扁平 `<route>.html`（目录式产物保持
      // 不变；内容逐字节一致且与目录式同级深度，页面相对资源地址同样成立）。
      // 根路由与 404 页不双写（见 flatHtmlArtifactFor）
      const flatFile = flatHtmlArtifactFor(config, page.route, outDir)
      if (flatFile !== null) {
        await mkdir(path.dirname(flatFile), { recursive: true })
        await writeFile(flatFile, html, 'utf8')
      }
    }

    // blog 合成页（列表 / 分页 / 标签）：目录式产物，路由深度相对资产同样成立。
    // flatHtml 不做扁平双写：合成页 canonical 语义集中在目录式路由（分页页本就不进
    // sitemap），与常规页 flatHtml 用途（外部工具按物理路径取页）无关
    if (blogIndex !== undefined) {
      for (const route of [...blogIndex.listPages.keys(), ...blogIndex.tagPages.keys()]) {
        const html = await renderBlogPageHtml(route)
        const outFile = path.join(outDir, route, 'index.html')
        // 兜底 containment：所有产物必须位于 outDir 内（路由键已做多层校验，纵深防御）
        const containment = path.relative(outDir, outFile)
        if (containment.startsWith('..') || path.isAbsolute(containment)) {
          throw new Error(`blog 合成路由产物越界：${route}（解析到 outDir 外，已中止写入）`)
        }
        await mkdir(path.dirname(outFile), { recursive: true })
        await writeFile(outFile, html, 'utf8')
      }
    }

  // 404 页同样过插件钩子（ctx.route 固定 '/404'，与正常页区分）
  await writeFile(path.join(outDir, '404.html'), await render404Html(), 'utf8')
  // 500 页（站点 500.md 或内置兜底）：静态托管的 500 形态
  await writeFile(path.join(outDir, '500.html'), await render500Html(), 'utf8')

  // ── SEO / 发现性产出（404 不进 sitemap；siteUrl 缺省时跳过依赖绝对 URL 的输出）──
  const siteUrl = config.siteUrl ? normalizeSiteUrl(config.siteUrl) : undefined
  if (siteUrl) {
    // blog 合成路由进 sitemap：列表第 1 页与标签页收录，分页页（/page/n/）不收
    // （canonical 语义集中第 1 页）；draft 文章本就不在 pages 内
    const blogSitemapRoutes =
      blogIndex === undefined
        ? []
        : [...blogIndex.listPages.keys(), ...blogIndex.tagPages.keys()].filter(
            (route) => !/\/page\/\d+$/.test(route),
          )
    await writeFile(
      path.join(outDir, 'sitemap.xml'),
      buildSitemapXml(
        [...pages.map((page) => page.route), ...blogSitemapRoutes],
        siteUrl,
        config.base,
      ),
      'utf8',
    )
  }
  await writeFile(path.join(outDir, 'robots.txt'), buildRobotsTxt(siteUrl, config.base), 'utf8')

  // ── blog RSS 2.0 feed：按 locale 产出（root → /rss.xml，其余 /<locale>/rss.xml）；
  //    siteUrl 缺省时跳过并告警（item 绝对链接依赖 siteUrl，与 sitemap 同口径）──
  if (blogIndex !== undefined && config.blog?.rss === true) {
    if (siteUrl === undefined) {
      warn('oaspress blog：siteUrl 未配置，跳过 RSS feed 产出（配置 siteUrl 后可用）')
    } else {
      // 每 locale 全部已发布文章（listPages 是 sorted posts 的分区，flatMap 即全量）
      const postsByLocale = new Map<string, BlogPostMeta[]>()
      for (const listPage of blogIndex.listPages.values()) {
        const list = postsByLocale.get(listPage.locale) ?? []
        list.push(...listPage.posts)
        postsByLocale.set(listPage.locale, list)
      }
      for (const [localeKey, posts] of postsByLocale) {
        const locale = locales.find((l) => l.key === localeKey)
        const feed = buildRssFeed({
          siteTitle: locale?.title ?? config.title,
          siteDescription: locale?.description ?? config.description,
          siteUrl,
          base: config.base,
          language: locale?.lang ?? config.lang ?? 'zh-CN',
          posts,
          limit: config.blog.rssLimit,
        })
        const prefix = localePrefix(localeKey)
        const outFile = prefix === '' ? path.join(outDir, 'rss.xml') : path.join(outDir, prefix.slice(1), 'rss.xml')
        await mkdir(path.dirname(outFile), { recursive: true })
        await writeFile(outFile, feed, 'utf8')
      }
    }
  }

  if (config.llms !== false) {
    // llms 分组：多语言按 locale 分节（root 在前），单语言保持原状；
    // sidebar 用该 locale 生效配置（回退顶层）并把链接加前缀，与页面路由对得上；
    // owns 按路由前缀把页面划入所属语言节，避免页面串到其他语言的兜底组
    const sections: LlmsLocaleSection[] | undefined = localeDirKeys.length > 0
      ? locales.map((locale) => ({
          label: `${locale.label} (${locale.lang})`,
          sidebar: effectiveSidebar(locale, config),
          otherLabel: effectiveUiStrings(locale).otherGroup,
          owns:
            locale.key === 'root'
              ? (route: string) => {
                  const first = route.split('/').filter(Boolean)[0] ?? ''
                  return first === '' || !localeDirKeys.includes(first)
                }
              : (route: string) => route === locale.prefix || route.startsWith(locale.prefix + '/'),
        }))
      : undefined

    // llms.txt / llms-full.txt：条目取自渲染完成的页面（title / description 与页面一致）；
    // 只收录主站页面——本地版本页不进 llms（避免旧版内容混入主版 llms-full 干扰 AI 检索）
    const llmsPages = mainPages.map((page) => ({
      route: page.route,
      title: page.rendered.title,
      description: page.rendered.description,
    }))
    // 「其他」分组文案：locale ui.otherGroup 覆写经 effectiveUiStrings 生效
    //（多语言各节 otherLabel 同源），单语言模式也统一走该口径——dev 同参数
    const llmsOtherLabel = effectiveUiStrings(locales[0]!).otherGroup
    await writeFile(
      path.join(outDir, 'llms.txt'),
      buildLlmsTxt(config, llmsPages, sections, llmsOtherLabel),
      'utf8',
    )
    const llmsFullPages = mainPages.flatMap((page) => {
      const md = mdSourceByRoute.get(page.route)
      // .html 自定义页没有 markdown 原文，不进 llms-full
      if (md === undefined) return []
      return [
        {
          route: page.route,
          title: page.rendered.title,
          description: page.rendered.description,
          markdown: parseFrontmatter(md.source).body,
        },
      ]
    })
    await writeFile(
      path.join(outDir, 'llms-full.txt'),
      buildLlmsFullTxt(config, llmsFullPages, sections, llmsOtherLabel),
      'utf8',
    )

    // 每页 markdown 镜像：按源文件相对路径落盘（`/` → dist/index.md，
    // `/guide/authoring` → dist/guide/authoring.md，目录式路由 `/guide` →
    // dist/guide/index.md，locale 首页 `/en` → dist/en/index.md），
    // 与 head 中 alternate href（同源文件推导）严格一致
    for (const [, md] of mdSourceByRoute) {
      const mirrorHref = `/${path.relative(contentDir, md.file).replace(/\\/g, '/')}`
      const outFile = path.join(outDir, mirrorHref.replace(/^\//, ''))
      await mkdir(path.dirname(outFile), { recursive: true })
      await writeFile(outFile, parseFrontmatter(md.source).body, 'utf8')
    }
  }

  }

  // ── 渲染核出口：build 驱动与 serve 按需驱动共用（单管线、永不漂移）──
  return {
    routes: () => [
      ...pages.map((page) => page.route),
      ...(blogIndex === undefined
        ? []
        : [...blogIndex.listPages.keys(), ...blogIndex.tagPages.keys()]),
    ],
    renderRoute: async (pathname: string): Promise<{ status: number; html: string }> => {
      // 先精确匹配（覆盖 `foo.html` 这类真实路由），再归一匹配
      const exact = pagesByRoute.get(pathname)
      if (exact !== undefined) return { status: 200, html: await renderPageHtml(exact) }
      const normalized = normalizeRoutePath(pathname)
      const page = pagesByRoute.get(normalized)
      if (page !== undefined) return { status: 200, html: await renderPageHtml(page) }
      // blog 合成页（列表 / 标签）：精确与归一各查一次（容忍尾斜杠 / index.html 形态）
      if (blogIndex !== undefined) {
        const blogRoute = blogIndex.listPages.has(pathname)
          ? pathname
          : blogIndex.tagPages.has(pathname)
            ? pathname
            : blogIndex.listPages.has(normalized)
              ? normalized
              : blogIndex.tagPages.has(normalized)
                ? normalized
                : undefined
        if (blogRoute !== undefined) {
          return { status: 200, html: await renderBlogPageHtml(blogRoute) }
        }
      }
      return { status: 404, html: await render404Html() }
    },
    render404: async (): Promise<string> => render404Html(),
    render500: async (): Promise<string> => render500Html(),
    buildAssets: async (): Promise<void> => buildAssets(),
    writeStaticArtifacts: async (): Promise<void> => writeStaticArtifacts(),
    normalizeRoute: (pathname: string): string => normalizeRoutePath(pathname),
    cacheControlFor: (pathname: string): string =>
      immutableUrls.has(pathname) ? 'public, max-age=31536000, immutable' : 'no-cache',
    structuralSignature: (): string =>
      JSON.stringify({
        langs: [...languageList].sort(),
        scripts: [...pageScripts.bySrc.keys()].sort(),
        // 内联 module script 内容指纹：内容变更必须触发 serve 代际刷新
        inline: createHash('sha256')
          .update(
            [...inlineScriptsByRoute.keys()]
              .sort()
              .flatMap((route) => inlineScriptsByRoute.get(route)!.map((s) => `${route}:${s.index}:${s.code}`))
              .join('\n'),
          )
          .digest('base64url')
          .slice(0, 16),
      }),
    get pageCount(): number {
      return pages.length
    },
    get clientJs(): readonly string[] {
      return [...clientJsFiles]
    },
    get clientCss(): readonly string[] {
      return [...clientCssFiles]
    },
  }
}

/**
 * 静态构建入口（build 驱动）：站点渲染器全量渲染落盘后，追加 Pagefind 索引、
 * 构建期死链检查与 `plugins.buildEnd` 门禁（三者均为 build 驱动专属——serve
 * 按需驱动只做按需渲染，不做死链门禁与 buildEnd）。
 */
export async function buildSite(options: {
  /** 归一化配置（title 必为字符串，见 normalizeUserConfig 兜底）。 */
  config: ResolvedDocsConfig
  configDir: string
}): Promise<BuildSiteResult> {
  const renderer = await createSiteRenderer(options)
  await renderer.buildAssets()
  await renderer.writeStaticArtifacts()
  const outDir = resolvePaths(options.config, options.configDir).outDir

  // ── 站内搜索索引（Pagefind）：全部 HTML / 发现文件写完后对 dist 建索引 ──
  // 页面内容边界由 layout 写入的声明式属性控制（正文 data-pagefind-body、404 整页
  // data-pagefind-ignore、.md 镜像等非 HTML 天然不参与）；失败则构建中止
  if (options.config.search !== false) {
    const indexed = await buildSearchIndex(outDir)
    console.log(
      `oaspress search: indexed ${indexed.pages} pages → ${path.relative(process.cwd(), indexed.outputDir)}`,
    )
  }

  // 文本产物预压缩旁车（.gz / .br，含 pagefind 运行文件）：搜索索引产出后最后执行，
  // 静态分发（含 /pagefind/* 的 JS / CSS）全量按 Accept-Encoding 协商
  await precompressStaging(outDir)

  // ── 构建期内部死链检查（默认开启；ignoreDeadLinks 可跳过 / 豁免）──
  // 全部产物写完后扫描渲染产物的内部 <a href>：子路径部署先剥 base 前缀再查
  // 路由 / 文件 / 锚点（带前缀链接不误报）；死链直接中止构建（exit 1），
  // 在 CI / 部署前拦住坏链
  const deadLinks = collectDeadLinks({
    outDir,
    ignoreDeadLinks: options.config.ignoreDeadLinks,
    base: options.config.base,
  })
  if (deadLinks.issues.length > 0) {
    const MAX_LIST = 100
    const lines = deadLinks.issues
      .slice(0, MAX_LIST)
      .map((issue) => `  - [${issue.from}] ${issue.href} → ${issue.reason}`)
    const more =
      deadLinks.issues.length > MAX_LIST
        ? `\n  （其余 ${deadLinks.issues.length - MAX_LIST} 条省略）`
        : ''
    const err = new Error(
      [
        `构建期死链检查未通过：发现 ${deadLinks.issues.length} 处死链（共扫描 ${deadLinks.checkedLinks} 个链接、${deadLinks.checkedPages} 个页面）`,
        ...lines,
        more,
        '如需豁免可在配置中设置 ignoreDeadLinks（字符串数组精确 / 前缀匹配，true 完全跳过检查）',
      ]
        .filter((line) => line !== '')
        .join('\n'),
    ) as Error & { code?: string; issues?: typeof deadLinks.issues }
    err.code = 'OASPRESS_DEAD_LINKS'
    err.issues = deadLinks.issues
    throw err
  }
  console.log(`oaspress links: 死链检查通过（${deadLinks.checkedLinks} 个链接 / ${deadLinks.checkedPages} 个页面）`)

  // 插件 buildEnd：仅在全部产物落盘且死链检查通过后执行一次（dev 不触发）；
  // 抛错自然向上使构建失败（exit 非零）
  await runBuildEndHooks(options.config.plugins, {
    config: options.config,
    configDir: options.configDir,
    outDir,
    pageCount: renderer.pageCount,
    routes: renderer.routes().slice(),
  })

  return {
    outDir,
    pageCount: renderer.pageCount,
    clientJs: [...renderer.clientJs],
    clientCss: [...renderer.clientCss],
  }
}
