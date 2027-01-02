/**
 * dev server：Vite dev server + markdown 路由中间件。
 *
 * - 访问 `/`、`/guide/authoring`、`/en/guide/authoring` 等路由实时渲染 markdown；
 * - 客户端入口走 Vite 虚拟模块 `virtual:oaspress-client`（与 build 共用同一
 *   插件工厂，行为严格一致：站点有自定义 assets/client.ts 时由它接管，缺省
 *   加载包内基线样式 + 客户端运行时）；
 * - 配置文件（及其本地依赖）变更 → 进程内关闭并重建 Vite server（close + recreate 热重载模型），自动应用新 contentDir / host；
 * - markdown / 自定义 HTML 内容变更 → 自定义 HMR 事件 `oaspress:content-changed`，
 *   客户端对当前路由原地换内容（保留滚动位置与焦点），不整页刷新；
 *   变更引入启动时未加载的高亮语言时，推送前先动态 `loadLanguage` 补载，
 *   客户端拉到的新 HTML 直接就是高亮结果（新增语言免重启自动着色）；
 *   站点样式（site.css）等仍整页刷新；
 * - dev 搜索：启动后台对全部路由渲染轻量 HTML 到临时目录并用 Pagefind 建索引，
 *   中间件服务 `/pagefind/*`（内容变更后防抖重建），dev 下搜索真实可用。
 */

import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import * as pagefind from 'pagefind'
import { createServer, type Connect, type Plugin, type ViteDevServer } from 'vite'
import { createHash } from 'node:crypto'
import {
  collectLanguages,
  createHighlighterFor,
  MarkdownPipeline,
  parseFrontmatter,
  renderCustomHtmlPage,
} from './markdown.js'
import { buildPager, renderLayout, type LayoutInput, type PageAssets } from './layout.js'
import { effectiveSidebar, effectiveUiStrings, localeForRoute, resolveLocales } from './i18n.js'
import { extractInlineModuleScripts, inlineKeyFor, inlineScriptPlaceholder } from './page-inline-scripts.js'
import { groupRoutesByLocale, resolvePaths, routeFromPath, scanContentFiles, collectBlogPostMeta, assertInlineScriptImports } from './ssg.js'

/**
 * dev 内联 module script 抽取（主站页与版本页共用）：占位过境渲染，抽取代码写
 * node_modules/.oaspress-inline 真实文件走 Vite 全管线；返回回填所需 URL + 内容
 * 指纹（?v= 换内容换模块 key 强制重变换——node_modules 不在 Vite watcher 内）。
 */
async function extractInlineDevFiles(
  route: string,
  source: string,
  contentDir: string,
  allowBarrelImport: boolean,
): Promise<{ source: string; files: Array<{ url: string; stamp: string }> }> {
  const inlineExtraction = extractInlineModuleScripts(source)
  const files: Array<{ url: string; stamp: string }> = []
  for (const script of inlineExtraction.scripts) {
    assertInlineScriptImports(script.code, `页面 ${route} 的内联 module script`, allowBarrelImport)
    const fileName = inlineKeyFor(route, script.index)
    const inlineDir = path.join(contentDir, 'node_modules', '.oaspress-inline')
    await mkdir(inlineDir, { recursive: true })
    await writeFile(path.join(inlineDir, fileName), script.code, 'utf8')
    const stamp = createHash('sha256').update(script.code).digest('base64url').slice(0, 10)
    files.push({ url: `/node_modules/.oaspress-inline/${fileName}`, stamp })
  }
  return { source: inlineExtraction.source, files }
}

/** 占位回填：inlineScriptPlaceholder(i) → 外链 module script（与 build 同语义）。 */
function backfillInlineDevScripts(
  html: string,
  files: Array<{ url: string; stamp: string }>,
  base: string | undefined,
): string {
  let bodyHtml = html
  files.forEach(({ url, stamp }, i) => {
    bodyHtml = bodyHtml
      .split(inlineScriptPlaceholder(i))
      .join(`<script type="module" src="${withBase(base, `${url}?v=${stamp}`)}"></script>`)
  })
  return bodyHtml
}
import {
  assertUniqueRoutes,
  blogDateOrderedPager,
  blogSyntheticLayoutFields,
  buildBlogIndex,
  buildRssFeed,
  localePrefix,
  type BlogIndex,
  type BlogPostMeta,
} from './blog.js'
import { baseNoSlash, withBase } from './base.js'
import { sweepStaleDevSearchDirs, SEARCH_TEMP_DIR_PREFIX, SEARCH_TEMP_PID_FILE } from './dev-search-sweep.js'
import { createClientPlugin, CLIENT_VIRTUAL_ID, packageStylesPath } from './client-plugin.js'
import { collectPluginClientScripts, collectPluginHead, collectPluginPageHead, collectPluginPublicAssets } from './plugins.js'
import { resolvePageMetaExtras } from './page-meta.js'
import {
  buildLlmsFullTxt,
  buildLlmsTxt,
  buildRobotsTxt,
  buildSitemapXml,
  normalizeSiteUrl,
  stripFrontmatter,
  type LlmsLocaleSection,
} from './seo.js'
import { loadConfig } from './config.js'
import { runTransformHeadHooks, runTransformHtmlHooks } from './plugins.js'
import { friendlyListenError, normalizeLoopbackBind } from './preview.js'
import {
  buildVersionConfigView,
  computeVersionSwitchLinks,
  filterMainContentFiles,
  findMainVersionRouteConflicts,
  isInsideDir,
  localVersionPrefixes,
  resolveLocalVersions,
  resolveVersionRoute,
  versionFileRoute,
} from './versions.js'
import type { DocsConfig, OaspressPluginContext, RenderedPage, ResolvedDocsConfig } from './types.js'

/**
 * 请求 URL → 解码后的 pathname；畸形 `%` 序列（decodeURIComponent 抛 URIError）
 * 返回 null，由调用方统一回 400，避免异常同步抛进 Connect 变 500。
 */
function decodeRequestPathname(rawUrl: string): string | null {
  try {
    return decodeURIComponent(new URL(rawUrl, 'http://localhost').pathname)
  } catch {
    return null
  }
}

/** 路由 → 内容文件；不存在返回 null。 */
function resolveRouteFile(contentDir: string, route: string): string | null {
  // 防目录穿越（防御纵深）：反斜杠（Windows 分隔符逃逸）与 NUL 直接拒绝
  if (route.includes('\\') || route.includes('\0')) return null
  const cleaned = route.replace(/\.html?$/, '').replace(/\/+$/, '') || '/'
  const rootAbs = path.resolve(contentDir)
  const candidates =
    cleaned === '/'
      ? [path.join(contentDir, 'index.md')]
      : [
          path.join(contentDir, cleaned + '.md'),
          path.join(contentDir, cleaned + '.html'),
          path.join(contentDir, cleaned, 'index.md'),
          path.join(contentDir, cleaned, 'index.html'),
        ]
  for (const candidate of candidates) {
    const abs = path.resolve(candidate)
    // 防目录穿越：解析结果必须落在内容根内（`..` / 绝对路径 → 逃逸候选跳过）
    const rel = path.relative(rootAbs, abs)
    if (rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) continue
    // 与内容扫描同口径：`_` 前缀 / 点目录为「非内容区」，dev 路由同样不可直达
    if (rel.split(/[\\/]/).some((seg) => seg.startsWith('_') || seg.startsWith('.'))) continue
    if (existsSync(abs)) return abs
  }
  return null
}

/** 是否是「页面类」请求：无扩展名或 .html（资源请求不返回 404 页面）。 */
function isPageRequest(pathname: string): boolean {
  if (pathname.endsWith('/')) return true
  const last = pathname.slice(pathname.lastIndexOf('/') + 1)
  return !last.includes('.') || last.endsWith('.html')
}

/**
 * 是否是 Vite 内部 / 保留路径或带 Vite 查询标记的模块请求：
 * 前置中间件（configureServer 注册，抢在 Vite 内部中间件之前）必须先放行，
 * 否则 `/@vite/client` 这类无扩展名内部路径会被当成页面请求返回 404 HTML，
 * 客户端入口随之失效。普通查询串（如 `?foo=1`）不算内部请求。
 */
function isViteInternalRequest(rawUrl: string): boolean {
  const url = new URL(rawUrl, 'http://localhost')
  const pathname = url.pathname
  if (
    pathname.startsWith('/@vite/') ||
    pathname.startsWith('/@id/') ||
    pathname.startsWith('/@fs/') ||
    pathname.startsWith('/@react-refresh') ||
    pathname === '/__vite_ping' ||
    pathname.startsWith('/node_modules/')
  ) {
    return true
  }
  const search = url.search
  if (!search) return false
  // 仅匹配 Vite 专属 query 标记；普通业务查询串（?foo=1）仍按页面请求处理
  return /[?&](import|direct|raw|url|worker|inline|t=[^&]*)/.test(search)
}

// pagefind 是模块级单例服务，所有代的索引重建共用这一条串行队列，避免跨代并发 createIndex/close 互相干扰
let globalSearchQueue: Promise<unknown> = Promise.resolve()
function enqueueGlobalSearchJob<T>(job: () => Promise<T>): Promise<T> {
  const next = globalSearchQueue.then(job, job)
  globalSearchQueue = next.then(
    () => undefined,
    () => undefined,
  )
  return next
}

/** 创建单代 Vite dev server：配置、语言表、高亮器与管线均为本代独立常量（不跨代共享可变渲染状态）。 */
async function createSiteViteServer(
  config: ResolvedDocsConfig,
  ctx: {
    configDir: string
    port: number
    host?: string
    configFilePath: string
    configDeps: readonly string[]
    activeSearchDirs: Set<string>
    requestRestart: () => void
  },
): Promise<ViteDevServer> {
  const { contentDir } = resolvePaths(config, ctx.configDir)
  const { port, host } = ctx
  // 客户端入口走虚拟模块（浏览器经 /@id/ 前缀请求，Vite 内部中间件直通插件
  // resolveId/load；isViteInternalRequest 已放行 /@id/ 前缀）
  const clientScriptUrl = `/@id/${CLIENT_VIRTUAL_ID}`
  // dev 页面资源：子路径部署时给站内绝对资源地址统一套 base 前缀（请求经
  // basePrefixMiddleware 剥回核心路径）；未配置 base 原样（行为一字不变）
  const devPageAssets = (): PageAssets => ({
    scripts: [withBase(config.base, clientScriptUrl)],
    styles: [withBase(config.base, '/docs.css')],
  })
  const sitePlugin: Plugin = {
    name: 'oaspress:site-middlewares',
    async configureServer(devServer) {
      const { locales, localeDirKeys } = resolveLocales(config)
      // 本地版本目录：主内容扫描剔除版本目录子树（防嵌套版本目录被扫成重复页面），
      // 版本目录单独显式挂到当代 watcher（与配置文件同策略，随本代关闭自动解绑）
      const localVersions = resolveLocalVersions(config, ctx.configDir)
      const mainFiles = filterMainContentFiles(await scanContentFiles(contentDir), config, ctx.configDir)
      // 本地版本 prefix 与主内容顶层路由段同名 → dev 启动直接失败退出并打印原因
      //（与 build 同口径；同名会让版本页与主内容页互抢同一路由）
      const startupConflicts = findMainVersionRouteConflicts(mainFiles, contentDir, config)
      if (startupConflicts.length > 0) {
        throw new Error(
          'versions 本地版本 prefix 与主内容路由段冲突：' + startupConflicts.join('、') +
            '（这些顶层路径段已被主内容占用，请修改 versions.items 的 prefix 或主内容目录/文件名）',
        )
      }
      const versionFileLists: Array<{ version: (typeof localVersions)[number]; files: string[] }> = []
      for (const version of localVersions) {
        versionFileLists.push({ version, files: await scanContentFiles(version.dirAbs) })
      }
      // 版本文件清单新鲜度：dev 期间版本目录内增删页面后按需重扫（清单只在
      // 启动扫描一次会让 data-routes / hreflang / 版本下拉目标 / sitemap 用旧路由集）
      let versionListsDirty = false
      let versionListsRefreshPromise: Promise<void> | null = null
      const ensureVersionListsFresh = async (): Promise<void> => {
        if (!versionListsDirty) return
        if (versionListsRefreshPromise !== null) {
          // 并发调用共享同一次重扫（扫描出错时 await 同一 rejection，不重复扫描）；
          // 若共享扫描期间又有新变更把脏标记重新置起，接着补扫一次保证读到最新
          await versionListsRefreshPromise
          if (versionListsDirty) await ensureVersionListsFresh()
          return
        }
        // 扫描前先清脏标记：扫描 await 期间新文件事件置起的 dirty 会保留下来，
        // 不会被扫描末尾的复位覆盖丢失（扫描失败在 catch 里重新置脏供下次重试）
        versionListsDirty = false
        versionListsRefreshPromise = (async () => {
          try {
            for (const entry of versionFileLists) {
              entry.files = await scanContentFiles(entry.version.dirAbs)
            }
          } catch (error) {
            versionListsDirty = true
            throw error
          } finally {
            versionListsRefreshPromise = null
          }
        })()
        await versionListsRefreshPromise
        // rejection 由调用方的 async 上下文（中间件 .catch / 渲染 500）接住，不产生未处理拒绝
      }
      // 预加载高亮器（主内容 + 版本页全部围栏语言；dev 期间新增语言由内容热更新路径动态补载）
      const files = mainFiles
      // 启动时刻的内容文件快照（主内容 + 版本页）：chokidar 初始扫描会对这些既有文件补发
      // 一轮 'add'，onAdd 用本快照精确过滤补发（快照之外的 add 都是启动后真正新增的文件；
      // 版本目录经 watcher.add 显式挂载后同样会补发既有文件 add，一并纳入快照）
      const initialContentFiles = new Set(
        [...files, ...versionFileLists.flatMap(({ files: vFiles }) => vFiles)].map((file) => path.normalize(file)),
      )
      const mdSources = await Promise.all(
        [...files, ...versionFileLists.flatMap(({ files: vFiles }) => vFiles)]
          .filter((file) => file.endsWith('.md'))
          .map((file) => readFile(file, 'utf8')),
      )
      const highlighter = await createHighlighterFor(collectLanguages(mdSources))
      const pipeline = new MarkdownPipeline(highlighter, config)

      // blog（v0.1.3）dev 形态：草稿照常渲染（徽标 + noindex），列表 / feed / 链只收
      // 已发布；collector 与 build / serve 共用（collectBlogPostMeta），三态永不漂移。
      // 内容热更会置脏标记，请求侧按需单飞重建——元数据（title/date/tags/slug/draft）
      // 修改、增删文章后列表 / 标签 / feed / 链全部随新快照（K3.1 I2）。
      interface DevBlogState {
        /** 全部文章 meta（含草稿）。 */
        posts: BlogPostMeta[]
        /** 已发布按 date 倒序（链 / feed / 索引数据源）。 */
        sorted: BlogPostMeta[]
        index: BlogIndex | undefined
        /** route → 文章 meta（含草稿；文章页渲染与 slug 路由解析）。 */
        byRoute: Map<string, BlogPostMeta>
        /** 源文件相对路径 → meta（副管线投影：canonical 路由 / draft 门控）。 */
        bySource: Map<string, BlogPostMeta>
        feedPath: Map<string, string>
        feedHref: Map<string, string>
      }
      const buildBlogState = async (): Promise<DevBlogState> => {
        const posts: BlogPostMeta[] = []
        if (config.blog !== undefined) {
          // 实时扫描（非启动快照）：新增 / 删除文章后重建拿到的是当前盘上的真实集合——
          // 遍历旧快照会在文件删除后 ENOENT，把 blogStatePromise 变成永久 rejected（全站 500）
          const blogFiles = (
            await filterMainContentFiles(await scanContentFiles(contentDir), config, ctx.configDir)
          ).filter((file) => file.endsWith('.md'))
          for (const file of blogFiles) {
            const route = routeFromPath(contentDir, file, localeDirKeys)
            const meta = collectBlogPostMeta({
              config,
              contentDir,
              localeDirKeys,
              file,
              route,
              localeKey: localeForRoute(locales, route).key,
              source: await readFile(file, 'utf8'),
            })
            if (meta !== undefined) posts.push(meta)
          }
        }
        const sorted = [...posts.filter((post) => !post.draft)].sort(
          (a, b) => b.date.getTime() - a.date.getTime(),
        )
        assertUniqueRoutes(sorted)
        const index = config.blog === undefined ? undefined : buildBlogIndex(config, sorted)
        const byRoute = new Map(posts.map((post) => [post.route, post]))
        const bySource = new Map(posts.map((post) => [post.source, post]))
        // RSS：路径映射 + autodiscovery href——尊重 blog.rss:false 门控（与 build/serve 同口径），
        // siteUrl 缺省不产出（item 绝对链接依赖，与 sitemap 同口径）
        const feedPath = new Map<string, string>()
        const feedHref = new Map<string, string>()
        if (index !== undefined && config.blog?.rss === true && typeof config.siteUrl === 'string') {
          // base 归一形态带尾斜杠（/oaspress/）——去尾斜杠再拼，防双斜杠
          const origin = config.siteUrl.replace(/\/+$/, '') + (config.base ?? '').replace(/\/+$/, '')
          for (const listPage of index.listPages.values()) {
            if (!feedPath.has(listPage.locale)) {
              feedPath.set(listPage.locale, `${localePrefix(listPage.locale)}/rss.xml`)
              feedHref.set(listPage.locale, `${origin}${localePrefix(listPage.locale)}/rss.xml`)
            }
          }
        }
        return { posts, sorted, index, byRoute, bySource, feedPath, feedHref }
      }
      // 惰性初始：首个请求触发首次构建——初始即失败也走统一 catch 路径
      //（该请求 500、脏标记保留、下一请求重试），绝不以未处理拒绝打崩进程
      let blogStatePromise: Promise<DevBlogState> | null = null
      let blogStateDirty = false
      /** 内容变更 → 置脏：下一请求按需重建（单飞：期间并发请求共享同一次重建）。 */
      const invalidateBlogState = (): void => {
        blogStateDirty = true
      }
      const blogState = async (): Promise<DevBlogState> => {
        if (blogStateDirty || blogStatePromise === null) {
          blogStateDirty = false
          // 重建失败保留脏标记：下一请求重试，绝不把 rejected promise 存成当前状态
          blogStatePromise = buildBlogState().catch((error: unknown) => {
            blogStateDirty = true
            throw error
          })
        }
        return blogStatePromise
      }
      /** blog feed autodiscovery（与 ssg 的 feedLinkHead 同口径）：按页面 locale 注入。 */
      const feedLinkHeadOf = (bs: DevBlogState, route: string): [string, Record<string, string>][] => {
        const locale = localeForRoute(locales, route)
        const href = bs.feedHref.get(locale.key)
        if (href === undefined) return []
        return [['link', { rel: 'alternate', type: 'application/rss+xml', title: locale.title ?? config.title, href }]]
      }

      // 插件全站 head（构建期常量，每页复用）与静态资产清单（dev 中间件服务）；
      // plugins 为空时两者皆空、中间件直通（零开销）
      const pluginHead = collectPluginHead(config.plugins)
      const pluginAssets = collectPluginPublicAssets(config.plugins)

      // dev 首帧样式：/docs.css = @oas-ui/theme token css + 可选皮肤层（fallback /
      // skins / glass，theme 包提供则依次拼接，缺省跳过）+ 包内基线样式 +
      // 可选站点 assets/site.css（纯覆写层，缺失跳过不报错）。
      // build 侧同样顺序由客户端入口虚拟模块静态导入（Vite 抽取为 stylesheet
      // link），dev 与 build 首帧样式一致。
      const require = createRequire(path.join(contentDir, 'package.json'))
      let themeCssPath: string
      try {
        themeCssPath = require.resolve('@oas-ui/theme')
      } catch {
        throw new Error(
          `无法解析 @oas-ui/theme 的 CSS（contentDir: ${contentDir}），请在内容目录安装 @oas-ui/theme 依赖`,
        )
      }
      // 皮肤层样式：可选（theme 包未导出该子路径时跳过，对未用皮肤的站点无副作用）
      const optionalThemeCssPaths: string[] = []
      for (const subpath of ['fallback.css', 'skins.css', 'glass.css']) {
        try {
          optionalThemeCssPaths.push(require.resolve(`@oas-ui/theme/${subpath}`))
        } catch {
          // theme 包无此子路径导出：跳过
        }
      }
      const siteCssPath = path.join(contentDir, 'assets', 'site.css')
      // 包内基线样式（与客户端入口虚拟模块引用同一文件，dev 下合成进 /docs.css）
      const baselineCssPath = packageStylesPath()

      // 当前内容文件清单 → 路由 → 按 locale 分组（语言切换 / hreflang 数据源）。
      // 主内容 + 本地版本页全部纳入：版本页跨语言切换保持版本空间（目标语言
      // 版本页存在则前缀互换，否则回退语言首页），hreflang 按真实路由输出
      const currentLocaleRoutes = async (): Promise<Record<string, string[]>> => {
        await ensureVersionListsFresh()
        const currentFiles = filterMainContentFiles(
          await scanContentFiles(contentDir),
          config,
          ctx.configDir,
        )
        const bs = await blogState()
        const routes: string[] = []
        for (const file of currentFiles) {
          const rel = path.relative(contentDir, file).replace(/\\/g, '/')
          // 根 500.md 是错误页模板（与 build 同口径排除，不产 /500 普通页）
          if (rel === '500.md') continue
          // blog 投影：文章只以 canonical 路由入册（draft 与文件路径别名不入册）
          const meta = bs.bySource.get(rel)
          if (meta !== undefined) {
            if (!meta.draft) routes.push(meta.route)
            continue
          }
          routes.push(routeFromPath(contentDir, file, localeDirKeys))
        }
        for (const { version, files: vFiles } of versionFileLists) {
          for (const file of vFiles) {
            routes.push(versionFileRoute(localeDirKeys, version.prefix, version.dirAbs, file))
          }
        }
        // blog 合成路由（列表 / 标签）入册——语言切换与 hreflang 按最终形态判定
        if (bs.index !== undefined) {
          routes.push(...bs.index.listPages.keys(), ...bs.index.tagPages.keys())
        }
        return groupRoutesByLocale(routes, localeDirKeys)
      }

      // 版本切换下拉数据（配置了有效 versions 时每页计算；目标 URL 取自当前
      // 全量路由集合——主内容 + 版本页，回退链保证零死链）
      const versionDropdownEnabled = (config.versions?.items.length ?? 0) > 0
      const versionDropdownFor = async (route: string): Promise<LayoutInput['versionDropdown']> => {
        if (!versionDropdownEnabled) return undefined
        const grouped = await currentLocaleRoutes()
        const allRoutes = new Set(Object.values(grouped).flat())
        const items = computeVersionSwitchLinks(config, route, allRoutes)
        return {
          items,
          // 宿主 value = 当前路由所属版本那项的 value（与 SSR 归属判定同口径：
          // 路由本身就是那一项的目标集合），客户端 syncVersionDropdown 同口径重算
          current: items.find((entry) => entry.value === route)?.value ?? items[0]?.value ?? '/',
          prefixes: localVersionPrefixes(config),
          locales: [...localeDirKeys],
        }
      }

      // 渲染单个路由：md 走 markdown 管线，.html 自定义页原样放正文；
      // `.md` 后缀请求返回剥离 frontmatter 的 markdown 原文（对应 build 的每页镜像）。
      // 版本路由优先：首段（或语言段后）命中本地版本 prefix → 走版本目录渲染
      //（主扫描已排除版本目录子树，主逻辑不会扫到版本文件）
      const renderRoute = async (
        pathname: string,
      ): Promise<{
        body: string
        contentType: 'text/html' | 'text/markdown' | 'application/rss+xml'
        notFound: boolean
      } | null> => {
        const wantsMarkdown = pathname.endsWith('.md')
        const bs = await blogState()
        // blog RSS：/rss.xml 与 /<locale>/rss.xml（dev 即时构建；siteUrl 缺省不服务）
        if (bs.feedPath.size > 0 && typeof config.siteUrl === 'string') {
          const rssNorm = pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname
          for (const [localeKey, feedPath] of bs.feedPath) {
            if (rssNorm === feedPath) {
              const locale = locales.find((l) => l.key === localeKey)
              const body = buildRssFeed({
                siteTitle: locale?.title ?? config.title,
                siteDescription: locale?.description ?? config.description,
                siteUrl: config.siteUrl.replace(/\/+$/, ''),
                base: config.base,
                language: locale?.lang ?? config.lang ?? 'zh-CN',
                posts: bs.sorted.filter((post) => post.locale === localeKey),
                limit: config.blog!.rssLimit,
              })
              return { body, contentType: 'application/rss+xml', notFound: false }
            }
          }
        }
        // 版本页不写 .md 镜像（与 build 一致）：版本路由的 .md 后缀请求不服务
        if (
          wantsMarkdown &&
          resolveVersionRoute(config, ctx.configDir, pathname.replace(/\.md$/, '')) !== null
        ) {
          return null
        }
        const versionHit = resolveVersionRoute(config, ctx.configDir, pathname)
        if (versionHit !== null) {
          const file = resolveRouteFile(versionHit.dirAbs, versionHit.fileRoute)
          if (!file) return null
          const route = versionFileRoute(localeDirKeys, versionHit.prefix, versionHit.dirAbs, file)
          const locale = localeForRoute(locales, route)
          const versionConfig = buildVersionConfigView(config, versionHit.item)
          if (versionConfig === null) return null
          let page: RenderedPage
          // per-page env：markdown 页贯穿管线（插件 markdownIt 置标存活到渲染后），
          // .html 页空 env（插件置标不发生，pageHead 按「无标记」口径不注入）
          const pageEnv: Record<string, unknown> = {}
          // md 内联 module script 与主站页同口径：抽取 + 门禁 + 占位回填（H5）
          let inlineDevFiles: Array<{ url: string; stamp: string }> = []
          if (file.endsWith('.html')) {
            page = renderCustomHtmlPage(await readFile(file, 'utf8'), route, versionConfig, locale)
          } else {
            const extracted = await extractInlineDevFiles(
              route,
              await readFile(file, 'utf8'),
              contentDir,
              config.allowBarrelImport === true,
            )
            inlineDevFiles = extracted.files
            page = pipeline.render(extracted.source, route, locale, pageEnv)
          }
          const assets: PageAssets = devPageAssets()
          const pluginCtx: OaspressPluginContext = { config, configDir: ctx.configDir, route }
          const extraHead = await runTransformHeadHooks(config.plugins, pluginCtx)
          // 版本页面包屑 / 品牌链接指向版本首页（版本目录里有对应 index 才覆写，防死链）
          const homeFileRoute = locale.prefix === '' ? '/' : `/${locale.prefix.slice(1)}`
          const homeExists = resolveRouteFile(versionHit.dirAbs, homeFileRoute) !== null
          const homeCandidate = `${locale.prefix}/${versionHit.prefix}`
          const html = await runTransformHtmlHooks(
            renderLayout({
              ...page,
              config: versionConfig,
              assets,
              pager: buildPager(effectiveSidebar(locale, versionConfig), route),
              localeRoutes: await currentLocaleRoutes(),
              // 版本页不写 .md 镜像（与 build 一致），head 无 markdown alternate
              markdownHref: undefined,
              searchReady: config.search !== false,
              searchDev: config.search !== false,
              pageMeta: resolvePageMetaExtras(config, ctx.configDir, file),
              pluginHead,
              pluginPageHead: collectPluginPageHead(config.plugins, pageEnv),
              extraHead,
              homeHrefOverride: homeExists ? homeCandidate : undefined,
              versionDropdown: await versionDropdownFor(route),
            }),
            config.plugins,
            pluginCtx,
          )
          return {
            body: backfillInlineDevScripts(html, inlineDevFiles, config.base),
            contentType: 'text/html',
            notFound: false,
          }
        }
        // blog 合成页（列表 / 分页 / 标签）：无源文件生成路由，404 同款生成页模式
        if (bs.index !== undefined) {
          const blogNorm = pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname
          const listPage = bs.index.listPages.get(blogNorm)
          const tagPage = bs.index.tagPages.get(blogNorm)
          if (listPage !== undefined || tagPage !== undefined) {
            const locale = localeForRoute(locales, blogNorm)
            const fields = blogSyntheticLayoutFields(
              listPage ?? tagPage!,
              locale.title ?? config.title,
              locale.description ?? config.description ?? '',
              config.base,
              { prev: effectiveUiStrings(locale).pagerPrev, next: effectiveUiStrings(locale).pagerNext, nav: effectiveUiStrings(locale).pagerNavLabel },
            )
            const assets: PageAssets = devPageAssets()
            const pluginCtx: OaspressPluginContext = { config, configDir: ctx.configDir, route: blogNorm }
            const extraHead = await runTransformHeadHooks(config.plugins, pluginCtx)
            const html = await runTransformHtmlHooks(
              renderLayout({
                route: blogNorm,
                ...fields,
                config,
                assets,
                localeRoutes: await currentLocaleRoutes(),
                searchReady: config.search !== false,
                searchDev: config.search !== false,
                versionDropdown: await versionDropdownFor(blogNorm),
                pluginHead,
                pluginPageHead: collectPluginPageHead(config.plugins, {}),
                extraHead: [...feedLinkHeadOf(bs, blogNorm), ...extraHead],
              }),
              config.plugins,
              pluginCtx,
            )
            return { body: html, contentType: 'text/html', notFound: false }
          }
        }
        // `.md` 镜像请求先剥后缀再解析内容文件（resolveRouteFile 只剥 .html/.htm）。
        // blog 文章 slug 路由：按最终路由索引（文件路径路由在覆写下不可达，源文件经 meta.source 定位）
        const blogHit = bs.byRoute.get(
          pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname,
        )
        const file =
          blogHit !== undefined
            ? path.join(contentDir, blogHit.source)
            : resolveRouteFile(
                contentDir,
                wantsMarkdown ? pathname.replace(/\.md$/, '') : pathname,
              )
        if (!file) return null
        // 根 500.md 是错误页模板：显式 404（不渲染为普通页、也不落入 Vite 静态回退
        // 暴露 frontmatter 原文——与 build 同口径，/500 与 /500.md 都 404）
        if (path.relative(contentDir, file).replace(/\\/g, '/') === '500.md') {
          return { body: await notFoundHtml(), contentType: 'text/html', notFound: true }
        }
        const route = blogHit !== undefined ? blogHit.route : routeFromPath(contentDir, file, localeDirKeys)
        // slug 覆写文章的文件路径路由：与 build 单 canonical 口径对齐——页面类请求 404
        //（防「本地能开、线上 404」陷阱；.md 镜像按文件路径服务不受影响），
        // 覆写后的 canonical 路由经 blogHit 正常渲染
        if (blogHit === undefined && !wantsMarkdown) {
          const relSource = path.relative(contentDir, file).replace(/\\/g, '/')
          const canonical = bs.bySource.get(relSource)
          if (canonical !== undefined && canonical.route !== route) return null
        }
        const locale = localeForRoute(locales, route)
        if (wantsMarkdown && file.endsWith('.md')) {
          return {
            body: parseFrontmatter(await readFile(file, 'utf8')).body,
            contentType: 'text/markdown',
            notFound: false,
          }
        }
        let page: RenderedPage
        // per-page env（与版本页 / build 同口径）
        const pageEnv: Record<string, unknown> = {}
        // md 内联 module script 抽取（与 build 同口径 + 同门禁）：占位过境渲染；
        // 渲染后回填 node_modules/.oaspress-inline 下真实 .ts 文件地址——contentDir
        // 内真实文件走 Vite 完整管线（TS 变换 / import 分析），与 *-page.ts 的 dev
        // 服务形态同构；URL 带内容指纹 ?v=（node_modules 不在 Vite watcher 内，
        // 指纹换 URL 即换模块 key，强制重变换——防热更后拿到旧代码）
        let inlineDevFiles: Array<{ url: string; stamp: string }> = []
        if (file.endsWith('.html')) {
          page = renderCustomHtmlPage(await readFile(file, 'utf8'), route, config, locale)
        } else {
          const extracted = await extractInlineDevFiles(
            route,
            await readFile(file, 'utf8'),
            contentDir,
            config.allowBarrelImport === true,
          )
          inlineDevFiles = extracted.files
          page = pipeline.render(extracted.source, route, locale, pageEnv)
        }
        // blog 文章页（dev 含草稿渲染）：meta 块 + 日期序上下页（共享实现）+ 草稿 noindex
        const blogMeta = bs.byRoute.get(route)
        const tagBase = `${locale.prefix === '' ? '' : locale.prefix}/${config.blog?.dir ?? 'posts'}`
        const pager =
          blogMeta === undefined
            ? buildPager(effectiveSidebar(locale, config), route)
            : blogDateOrderedPager(blogMeta, bs.sorted)
        const assets: PageAssets = devPageAssets()
        // 插件钩子（与 build 全链路一致）：transformHead → renderLayout 注入 head
        // → transformHtml；ctx.configDir 用当代配置目录（热重载后闭包随代更新）
        const pluginCtx: OaspressPluginContext = { config, configDir: ctx.configDir, route }
        const extraHead = await runTransformHeadHooks(config.plugins, pluginCtx)
        const html = await runTransformHtmlHooks(
          renderLayout({
            ...page,
            config,
            assets,
            pager,
            blogPost:
              blogMeta === undefined
                ? undefined
                : { date: blogMeta.date, tags: blogMeta.tags, tagBase, draft: blogMeta.draft },
            noindex: blogMeta?.draft === true,
            localeRoutes: await currentLocaleRoutes(),
            // markdown 镜像 href 按真实源文件路径给出，与 build 落盘位置 / head alternate 一致
            markdownHref: file.endsWith('.md')
              ? `/${path.relative(contentDir, file).replace(/\\/g, '/')}`
              : undefined,
            // dev 搜索：入口可加载（索引由后台建，dev 中间件服务 /pagefind/*），
            // data-search-dev 让客户端在索引未就绪时不作永久失败
            searchReady: config.search !== false,
            searchDev: config.search !== false,
            pageMeta: resolvePageMetaExtras(config, ctx.configDir, file),
            pluginHead,
            pluginPageHead: collectPluginPageHead(config.plugins, pageEnv),
            extraHead: [...feedLinkHeadOf(bs, route), ...extraHead],
            versionDropdown: await versionDropdownFor(route),
          }),
          config.plugins,
          pluginCtx,
        )
        // 内联 module script 占位回填：node_modules/.oaspress-inline 真实文件地址
        // （SPA 重执行由 reviveScripts 承载，与 build 同语义）
        const bodyHtml = backfillInlineDevScripts(html, inlineDevFiles, config.base)
        return { body: bodyHtml, contentType: 'text/html', notFound: false }
      }

      // 404 布局（与 build 的 dist/404.html 同构：根路由、默认语言文案、无上下页、无面包屑）
      const notFoundHtml = async (): Promise<string> => {
        const t = effectiveUiStrings(locales[0]!)
        const assets: PageAssets = devPageAssets()
        // 404 页同样过插件钩子：ctx.route 固定 '/404'（与 build 口径一致）
        const pluginCtx: OaspressPluginContext = { config, configDir: ctx.configDir, route: '/404' }
        const extraHead = await runTransformHeadHooks(config.plugins, pluginCtx)
        return runTransformHtmlHooks(
          renderLayout({
            route: '/',
            title: t.notFoundTitle,
            description: '',
            headings: [],
            bodyHtml: '',
            config,
            assets,
            pager: { prev: null, next: null },
            localeRoutes: await currentLocaleRoutes(),
            // 与 build 的 404 同构：robots noindex
            noindex: true,
            // 404 页不存在于侧栏：不传激活值，任何侧栏条目都不高亮
            sidebarActive: '',
            // dev 404 同样给可用的搜索入口（索引随 dev 中间件可用）
            searchReady: config.search !== false,
            searchDev: config.search !== false,
            // 多版本站点：404 壳层同样渲染版本切换下拉（与 build 口径一致）
            versionDropdown: await versionDropdownFor('/404'),
            bodyOverride: [
              `<h1>404</h1>`,
              `<p class="docs-404-text">${t.notFoundText}</p>`,
              `<p><a href="${withBase(config.base, '/')}">${t.backHome}</a></p>`,
            ].join('\n'),
            // 插件 head：全站 head 注入（与 build 的 404 同口径）；404 无
            // markdown 渲染 env（空对象 → pageHead 按「无标记」口径不注入）
            pluginHead,
            pluginPageHead: collectPluginPageHead(config.plugins, {}),
            extraHead,
          }),
          config.plugins,
          pluginCtx,
        )
      }

      /* ── dev 站内搜索：后台轻量索引（临时目录）+ /pagefind/* 中间件 ──────────
       *
       * 启动（不阻塞 dev server 监听）把全部路由渲染成不带脚本资源的 HTML 写入
       * os.tmpdir() 下的临时目录，再用 Pagefind Node API 建索引到 `<临时目录>/pagefind`；
       * 中间件按请求从磁盘读文件返回（no-store，保证重建后客户端拿到新索引）。
       * 内容变更（md / html）→ 防抖 500ms 重建（重建串行排队，不并发跑 Pagefind）。
       * 重建未完成窗口期内客户端加载失败不置永久失败（data-search-dev + 「准备中」提示，
       * 见 assets/search.ts）。索引不落 dist、不污染 git；进程退出时清理临时目录，被裸杀遗留的孤儿目录由启动时 sweepStaleDevSearchDirs 清扫（见 dev-search-sweep.ts）。
       */

      const searchEnabled = config.search !== false
      const devSearchRoot = searchEnabled
        ? await mkdtemp(path.join(tmpdir(), SEARCH_TEMP_DIR_PREFIX))
        : null
      if (devSearchRoot !== null) {
        ctx.activeSearchDirs.add(devSearchRoot)
        // pid 存活标记：清扫器（dev-search-sweep.ts）删除前据此探活，防误删
        // 「空闲 > 1h 的活实例」；rm 递归清理会连带带走本文件，无需单独回收
        await writeFile(path.join(devSearchRoot, SEARCH_TEMP_PID_FILE), String(process.pid), 'utf8')
      }

      let genClosed = false

      const renderAllPagesForIndex = async (dir: string): Promise<void> => {
        if (genClosed) return
        await rm(dir, { recursive: true, force: true })
        if (genClosed) return
        await mkdir(dir, { recursive: true })
        // rm + mkdir 重建会连带清掉 pid 存活标记：立即补写（清扫器删除前据此探活，
        // 缺失会被按历史遗留目录处理，可能误删空闲长会话实例的目录）
        await writeFile(path.join(dir, SEARCH_TEMP_PID_FILE), String(process.pid), 'utf8')
        // dev 搜索索引保持只扫主内容（与 build 侧 llms 同口径：不把历史版本内容
        // 混进 dev 搜索；build 侧 Pagefind 对 dist 全站建索引覆盖版本页）
        const currentFiles = filterMainContentFiles(
          await scanContentFiles(contentDir),
          config,
          ctx.configDir,
        )
        const localeRoutes = await currentLocaleRoutes()
        const bs = await blogState()
        for (const file of currentFiles) {
          if (genClosed) return
          const relSource = path.relative(contentDir, file).replace(/\\/g, '/')
          // 根 500.md 是错误页模板（与 build 同口径）：不进搜索索引
          if (relSource === '500.md') continue
          // blog 投影：文章按 canonical 路由（slug 覆写折算后）入索引；draft 不进索引
          //（与 build 口径一致——dist 本就不含 draft，dev 索引同样排除）
          const blogMeta = bs.bySource.get(relSource)
          if (blogMeta?.draft === true) continue
          const route =
            blogMeta !== undefined ? blogMeta.route : routeFromPath(contentDir, file, localeDirKeys)
          const locale = localeForRoute(locales, route)
          const page = file.endsWith('.html')
            ? renderCustomHtmlPage(await readFile(file, 'utf8'), route, config, locale)
            : pipeline.render(await readFile(file, 'utf8'), route, locale)
          // 索引副本不带脚本资源（爬虫只读 HTML 正文与声明式属性）；
          // 这里刻意不跑插件 transformHead / transformHtml，也不注入插件
          // head（pluginHead / pluginPageHead）：本 renderLayout 仅产出
          // dev 搜索索引的内部 HTML 副本（写临时目录供 Pagefind 爬取建索引用），
          // 不是返回给用户的响应——用户页面走上方 renderRoute / notFoundHtml 已过
          // 钩子；给索引副本再注入横幅等装饰只会污染搜索摘要，无收益。
          const html = renderLayout({
            ...page,
            config,
            assets: { scripts: [], styles: [] },
            pager: buildPager(effectiveSidebar(locale, config), route),
            localeRoutes,
            searchReady: false,
          })
          const outFile =
            route === '/' ? path.join(dir, 'index.html') : path.join(dir, route, 'index.html')
          await mkdir(path.dirname(outFile), { recursive: true })
          if (genClosed) return
          await writeFile(outFile, html, 'utf8')
        }
      }

      const rebuildDevSearchIndex = async (): Promise<void> => {
        if (genClosed || !devSearchRoot) return
        const started = Date.now()
        try {
          await renderAllPagesForIndex(devSearchRoot)
          if (genClosed) return
          const created = await pagefind.createIndex()
          if (created.errors.length > 0 || !created.index) {
            throw new Error(created.errors.join('；') || '未知原因（未返回索引实例）')
          }
          if (genClosed) return
          const added = await created.index.addDirectory({ path: devSearchRoot })
          if (added.errors.length > 0) throw new Error(added.errors.join('；'))
          if (genClosed) return
          const written = await created.index.writeFiles({
            outputPath: path.join(devSearchRoot, 'pagefind'),
          })
          if (written.errors.length > 0) throw new Error(written.errors.join('；'))
          await pagefind.close().catch(() => {})
          if (!genClosed) {
            devServer.config.logger.info(
              `oaspress dev search: indexed ${added.page_count} pages（${Date.now() - started}ms）`,
              { timestamp: true },
            )
          }
        } finally {
          // 若任务执行途中本代被 close（devSearchRoot 已被回收目录可能又被本任务重建），兜底确保不残留
          if (genClosed && devSearchRoot) {
            await rm(devSearchRoot, { recursive: true, force: true }).catch(() => {})
          }
        }
      }

      // 跨代共享串行队列（pagefind 是模块级单例服务，多代重建必须串行，不可并发 createIndex/close）
      const enqueueSearchRebuild = (): void => {
        if (genClosed || !devSearchRoot) return
        enqueueGlobalSearchJob(rebuildDevSearchIndex).catch((error) => {
          if (!genClosed) {
            devServer.config.logger.warn(
              `dev 搜索索引重建失败（将在下次内容变更后重试）：${error instanceof Error ? error.message : String(error)}`,
              { timestamp: true },
            )
          }
        })
      }

      let searchDebounceTimer: NodeJS.Timeout | null = null
      const scheduleSearchRebuild = (): void => {
        if (genClosed || !devSearchRoot) return
        if (searchDebounceTimer !== null) clearTimeout(searchDebounceTimer)
        searchDebounceTimer = setTimeout(() => {
          searchDebounceTimer = null
          enqueueSearchRebuild()
        }, 500)
      }

      // /pagefind/* 静态服务（临时目录里的索引产物；no-store 保证重建后客户端拿到新索引）
      const PAGEFIND_MIME: Record<string, string> = {
        '.js': 'text/javascript; charset=utf-8',
        '.mjs': 'text/javascript; charset=utf-8',
        '.css': 'text/css; charset=utf-8',
        '.json': 'application/json; charset=utf-8',
        '.wasm': 'application/wasm',
        '.pf_meta': 'application/octet-stream',
        '.pf_index': 'application/octet-stream',
        '.pf_fragment': 'application/octet-stream',
      }
      const searchIndexMiddleware: Connect.NextHandleFunction = (req, res, next) => {
        if (req.method !== 'GET' || devSearchRoot === null) {
          next()
          return
        }
        const pathname = decodeRequestPathname(req.url ?? '/')
        if (pathname === null) {
          res.statusCode = 400
          res.setHeader('Content-Type', 'text/plain; charset=utf-8')
          res.end('Bad Request')
          return
        }
        if (!pathname.startsWith('/pagefind/')) {
          next()
          return
        }
        void (async () => {
          // pathname 已经安全解码过一次，这里直接截取不再二次解码
          const rel = pathname.slice('/pagefind/'.length)
          const base = path.join(devSearchRoot, 'pagefind')
          const filePath = path.resolve(base, rel)
          // 防目录穿越：解析结果必须落在索引目录内
          if (filePath !== base && !filePath.startsWith(base + path.sep)) {
            res.statusCode = 403
            res.end('Forbidden')
            return
          }
          try {
            const data = await readFile(filePath)
            const ext = path.extname(filePath).toLowerCase()
            res.setHeader('Content-Type', PAGEFIND_MIME[ext] ?? 'application/octet-stream')
            res.setHeader('Cache-Control', 'no-store')
            res.end(data)
          } catch {
            res.statusCode = 404
            res.setHeader('Content-Type', 'text/plain; charset=utf-8')
            res.end('pagefind index not ready')
          }
        })().catch(() => {
          // 兜底捕获任何意外异常，绝不产生未处理拒绝（Node 下未处理拒绝会终止 dev 进程）
          if (!res.writableEnded) {
            res.statusCode = 500
            res.setHeader('Content-Type', 'text/plain; charset=utf-8')
            res.end('Internal Server Error')
          }
        })
      }

      // dev 首帧样式（先于 markdown 路由处理）
      const docsCssMiddleware: Connect.NextHandleFunction = (req, res, next) => {
        if (req.method !== 'GET') {
          next()
          return
        }
        const pathname = decodeRequestPathname(req.url ?? '/')
        if (pathname === null) {
          res.statusCode = 400
          res.setHeader('Content-Type', 'text/plain; charset=utf-8')
          res.end('Bad Request')
          return
        }
        if (pathname !== '/docs.css') {
          next()
          return
        }
        void (async () => {
          const themeCss = await readFile(themeCssPath, 'utf8')
          const optionalCss = await Promise.all(
            optionalThemeCssPaths.map(async (file) => await readFile(file, 'utf8')),
          )
          const baselineCss = await readFile(baselineCssPath, 'utf8')
          const parts = [themeCss, ...optionalCss, baselineCss]
          // 站点覆写层可选：存在才拼（排在基线之后，同名选择器天然覆盖）
          if (existsSync(siteCssPath)) parts.push(await readFile(siteCssPath, 'utf8'))
          res.setHeader('Content-Type', 'text/css; charset=utf-8')
          res.setHeader('Cache-Control', 'no-store')
          res.end(parts.join('\n'))
        })().catch((error) => {
          res.statusCode = 500
          res.setHeader('Content-Type', 'text/plain; charset=utf-8')
          res.end(`样式合成失败：${error instanceof Error ? error.message : String(error)}`)
        })
      }

      // 插件静态资产（publicAssets）：dev 下按请求直接从 from 目录读文件，
      // 与 build「拷贝到产物根 to 子路径」同 URL 口径（/<to>/*）；no-store 与
      // pagefind 中间件同策略（进程内直读磁盘，无需缓存协商）。plugins 为空
      // 时直通零开销。挂在 base 剥前缀之后——带 base 部署时请求已还原为核心路径。
      const PLUGIN_ASSET_MIME: Record<string, string> = {
        '.css': 'text/css; charset=utf-8',
        '.js': 'text/javascript; charset=utf-8',
        '.mjs': 'text/javascript; charset=utf-8',
        '.html': 'text/html; charset=utf-8',
        '.json': 'application/json; charset=utf-8',
        '.txt': 'text/plain; charset=utf-8',
        '.xml': 'application/xml; charset=utf-8',
        '.svg': 'image/svg+xml',
        '.png': 'image/png',
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.gif': 'image/gif',
        '.webp': 'image/webp',
        '.ico': 'image/x-icon',
        '.woff': 'font/woff',
        '.woff2': 'font/woff2',
        '.ttf': 'font/ttf',
        '.otf': 'font/otf',
        '.map': 'application/json; charset=utf-8',
      }
      const pluginAssetsMiddleware: Connect.NextHandleFunction = (req, res, next) => {
        if (req.method !== 'GET' || pluginAssets.length === 0) {
          next()
          return
        }
        const pathname = decodeRequestPathname(req.url ?? '/')
        if (pathname === null) {
          res.statusCode = 400
          res.setHeader('Content-Type', 'text/plain; charset=utf-8')
          res.end('Bad Request')
          return
        }
        const hit = pluginAssets.find(({ to }) => pathname === `/${to}` || pathname.startsWith(`/${to}/`))
        if (hit === undefined) {
          next()
          return
        }
        void (async () => {
          // 剥 `/<to>/` 前缀得到相对路径；防目录穿越：解析结果必须落在 from 目录内
          const rel = pathname.slice(`/${hit.to}`.length + 1)
          const base = path.resolve(ctx.configDir, hit.from)
          const filePath = path.resolve(base, rel)
          if (filePath !== base && !filePath.startsWith(base + path.sep)) {
            res.statusCode = 403
            res.end('Forbidden')
            return
          }
          try {
            const data = await readFile(filePath)
            const ext = path.extname(filePath).toLowerCase()
            res.setHeader('Content-Type', PLUGIN_ASSET_MIME[ext] ?? 'application/octet-stream')
            res.setHeader('Cache-Control', 'no-store')
            res.end(data)
          } catch {
            res.statusCode = 404
            res.setHeader('Content-Type', 'text/plain; charset=utf-8')
            res.end('plugin asset not found')
          }
        })().catch(() => {
          // 兜底捕获任何意外异常，绝不产生未处理拒绝（Node 下未处理拒绝会终止 dev 进程）
          if (!res.writableEnded) {
            res.statusCode = 500
            res.setHeader('Content-Type', 'text/plain; charset=utf-8')
            res.end('Internal Server Error')
          }
        })
      }

      // llms / SEO 发现文件：dev 按请求动态生成（与 build 写入 dist 的静态产出一致）；
      // robots.txt 始终可取；sitemap.xml 依赖 config.siteUrl，缺省返回 404
      const discoveryMiddleware: Connect.NextHandleFunction = (req, res, next) => {
        void (async () => {
          if (req.method !== 'GET') {
            next()
            return
          }
          const pathname = decodeRequestPathname(req.url ?? '/')
          if (pathname === null) {
            res.statusCode = 400
            res.setHeader('Content-Type', 'text/plain; charset=utf-8')
            res.end('Bad Request')
            return
          }
          const siteUrl = config.siteUrl ? normalizeSiteUrl(config.siteUrl) : undefined
          const notFound = (text: string): void => {
            res.statusCode = 404
            res.setHeader('Content-Type', 'text/plain; charset=utf-8')
            res.end(text)
          }
          if (pathname === '/robots.txt') {
            res.setHeader('Content-Type', 'text/plain; charset=utf-8')
            res.setHeader('Cache-Control', 'no-store')
            res.end(buildRobotsTxt(siteUrl, config.base))
            return
          }
          if (pathname === '/sitemap.xml') {
            if (!siteUrl) {
              notFound('sitemap.xml 需要 config.siteUrl（构建期才会产出该文件）')
              return
            }
            // 与 build 一致：主内容 + 本地版本页全部真实路由都进 sitemap
            //（版本目录近期有增删时先刷新清单再读，保证路由集不过期）。
            // blog 投影：文章按 canonical 路由（slug 覆写折算后）入册、draft 不入册；
            // 合成路由（列表第 1 页 + 标签页）入册，分页页不入（canonical 集中第 1 页）
            await ensureVersionListsFresh()
            const bs = await blogState()
            const mainRoutes = filterMainContentFiles(
              await scanContentFiles(contentDir),
              config,
              ctx.configDir,
            ).map((file) => {
              const rel = path.relative(contentDir, file).replace(/\\/g, '/')
              // 根 500.md 是错误页模板（与 build 同口径排除）
              if (rel === '500.md') return null
              const meta = bs.bySource.get(rel)
              if (meta === undefined) return routeFromPath(contentDir, file, localeDirKeys)
              return meta.draft ? null : meta.route
            }).filter((route): route is string => route !== null)
            for (const { version, files: vFiles } of versionFileLists) {
              for (const file of vFiles) {
                mainRoutes.push(versionFileRoute(localeDirKeys, version.prefix, version.dirAbs, file))
              }
            }
            if (bs.index !== undefined) {
              mainRoutes.push(
                ...[...bs.index.listPages.keys()].filter((route) => !/\/page\/\d+$/.test(route)),
                ...bs.index.tagPages.keys(),
              )
            }
            res.setHeader('Content-Type', 'application/xml; charset=utf-8')
            res.setHeader('Cache-Control', 'no-store')
            res.end(buildSitemapXml(mainRoutes, siteUrl, config.base))
            return
          }
          if (pathname === '/llms.txt' || pathname === '/llms-full.txt') {
            // 与 build 一致：llms 只聚焦当前主版本内容（版本页不混入）
            const currentFiles = filterMainContentFiles(
              await scanContentFiles(contentDir),
              config,
              ctx.configDir,
            )
            const listEntries: Array<{ route: string; title: string; description: string }> = []
            const fullEntries: Array<{
              route: string
              title: string
              description: string
              markdown: string
            }> = []
            const bs = await blogState()
            for (const file of currentFiles) {
              const fileRoute = routeFromPath(contentDir, file, localeDirKeys)
              // 根 500.md 是错误页模板（与 build 同口径排除）
              if (path.relative(contentDir, file).replace(/\\/g, '/') === '500.md') continue
              // blog 投影：canonical 路由 + draft 排除（与 build 的 llms 口径一致）
              const meta = bs.bySource.get(path.relative(contentDir, file).replace(/\\/g, '/'))
              if (meta?.draft === true) continue
              const route = meta !== undefined ? meta.route : fileRoute
              const locale = localeForRoute(locales, route)
              const source = await readFile(file, 'utf8')
              if (file.endsWith('.html')) {
                const page = renderCustomHtmlPage(source, route, config, locale)
                listEntries.push({ route, title: page.title, description: page.description })
              } else {
                const page = pipeline.render(source, route, locale)
                listEntries.push({ route, title: page.title, description: page.description })
                fullEntries.push({
                  route,
                  title: page.title,
                  description: page.description,
                  markdown: stripFrontmatter(source),
                })
              }
            }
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
                      : (route: string) =>
                          route === locale.prefix || route.startsWith(locale.prefix + '/'),
                }))
              : undefined
            res.setHeader('Content-Type', 'text/plain; charset=utf-8')
            res.setHeader('Cache-Control', 'no-store')
            // 「其他」分组文案与 build/serve 同口径（effectiveUiStrings 覆写生效）
            const llmsOtherLabel = effectiveUiStrings(locales[0]!).otherGroup
            res.end(
              pathname === '/llms.txt'
                ? buildLlmsTxt(config, listEntries, sections, llmsOtherLabel)
                : buildLlmsFullTxt(config, fullEntries, sections, llmsOtherLabel),
            )
            return
          }
          next()
        })().catch((error) => {
          res.statusCode = 500
          res.setHeader('Content-Type', 'text/plain; charset=utf-8')
          res.end(`发现文件生成失败：${error instanceof Error ? error.message : String(error)}`)
        })
      }

      // 路由渲染：页面请求未命中返回 404 页，
      // 资源请求（带扩展名且非 .html）交给后续中间件
      const routeMiddleware: Connect.NextHandleFunction = (req, res, next) => {
        // Vite 内部 / 模块请求直接放行，交还 Vite 内部中间件（避免白跑渲染或误返 404）
        if (req.method === 'GET' && isViteInternalRequest(req.url ?? '/')) {
          next()
          return
        }
        void (async () => {
          const pathname = decodeRequestPathname(req.url ?? '/')
          // 畸形 % 序列（解码失败）与反斜杠 / NUL（Windows 分隔符逃逸源头）→ 400
          if (pathname === null || pathname.includes('\0') || pathname.includes('\\')) {
            res.statusCode = 400
            res.setHeader('Content-Type', 'text/plain; charset=utf-8')
            res.end('Bad Request')
            return
          }
          const page = await renderRoute(pathname)
          if (page) {
            // notFound 标记（如被排除的 500.md 模板请求）→ 404 状态 + 404 页
            res.statusCode = page.notFound ? 404 : 200
            res.setHeader('Content-Type', `${page.contentType}; charset=utf-8`)
            res.setHeader('Cache-Control', 'no-store')
            res.end(page.body)
            return
          }
          if (!isPageRequest(pathname)) {
            next()
            return
          }
          res.statusCode = 404
          res.setHeader('Content-Type', 'text/html; charset=utf-8')
          res.end(await notFoundHtml())
        })().catch((error) => {
          res.statusCode = 500
          res.setHeader('Content-Type', 'text/plain; charset=utf-8')
          res.end(`页面渲染失败：${error instanceof Error ? error.message : String(error)}`)
        })
      }


      // 内容变更（md / 自定义 HTML）→ 自定义 HMR 事件：客户端对当前路由原地换内容
      // （保留滚动位置与焦点），不整页刷新；同一瞬间的多文件变更合并为一次通知（120ms）。
      // 变更引入新高亮语言时在发送事件前动态补载（客户端拉到的新 HTML 直接带高亮）。
      // 站点样式 / 配置等结构性变更仍走整页刷新（Vite 对入口虚拟模块 import 的
      // site.css 有原生 CSS 热替换，此处 full-reload 兜底覆盖 /docs.css 合成样式路径）。
      const contentChangedPaths = new Set<string>()
      let contentNotifyTimer: NodeJS.Timeout | null = null

      /**
       * 防抖到期后的异步 flush：先补载变更文件里新增的高亮语言（任何补载异常
       * 都不阻塞热更新），再推送内容热更新事件并防抖重建搜索索引。补载必须在
       * ws.send 之前完成——客户端收到事件拉新 HTML 时，服务端渲染的直接就是
       * 新语言的高亮结果。异步补载期间新进来的变更由 notifyContentChanged
       * 另起定时器触发下一轮 flush，不丢通知。
       */
      const flushContentChanged = async (): Promise<void> => {
        if (genClosed) return
        const paths = [...contentChangedPaths]
        contentChangedPaths.clear()
        const candidateLangs = new Set<string>()
        for (const file of paths) {
          if (!file.endsWith('.md')) continue
          try {
            for (const lang of collectLanguages([await readFile(file, 'utf8')])) {
              candidateLangs.add(lang)
            }
          } catch {
            // 文件读取失败（如已被删除）：跳过该文件，不影响本次热更新通知
          }
        }
        if (candidateLangs.size > 0) {
          try {
            const added = await pipeline.ensureLanguagesLoaded([...candidateLangs])
            // await 期间本代可能已被 server.close 关闭：不再向已关闭的 ws 发事件
            if (genClosed) return
            if (added.length > 0) {
              devServer.config.logger.info(
                `oaspress: 已动态补载高亮语言 ${added.join(', ')}（无需重启 dev）`,
                { timestamp: true },
              )
            }
          } catch {
            // 补载整体异常不阻塞内容热更新（未加载语言保持纯文本回退）
          }
        }
        if (genClosed) return
        devServer.ws.send({ type: 'custom', event: 'oaspress:content-changed', data: {} })
        invalidateBlogState()
        scheduleSearchRebuild()
      }

      const notifyContentChanged = (): void => {
        if (genClosed) return
        if (contentNotifyTimer !== null) clearTimeout(contentNotifyTimer)
        contentNotifyTimer = setTimeout(() => {
          // 触发即置空句柄：异步补载期间新进来的变更能另起定时器，不丢后续通知
          contentNotifyTimer = null
          if (genClosed) return
          void flushContentChanged().catch(() => {
            // flush 内部已逐段兜底；此处仅防未捕获 rejection
          })
        }, 120)
      }

      // markdown / 自定义页内容变更 → 内容热更新事件 + 防抖重建搜索索引；
      // 站点样式变更 → 整页刷新（构建产物目录里的变更忽略）
      const onWatch = (changed: string): void => {
        if (genClosed) return
        const normalized = path.normalize(changed)
        if (normalized.includes(`${path.sep}dist${path.sep}`) || normalized.includes(`${path.sep}node_modules${path.sep}`)) {
          return
        }
        if (normalized === siteCssPath) {
          devServer.ws.send({ type: 'full-reload' })
          return
        }
        if (changed.endsWith('.md') || changed.endsWith('.html')) {
          // 版本目录内的内容增删使版本文件清单过期：标记脏，下次取路由集
          //（data-routes / hreflang / 版本下拉目标 / sitemap）前重扫
          const normalizedChanged = path.normalize(changed)
          for (const { version } of versionFileLists) {
            if (isInsideDir(normalizedChanged, version.dirAbs)) {
              versionListsDirty = true
              break
            }
          }
          contentChangedPaths.add(changed)
          notifyContentChanged()
        }
      }
      devServer.watcher.on('change', onWatch)
      // chokidar 初始扫描会对既有文件补发一轮 'add'：启动快照里的文件补发 add
      // 不算「新增内容页」（否则 dev 启动即多发一次热更新事件 + 多跑一次索引重建）。
      // 快照之外的新文件一律正常处理——不按 chokidar ready 事件 / 固定时长兜底门控
      //（ready 触发时机不稳定，时间窗门控会把启动后头几秒内真正新建文件的 add
      // 整个丢掉，语言补载与热更新都不发生）。
      const onAdd = (changed: string): void => {
        if (genClosed) return
        if (initialContentFiles.has(path.normalize(changed))) return
        onWatch(changed)
      }
      devServer.watcher.on('add', onAdd)
      // 删除内容文件同样通知（当前路由可能已不存在 → 客户端回退整页刷新）；
      // 同时把删除路径移出启动快照：删后以同名路径重建的 add 不得再被快照吞掉
      const onUnlink = (changed: string): void => {
        if (genClosed) return
        initialContentFiles.delete(path.normalize(changed))
        onWatch(changed)
      }
      devServer.watcher.on('unlink', onUnlink)


      if (devSearchRoot !== null) enqueueSearchRebuild()

      // 配置文件与其本地依赖可能位于 contentDir 之外，全部显式挂到当代 watcher（随本代关闭自动解绑）；
      // 本地版本目录同样显式挂载（版本 .md / .html 变更走同一内容热更新链路）
      for (const p of [ctx.configFilePath, ...ctx.configDeps]) devServer.watcher.add(p)
      for (const { version } of versionFileLists) devServer.watcher.add(version.dirAbs)

      // 本代资源回收：当代 watcher 关闭（devServer.close 重启或主动关闭）时清理定时器、临时索引与高亮器
      const cleanupGeneration = (): void => {
        if (genClosed) return
        genClosed = true
        if (searchDebounceTimer !== null) clearTimeout(searchDebounceTimer)
        if (contentNotifyTimer !== null) clearTimeout(contentNotifyTimer)
        if (devSearchRoot !== null) {
          ctx.activeSearchDirs.delete(devSearchRoot)
          try {
            rmSync(devSearchRoot, { recursive: true, force: true })
          } catch {
            // 清理失败不阻塞关闭
          }
        }
        void Promise.resolve(highlighter.dispose()).catch(() => {})
      }
      devServer.watcher.once('close', cleanupGeneration)

      // ── 子路径部署前缀中间件（仅 config.base 配置时挂载，最先执行）────────
      // 把带 base 前缀的请求 URL 剥回核心路由再交给后续全部既有中间件
      // （/docs.css / sitemap / .md 镜像 / pagefind / 路由渲染零改动工作）：
      // - `/` 与 base 无尾斜杠形态（`/oaspress`）→ 302 到 `<base>/`（本机预览防迷路）；
      // - base 下的路径 → 改写 req.url 剥前缀后放行（含 Vite 内部 /@id/ 等经前缀的请求）；
      // - 不在 base 下的页面类请求 → 302 到带前缀路径（防呆：页面内链接统一带前缀，
      //   手输旧地址自动归位）；资源类请求放行交后续静态逻辑 404。
      // Vite 内部路径（/@vite/ /@id/ /node_modules/ 等，浏览器从根请求）直接放行，
      // 不被重定向拦截；`/pagefind/*` 无前缀请求同样放行（兼容不带前缀的索引加载）。
      const siteBase = config.base
      const basePrefixMiddleware: Connect.NextHandleFunction = (req, res, next) => {
        if (siteBase === undefined || (req.method !== 'GET' && req.method !== 'HEAD')) {
          next()
          return
        }
        const rawUrl = req.url ?? '/'
        // Vite 内部 / 模块请求（浏览器从根发起）直接放行，交还 Vite 内部中间件
        if (isViteInternalRequest(rawUrl)) {
          next()
          return
        }
        const parsed = new URL(rawUrl, 'http://localhost')
        // parsed.pathname 为 WHATWG 编码后的纯 ASCII 形式：写回 req.url 让下游只解码一次，
        // 拼 Location 响应头也不会塞入未编码非 ASCII 触发 ERR_INVALID_CHAR
        const rawPath = parsed.pathname
        if (decodeRequestPathname(rawPath) === null) {
          next() // 畸形 % 序列由路由中间件统一回 400
          return
        }
        const noSlash = baseNoSlash(siteBase)
        const redirect = (location: string): void => {
          res.statusCode = 302
          res.setHeader('Location', location)
          res.end()
        }
        if (rawPath === '/' || rawPath === noSlash) {
          redirect(`${siteBase}${parsed.search}`)
          return
        }
        if (rawPath.startsWith(siteBase)) {
          // siteBase 以 / 结尾：slice 后重新补前导 /（'/' 或 '/guide/a'），不在此解码
          const strippedRaw = `/${rawPath.slice(siteBase.length)}`
          req.url = `${strippedRaw}${parsed.search}`
          next()
          return
        }
        // 不在 base 下：/pagefind/* 无前缀请求放行（兼容索引以根路径加载的场景）
        if (rawPath.startsWith('/pagefind/')) {
          next()
          return
        }
        if (isPageRequest(rawPath)) {
          redirect(`${withBase(siteBase, rawPath)}${parsed.search}`)
          return
        }
        next() // 资源类请求交后续静态逻辑（通常 404）
      }

      // configureServer 函数体内注册 = 前置中间件：抢在 Vite 内部静态文件服务之前
      devServer.middlewares.use(basePrefixMiddleware)
      devServer.middlewares.use(pluginAssetsMiddleware)
      devServer.middlewares.use(docsCssMiddleware)
      devServer.middlewares.use(discoveryMiddleware)
      devServer.middlewares.use(searchIndexMiddleware)
      devServer.middlewares.use(routeMiddleware)
    },
    // 在插件 hotUpdate 阶段判定配置文件或其本地依赖文件变更 → 调 restartServer
    async hotUpdate({ file }) {
      // Vite 对 client 与 ssr 环境各调一次 hotUpdate，只在 client 环境处理避免重复触发/重复告警
      if (this.environment.name !== 'client') return
      const toPosix = (p: string): string => p.split(String.fromCharCode(92)).join('/')
      const norm = toPosix(file)
      const cfgNorm = toPosix(ctx.configFilePath)
      const deps = new Set(ctx.configDeps.map(toPosix))
      if (norm !== cfgNorm && !deps.has(norm)) return
      this.environment.logger.info(
        `${path.relative(process.cwd(), file)} changed, restarting server...`,
        { clear: true, timestamp: true },
      )
      ctx.requestRestart()
      // 返回空列表，阻止 Vite 对配置文件再发默认 HMR 更新
      return []
    },
  }

  return createServer({
    root: contentDir,
    appType: 'custom',
    // oaspress 自管配置：不加载内容根下的 vite.config（与 ssg build / serve 同口径，
    // 三态一致——dev 曾会隐式加载，行为不对称）
    configFile: false,
    // host 经 normalizeLoopbackBind 归一后恒为非空字面量（缺省 / '' / 'localhost'
    // → '127.0.0.1'）：显式写 server.host，监听地址确定为 IPv4 回环，不再依赖 Vite
    // 缺省 'localhost' 的双栈解析（Linux 容器里 127.0.0.1 / ::1 不确定，与探测跨
    // 地址不回退会让 CI 连接失败）
    server: { port, strictPort: true, host },
    plugins: [
      sitePlugin,
      createClientPlugin({ contentDir, clientScripts: collectPluginClientScripts(config.plugins) }),
    ],
  })
}

/**
 * 配置是否含函数型扩展字段（`markdown.config` 与 `plugins` 数组）。
 * JSON.stringify 会静默丢弃函数字段——只改函数体保存时序列化结果不变，若照走
 * JSON 相等去重会误判「配置未变」跳过重载，函数型配置因此永不参与该去重分支。
 */
function hasFunctionConfig(cfg: DocsConfig): boolean {
  if (Boolean(cfg.markdown?.config)) return true
  return Array.isArray(cfg.plugins) && cfg.plugins.length > 0
}

/**
 * 启动 dev server（长驻进程，启动即返回；进程内 close + recreate 配置热重载）：
 * - 重读配置失败只输出告警并保留当前 server 继续服务；
 * - 成功后经 restartPromise 合并并发触发，关闭旧 server 后按新 config 全新创建并监听（contentDir / host 变更同样生效）；
 * - 新配置应用失败（如非法 host）：回滚按上一份可用配置与依赖清单重建，保留可用服务（「失败保留旧服务」）；
 * - 首次启动监听失败（端口占用 / 无效 host）：抛带处置建议的中文错误，CLI 以非零码退出；
 * - CLI --host / --port 显式传入时优先于配置（port 不来自配置字段）。
 */
export async function startDevServer(options: {
  config: ResolvedDocsConfig
  configDir: string
  port?: number
  host?: string
  configPath?: string
  configDeps?: string[]
}): Promise<ViteDevServer> {
  const { configDir } = options
  const port = options.port ?? 4180
  const configPath = path.resolve(options.configPath ?? path.join(configDir, 'oaspress.config.ts'))

  let config = options.config
  let configDeps = options.configDeps?.length ? options.configDeps : [configPath]
  let server!: ViteDevServer
  let restartPromise: Promise<void> | undefined
  let restartQueued = false
  let stopped = false
  const activeSearchDirs = new Set<string>()

  // 启动清扫：历史进程被裸杀（测试 / 用户强杀绕过 devServer.close 与 process exit
  // 两个清理钩）会在 tmpdir 遗留 oaspress-search-* 孤儿索引目录并持续堆积。每次
  // dev 进程启动 best-effort 清一次（时龄阈值 + pid 存活双闸门防误删并发运行实例；
  // 单目录删除失败只记录不阻塞启动）
  const sweep = await sweepStaleDevSearchDirs()
  console.log(
    `oaspress dev：清扫陈旧搜索临时目录 ${sweep.removed.length} 个` +
      (sweep.failed.length > 0
        ? `（${sweep.failed.length} 个删除失败已跳过：${sweep.failed
            .slice(0, 3)
            .map((f) => `${f.dir}（${f.reason}）`)
            .join('、')}）`
        : ''),
  )

  process.once('exit', () => {
    for (const dir of activeSearchDirs) {
      try {
        rmSync(dir, { recursive: true, force: true })
      } catch {
        // 退出路径尽力清理
      }
    }
    activeSearchDirs.clear()
  })

  async function createDevServer(isRestart: boolean): Promise<void> {
    // 回环归一：缺省 / '' / 'localhost'（config.host 与 CLI --host 同口径）统一绑
    // 字面量 127.0.0.1（监听确定、与测试探测同侧；打印给用户的 URL 仍显示 localhost，
    // 浏览器自带回环回退）；rawHost 保留原始值，供「用户显式选择了非缺省地址」判断
    const rawHost = options.host ?? config.host
    const host = normalizeLoopbackBind(rawHost)
    server = await createSiteViteServer(config, {
      configDir,
      port,
      host,
      configFilePath: configPath,
      configDeps,
      activeSearchDirs,
      requestRestart: () => {
        void restartServer()
      },
    })
    await server.listen(undefined, isRestart)
    // 配置重载代（isRestart）：server 重启窗口内浏览器可能已直接重连新 server，
    // 用 Vite ws 原生 bufferedMessage 机制在重启后补发一次整页刷新——无客户端时缓存，
    // 首个 HMR 连接建立（收完 connected）后送达并清空，不会触发二次刷新循环
    if (isRestart) {
      server.ws.send({ type: 'full-reload' })
    }
    server.config.logger.info(`oaspress dev → http://localhost:${port}/`, { timestamp: true })
    // 显式指定监听地址时补充可访问地址提示（上面那行原样保留，便于既有解析与习惯；
    // 缺省 / '' / 'localhost' 归一为回环默认不算显式地址，不额外提示）
    if (host === '0.0.0.0' || host === '::') {
      server.printUrls()
    } else if (rawHost !== undefined && rawHost !== '' && rawHost !== 'localhost') {
      server.config.logger.info(`oaspress dev 监听地址 → http://${host}:${port}/`, { timestamp: true })
    }
    if (isRestart) {
      server.config.logger.info('oaspress: 配置已重载，dev server 已按新配置重建', { timestamp: true })
    }
  }

  function restartServer(): Promise<void> {
    if (restartPromise) {
      restartQueued = true
      return restartPromise
    }
    restartPromise = (async () => {
      try {
        do {
          restartQueued = false
          let loaded
          try {
            loaded = await loadConfig(configPath, configDir)
          } catch (error) {
            // 重读配置失败不关闭当前 server、不刷新页面，保留旧服务继续运行
            server.config.logger.warn(
              `oaspress: 配置解析失败，保留当前运行中的服务（修正保存后自动重载）：${error instanceof Error ? error.message : String(error)}`,
              { timestamp: true },
            )
            continue
          }
          if (stopped || !server.httpServer?.listening) return
          const nextConfigDeps = loaded.dependencies?.length ? loaded.dependencies : [configPath]
          // 同刻多文件连续保存去重：重读结果与当前生效配置一致时仅补齐监听依赖，
          // 不重复重建 server 与刷新页面。含函数型扩展字段（markdown.config 等）时
          // JSON 序列化丢失函数引用、无法证明「函数体未变」，永不走该跳过分支
          if (!hasFunctionConfig(loaded.config) && !hasFunctionConfig(config) && JSON.stringify(loaded.config) === JSON.stringify(config)) {
            configDeps = nextConfigDeps
            for (const p of configDeps) server.watcher.add(p)
            continue
          }
          // 新配置存在版本 prefix 与主内容路由段冲突：保留当前运行中的服务（不关闭
          // 旧 server、不修改当前生效 config），输出警告等用户修正保存后自动重载；
          // 注意必须放在上面「配置相等跳过」之后、下方 `config = loaded.config` 之前
          const nextPaths = resolvePaths(loaded.config, configDir)
          let nextMainFiles: string[] | null = null
          try {
            nextMainFiles = filterMainContentFiles(
              await scanContentFiles(nextPaths.contentDir),
              loaded.config,
              configDir,
            )
          } catch {
            // 新 contentDir 本身不可扫描（不存在等）：不做冲突检查，交由下方常规
            // 重建路径按原有行为处理，不让本检查引入新的未处理拒绝
          }
          if (nextMainFiles !== null) {
            const nextConflicts = findMainVersionRouteConflicts(nextMainFiles, nextPaths.contentDir, loaded.config)
            if (nextConflicts.length > 0) {
              server.config.logger.warn(
                'oaspress: 版本前缀与主内容路由冲突，保留当前运行中的服务（修正后自动重载）：' + nextConflicts.join('、'),
                { timestamp: true },
              )
              // 新配置新增的本地依赖文件仍需纳入 watcher：用户改依赖文件修正冲突时可自动重载
              configDeps = nextConfigDeps
              for (const p of configDeps) server.watcher.add(p)
              continue
            }
          }
          // 新配置应用失败（非法 host / 端口被外部进程占用等）：旧 server 已关闭，
          // 回滚到上一份可用配置与依赖清单重建，保住「失败保留旧服务」承诺；回滚也
          // 失败（如端口被外部占用）→ 友好报错并以非零码退出（此时已无服务可保留）
          const previousConfig = config
          const previousConfigDeps = configDeps
          config = loaded.config
          configDeps = nextConfigDeps
          try {
            await server.close()
            await createDevServer(true)
          } catch (error) {
            console.warn(
              `[oaspress] 新配置应用失败，回滚保留原配置的服务（修正后保存将自动重载）：${error instanceof Error ? error.message : String(error)}`,
            )
            if (stopped) return
            // 半初始化新实例补关：createSiteViteServer 成功但 listen 抛错时，失败实例
            // 仍挂在 server 上未 close（插件 / watcher 句柄泄漏）；createSiteViteServer
            // 自身抛错时 server 仍是已 close 过的上一代实例（重复 close 无副作用）。
            // 统一尽力关闭后再回滚，不吞掉原始失败原因
            await server?.close().catch(() => {})
            config = previousConfig
            // configDeps 必须随 config 一并回滚：回滚代的 hotUpdate 白名单与 watcher
            // 挂载都取自创建时刻的 configDeps，若留在坏配置的依赖清单上，旧配置独有
            // 依赖文件的修改不再触发自动重载（「修正保存后自动重载」承诺被破坏）
            configDeps = previousConfigDeps
            try {
              await createDevServer(true)
            } catch (rollbackError) {
              console.error(`[oaspress] ${friendlyListenError(rollbackError, port, options.host ?? config.host).message}`)
              process.exit(1)
            }
          }
        } while (restartQueued)
      } catch (error) {
        // 任何未预期异常都不让 restartPromise 变成未处理拒绝打崩 dev 进程：
        // 打印告警并保留当前服务（承诺口径与配置解析失败一致）
        console.warn(
          `[oaspress] 配置重载异常，保留当前运行中的服务：${error instanceof Error ? (error.stack ?? error.message) : String(error)}`,
        )
      } finally {
        restartPromise = undefined
      }
    })()
    return restartPromise
  }

  // 首次启动：监听失败（端口被占用 / 无效 host）翻译成带处置建议的中文错误，
  // 由 CLI 统一打印并以非零码退出（不再裸抛英文栈）；其余错误原样透传
  try {
    await createDevServer(false)
  } catch (error) {
    throw friendlyListenError(error, port, options.host ?? config.host)
  }

  // 稳定关闭句柄：server 实例会随配置重建换代，外部调用 close() 应关闭当前活跃代并停止后续热重载
  const closeCurrent = async (): Promise<void> => {
    stopped = true
    await server.close()
  }
  return new Proxy({} as ViteDevServer, {
    get(_t, prop) {
      if (prop === 'close') return closeCurrent
      const value = Reflect.get(server, prop)
      return typeof value === 'function' ? value.bind(server) : value
    },
  })
}
