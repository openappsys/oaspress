/**
 * 静态站点构建：扫描 markdown → 渲染页面 → Vite 产出客户端资源 → 套 layout 写 dist。
 * 多语言：contentDir 顶层文件属 root locale，`<locale>/**` 目录属对应 locale
 * （`en/index.md` → `/en`、`en/components/demo.md` → `/en/components/demo`）。
 */

import { readdir, readFile, mkdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { build } from 'vite'
import { collectLanguages, createHighlighterFor, MarkdownPipeline, parseFrontmatter, renderCustomHtmlPage } from './markdown.js'
import { buildPager, relPrefix, renderLayout, type PageAssets } from './layout.js'
import { localeForRoute, localeLink, resolveLocales, uiStrings, effectiveSidebar } from './i18n.js'
import { buildSearchIndex } from './search-index.js'
import {
  buildLlmsFullTxt,
  buildLlmsTxt,
  buildRobotsTxt,
  buildSitemapXml,
  markdownMirrorHref,
  normalizeSiteUrl,
  type LlmsLocaleSection,
} from './seo.js'
import type { DocsConfig, RenderedPage } from './types.js'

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

const SKIP_DIR_NAMES = new Set(['node_modules', '.git', 'dist'])

/** 递归收集内容目录下全部内容文件：.md（markdown 页）与 .html（自定义页）。 */
async function walkContent(dir: string, acc: string[]): Promise<void> {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP_DIR_NAMES.has(entry.name)) continue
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
 * 内容文件路径 → 路由。localeDirKeys 里的顶层目录视为 locale 目录：
 * - `index.md` → `/`；`components/demo.md` → `/components/demo`；custom.html 同理；
 * - `en/index.md` → `/en`；`en/components/demo.md` → `/en/components/demo`。
 */
export function routeFromPath(
  contentDir: string,
  file: string,
  localeDirKeys: readonly string[] = [],
): string {
  const rel = path.relative(contentDir, file).replace(/\\/g, '/')
  const withoutExt = rel.replace(/\.(md|html)$/, '')
  const segs = withoutExt.split('/')
  if (segs.length === 1) {
    return segs[0] === 'index' ? '/' : `/${segs[0]}`
  }
  if (localeDirKeys.includes(segs[0]!)) {
    const rest = segs.slice(1)
    // locale 目录下的 index 归一为目录式路由（en/index.md → /en，en/guide/index.md → /en/guide）
    if (rest[rest.length - 1] === 'index') {
      return `/${[segs[0]!, ...rest.slice(0, -1)].join('/')}`
    }
    return `/${segs.join('/')}`
  }
  return `/${withoutExt}`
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

interface ManifestEntry {
  file: string
  css?: string[]
}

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
 */
async function assertSubpathImports(clientEntry: string): Promise<void> {
  let source: string
  try {
    source = await readFile(clientEntry, 'utf8')
  } catch {
    return // 入口文件缺失交给后续 Vite 构建报错
  }
  if (BARREL_IMPORT_RE.test(source)) {
    throw new Error(
      `客户端入口 ${clientEntry} 包含全量入口导入 '@oas-ui/ui'：` +
        '请改为子路径按需导入（如 import \'@oas-ui/ui/basic/button\'），避免把组件库全部组件打入客户端包',
    )
  }
}

/** 静态构建入口。 */
export async function buildSite(options: {
  config: DocsConfig
  configDir: string
}): Promise<void> {
  const { config, configDir } = options
  const { contentDir, outDir } = resolvePaths(config, configDir)
  const { locales, localeDirKeys } = resolveLocales(config)

  const files = await scanContentFiles(contentDir)
  const clientEntry = path.join(contentDir, 'assets', 'client.ts')

  await assertSubpathImports(clientEntry)

  // 高亮语言集合只来自 markdown 页（自定义 HTML 页不参与 markdown 管线）
  const mdFiles = files.filter((file) => file.endsWith('.md'))
  const mdSources = new Map(
    await Promise.all(
      mdFiles.map(async (file) => [file, await readFile(file, 'utf8')] as const),
    ),
  )
  const highlighter = await createHighlighterFor(collectLanguages([...mdSources.values()]))
  const pipeline = new MarkdownPipeline(highlighter, config)

  const pages: Array<{ route: string; rendered: RenderedPage }> = []
  const mdSourceByRoute = new Map<string, string>()
  for (const file of files) {
    const route = routeFromPath(contentDir, file, localeDirKeys)
    const locale = localeForRoute(locales, route)
    if (file.endsWith('.html')) {
      pages.push({
        route,
        rendered: renderCustomHtmlPage(await readFile(file, 'utf8'), route, config, locale),
      })
    } else {
      const source = mdSources.get(file) ?? ''
      mdSourceByRoute.set(route, source)
      pages.push({ route, rendered: pipeline.render(source, route, locale) })
    }
  }
  const localeRoutes = groupRoutesByLocale(
    pages.map((page) => page.route),
    localeDirKeys,
  )

  // 1) 客户端资源（oas-ui 组件 + 主题 + 站点样式），带 manifest 以便拿到 hash 文件名
  await build({
    root: contentDir,
    base: './',
    appType: 'custom',
    build: {
      outDir,
      emptyOutDir: true,
      manifest: true,
      rolldownOptions: {
        input: { client: clientEntry },
      },
    },
  })

  const manifest = await consumeManifest(outDir)
  const entry = manifest['assets/client.ts']
  if (!entry) {
    throw new Error(`构建产物缺少客户端入口（manifest 未找到 assets/client.ts）`)
  }

  // 每页套 layout 写 HTML（资源用页面深度对应的相对路径）
  const writePage = async (page: { route: string; rendered: RenderedPage }): Promise<void> => {
    const rel = relPrefix(page.route)
    const locale = localeForRoute(locales, page.route)
    const assets: PageAssets = {
      scripts: [rel + entry.file],
      styles: (entry.css ?? []).map((css) => rel + css),
    }
    const html = renderLayout({
      ...page.rendered,
      config,
      assets,
      pager: buildPager(effectiveSidebar(locale, config), page.route),
      localeRoutes,
      // 索引在本函数末尾随构建产出：入口地址交给客户端动态加载
      searchReady: config.search !== false,
    })
    const outFile =
      page.route === '/' ? path.join(outDir, 'index.html') : path.join(outDir, page.route, 'index.html')
    await mkdir(path.dirname(outFile), { recursive: true })
    await writeFile(outFile, html, 'utf8')
  }
  for (const page of pages) {
    await writePage(page)
  }

  // 404：挂在站点根（任意深度未知路由都能用根相对资源），
  // 不在 sidebar 中（无上下页、无面包屑），preview / 静态托管按 404 状态返回本页；
  // 404 保持默认语言（root locale）文案
  const rootLocale = locales[0]!
  const t404 = uiStrings(rootLocale.lang)
  const rel = relPrefix('/')
  await writeFile(
    path.join(outDir, '404.html'),
    renderLayout({
      route: '/',
      title: t404.notFoundTitle,
      description: '',
      headings: [],
      bodyHtml: '',
      config,
      assets: {
        scripts: [rel + entry.file],
        styles: (entry.css ?? []).map((css) => rel + css),
      },
      pager: { prev: null, next: null },
      localeRoutes,
      searchIgnore: true,
      // 404 不进索引（searchIgnore），但搜索入口与弹层与常规页一致（索引随站点产出）
      searchReady: config.search !== false,
      bodyOverride: [
        `<h1>404</h1>`,
        `<p class="docs-404-text">${t404.notFoundText}</p>`,
        `<p><a href="/">${t404.backHome}</a></p>`,
      ].join('\n'),
    }),
    'utf8',
  )

  // ── SEO / 发现性产出（404 不进 sitemap；siteUrl 缺省时跳过依赖绝对 URL 的输出）──
  const siteUrl = config.siteUrl ? normalizeSiteUrl(config.siteUrl) : undefined
  if (siteUrl) {
    await writeFile(
      path.join(outDir, 'sitemap.xml'),
      buildSitemapXml(
        pages.map((page) => page.route),
        siteUrl,
      ),
      'utf8',
    )
  }
  await writeFile(path.join(outDir, 'robots.txt'), buildRobotsTxt(siteUrl), 'utf8')

  if (config.llms !== false) {
    // llms 分组：多语言按 locale 分节（root 在前），单语言保持原状；
    // sidebar 用该 locale 生效配置（回退顶层）并把链接加前缀，与页面路由对得上；
    // owns 按路由前缀把页面划入所属语言节，避免页面串到其他语言的兜底组
    const sections: LlmsLocaleSection[] | undefined = localeDirKeys.length > 0
      ? locales.map((locale) => ({
          label: `${locale.label} (${locale.lang})`,
          sidebar: effectiveSidebar(locale, config),
          otherLabel: uiStrings(locale.lang).otherGroup,
          owns:
            locale.key === 'root'
              ? (route: string) => {
                  const first = route.split('/').filter(Boolean)[0] ?? ''
                  return first === '' || !localeDirKeys.includes(first)
                }
              : (route: string) => route === locale.prefix || route.startsWith(locale.prefix + '/'),
        }))
      : undefined

    // llms.txt / llms-full.txt：条目取自渲染完成的页面（title / description 与页面一致）
    const llmsPages = pages.map((page) => ({
      route: page.route,
      title: page.rendered.title,
      description: page.rendered.description,
    }))
    await writeFile(path.join(outDir, 'llms.txt'), buildLlmsTxt(config, llmsPages, sections), 'utf8')
    const llmsFullPages = pages.flatMap((page) => {
      const source = mdSourceByRoute.get(page.route)
      // .html 自定义页没有 markdown 原文，不进 llms-full
      if (source === undefined) return []
      return [
        {
          route: page.route,
          title: page.rendered.title,
          description: page.rendered.description,
          markdown: parseFrontmatter(source).body,
        },
      ]
    })
    await writeFile(
      path.join(outDir, 'llms-full.txt'),
      buildLlmsFullTxt(config, llmsFullPages, sections),
      'utf8',
    )

    // 每页 markdown 镜像：`/` → dist/index.md，`/components/demo` → dist/components/demo.md，
    // locale 首页 `/en` → dist/en/index.md（与 head 中 alternate href 一致）
    for (const [route, source] of mdSourceByRoute) {
      const mirrorHref = markdownMirrorHref(route, localeDirKeys)
      const outFile = path.join(outDir, mirrorHref.replace(/^\//, ''))
      await mkdir(path.dirname(outFile), { recursive: true })
      await writeFile(outFile, parseFrontmatter(source).body, 'utf8')
    }
  }

  // ── 站内搜索索引（Pagefind）：全部 HTML / 发现文件写完后对 dist 建索引 ──
  // 页面内容边界由 layout 写入的声明式属性控制（正文 data-pagefind-body、404 整页
  // data-pagefind-ignore、.md 镜像等非 HTML 天然不参与）；失败则构建中止
  if (config.search !== false) {
    const indexed = await buildSearchIndex(outDir)
    console.log(
      `oaspress search: indexed ${indexed.pages} pages → ${path.relative(process.cwd(), indexed.outputDir)}`,
    )
  }
}
