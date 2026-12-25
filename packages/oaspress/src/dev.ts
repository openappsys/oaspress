/**
 * dev server：Vite dev server + markdown 路由中间件。
 *
 * - 访问 `/`、`/components/demo`、`/en/components/demo` 等路由实时渲染 markdown；
 * - 客户端入口 `/assets/client.ts` 走 Vite 转换管线（组件注册 / 主题 / 站点样式）；
 * - markdown / 自定义 HTML 内容变更 → 自定义 HMR 事件 `oaspress:content-changed`，
 *   客户端对当前路由原地换内容（保留滚动位置与焦点），不整页刷新；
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
import { createServer, type Connect, type ViteDevServer } from 'vite'
import {
  collectLanguages,
  createHighlighterFor,
  MarkdownPipeline,
  parseFrontmatter,
  renderCustomHtmlPage,
} from './markdown.js'
import { buildPager, renderLayout, type PageAssets } from './layout.js'
import { effectiveSidebar, effectiveUiStrings, localeForRoute, resolveLocales } from './i18n.js'
import { groupRoutesByLocale, resolvePaths, routeFromPath, scanContentFiles } from './ssg.js'
import {
  buildLlmsFullTxt,
  buildLlmsTxt,
  buildRobotsTxt,
  buildSitemapXml,
  normalizeSiteUrl,
  stripFrontmatter,
  type LlmsLocaleSection,
} from './seo.js'
import type { DocsConfig, RenderedPage } from './types.js'

/** 路由 → 内容文件；不存在返回 null。 */
function resolveRouteFile(contentDir: string, route: string): string | null {
  const cleaned = route.replace(/\.html?$/, '').replace(/\/+$/, '') || '/'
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
    if (existsSync(candidate)) return candidate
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

/** 启动 dev server（长驻进程，启动即返回）。 */
export async function startDevServer(options: {
  config: DocsConfig
  configDir: string
  port?: number
  host?: string
}): Promise<ViteDevServer> {
  const { config, configDir } = options
  const { contentDir } = resolvePaths(config, configDir)
  const port = options.port ?? 4180
  // 监听地址：CLI 已把 --host 与 config.host 合并传入；缺省不写入 server.host（沿用默认仅本机）
  const host = options.host ?? config.host
  const { locales, localeDirKeys } = resolveLocales(config)

  // 预加载高亮器（首扫内容目录全部围栏语言；新增语言需重启 dev）
  const files = await scanContentFiles(contentDir)
  const mdSources = await Promise.all(
    files.filter((file) => file.endsWith('.md')).map((file) => readFile(file, 'utf8')),
  )
  const highlighter = await createHighlighterFor(collectLanguages(mdSources))
  const pipeline = new MarkdownPipeline(highlighter, config)

  // dev 首帧样式：/docs.css = @oas-ui/theme token css + 可选皮肤层（fallback /
  // skins / glass，theme 包提供则依次拼接，缺省跳过）+ 站点 assets/site.css。
  // client.ts 里仍保留 CSS import（build 由 Vite 抽取为 stylesheet link；
  // dev 下 Vite 会再注入一份 style，与 /docs.css 重复但无害）。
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

  // 当前内容文件清单 → 路由 → 按 locale 分组（语言切换 / hreflang 数据源）
  const currentLocaleRoutes = async (): Promise<Record<string, string[]>> => {
    const currentFiles = await scanContentFiles(contentDir)
    return groupRoutesByLocale(
      currentFiles.map((file) => routeFromPath(contentDir, file, localeDirKeys)),
      localeDirKeys,
    )
  }

  // 渲染单个路由：md 走 markdown 管线，.html 自定义页原样放正文；
  // `.md` 后缀请求返回剥离 frontmatter 的 markdown 原文（对应 build 的每页镜像）
  const renderRoute = async (
    pathname: string,
  ): Promise<{ body: string; contentType: 'text/html' | 'text/markdown'; notFound: boolean } | null> => {
    const wantsMarkdown = pathname.endsWith('.md')
    // `.md` 镜像请求先剥后缀再解析内容文件（resolveRouteFile 只剥 .html/.htm）
    const file = resolveRouteFile(
      contentDir,
      wantsMarkdown ? pathname.replace(/\.md$/, '') : pathname,
    )
    if (!file) return null
    const route = routeFromPath(contentDir, file, localeDirKeys)
    const locale = localeForRoute(locales, route)
    if (wantsMarkdown && file.endsWith('.md')) {
      return {
        body: parseFrontmatter(await readFile(file, 'utf8')).body,
        contentType: 'text/markdown',
        notFound: false,
      }
    }
    let page: RenderedPage
    if (file.endsWith('.html')) {
      page = renderCustomHtmlPage(await readFile(file, 'utf8'), route, config, locale)
    } else {
      page = pipeline.render(await readFile(file, 'utf8'), route, locale)
    }
    const assets: PageAssets = { scripts: ['/assets/client.ts'], styles: ['/docs.css'] }
    const html = renderLayout({
      ...page,
      config,
      assets,
      pager: buildPager(effectiveSidebar(locale, config), route),
      localeRoutes: await currentLocaleRoutes(),
      // markdown 镜像 href 按真实源文件路径给出，与 build 落盘位置 / head alternate 一致
      markdownHref: file.endsWith('.md')
        ? `/${path.relative(contentDir, file).replace(/\\/g, '/')}`
        : undefined,
      // dev 搜索：入口可加载（索引由后台建，dev 中间件服务 /pagefind/*），
      // data-search-dev 让客户端在索引未就绪时不作永久失败
      searchReady: config.search !== false,
      searchDev: config.search !== false,
    })
    return { body: html, contentType: 'text/html', notFound: false }
  }

  // 404 布局（与 build 的 dist/404.html 同构：根路由、默认语言文案、无上下页、无面包屑）
  const notFoundHtml = async (): Promise<string> => {
    const t = effectiveUiStrings(locales[0]!)
    const assets: PageAssets = { scripts: ['/assets/client.ts'], styles: ['/docs.css'] }
    return renderLayout({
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
      bodyOverride: [
        `<h1>404</h1>`,
        `<p class="docs-404-text">${t.notFoundText}</p>`,
        `<p><a href="/">${t.backHome}</a></p>`,
      ].join('\n'),
    })
  }

  /* ── dev 站内搜索：后台轻量索引（临时目录）+ /pagefind/* 中间件 ──────────
   *
   * 启动（不阻塞 dev server 监听）把全部路由渲染成不带脚本资源的 HTML 写入
   * os.tmpdir() 下的临时目录，再用 Pagefind Node API 建索引到 `<临时目录>/pagefind`；
   * 中间件按请求从磁盘读文件返回（no-store，保证重建后客户端拿到新索引）。
   * 内容变更（md / html）→ 防抖 500ms 重建（重建串行排队，不并发跑 Pagefind）。
   * 重建未完成窗口期内客户端加载失败不置永久失败（data-search-dev + 「准备中」提示，
   * 见 assets/search.ts）。索引不落 dist、不污染 git；进程退出时清理临时目录。
   */

  const searchEnabled = config.search !== false
  const devSearchRoot = searchEnabled
    ? await mkdtemp(path.join(tmpdir(), 'oaspress-search-'))
    : null

  const renderAllPagesForIndex = async (dir: string): Promise<void> => {
    await rm(dir, { recursive: true, force: true })
    await mkdir(dir, { recursive: true })
    const currentFiles = await scanContentFiles(contentDir)
    const localeRoutes = await currentLocaleRoutes()
    for (const file of currentFiles) {
      const route = routeFromPath(contentDir, file, localeDirKeys)
      const locale = localeForRoute(locales, route)
      const page = file.endsWith('.html')
        ? renderCustomHtmlPage(await readFile(file, 'utf8'), route, config, locale)
        : pipeline.render(await readFile(file, 'utf8'), route, locale)
      // 索引副本不带脚本资源（爬虫只读 HTML 正文与声明式属性）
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
      await writeFile(outFile, html, 'utf8')
    }
  }

  const rebuildDevSearchIndex = async (): Promise<void> => {
    if (!devSearchRoot) return
    const started = Date.now()
    await renderAllPagesForIndex(devSearchRoot)
    const created = await pagefind.createIndex()
    if (created.errors.length > 0 || !created.index) {
      throw new Error(created.errors.join('；') || '未知原因（未返回索引实例）')
    }
    const added = await created.index.addDirectory({ path: devSearchRoot })
    if (added.errors.length > 0) throw new Error(added.errors.join('；'))
    const written = await created.index.writeFiles({
      outputPath: path.join(devSearchRoot, 'pagefind'),
    })
    if (written.errors.length > 0) throw new Error(written.errors.join('；'))
    await pagefind.close().catch(() => {})
    server.config.logger.info(
      `oaspress dev search: indexed ${added.page_count} pages（${Date.now() - started}ms）`,
      { timestamp: true },
    )
  }

  // 重建队列：串行执行（Pagefind 服务不并发跑）；失败只警告不中断 dev
  let searchQueue: Promise<void> = Promise.resolve()
  const enqueueSearchRebuild = (): void => {
    if (!devSearchRoot) return
    searchQueue = searchQueue
      .then(() => rebuildDevSearchIndex())
      .catch((error) => {
        server.config.logger.warn(
          `dev 搜索索引重建失败（将在下次内容变更后重试）：${error instanceof Error ? error.message : String(error)}`,
          { timestamp: true },
        )
      })
  }

  let searchDebounceTimer: NodeJS.Timeout | null = null
  const scheduleSearchRebuild = (): void => {
    if (!devSearchRoot) return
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
    const pathname = new URL(req.url ?? '/', 'http://localhost').pathname
    if (!pathname.startsWith('/pagefind/')) {
      next()
      return
    }
    void (async () => {
      const rel = decodeURIComponent(pathname.slice('/pagefind/'.length))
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
    })()
  }

  // dev 首帧样式（先于 markdown 路由处理）
  const docsCssMiddleware: Connect.NextHandleFunction = (req, res, next) => {
    if (req.method !== 'GET') {
      next()
      return
    }
    const pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname)
    if (pathname !== '/docs.css') {
      next()
      return
    }
    void (async () => {
      const themeCss = await readFile(themeCssPath, 'utf8')
      const siteCss = await readFile(siteCssPath, 'utf8')
      const optionalCss = await Promise.all(
        optionalThemeCssPaths.map(async (file) => await readFile(file, 'utf8')),
      )
      res.setHeader('Content-Type', 'text/css; charset=utf-8')
      res.setHeader('Cache-Control', 'no-store')
      res.end([themeCss, ...optionalCss, siteCss].join('\n'))
    })().catch((error) => {
      res.statusCode = 500
      res.setHeader('Content-Type', 'text/plain; charset=utf-8')
      res.end(`样式合成失败：${error instanceof Error ? error.message : String(error)}`)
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
      const pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname)
      const siteUrl = config.siteUrl ? normalizeSiteUrl(config.siteUrl) : undefined
      const notFound = (text: string): void => {
        res.statusCode = 404
        res.setHeader('Content-Type', 'text/plain; charset=utf-8')
        res.end(text)
      }
      if (pathname === '/robots.txt') {
        res.setHeader('Content-Type', 'text/plain; charset=utf-8')
        res.setHeader('Cache-Control', 'no-store')
        res.end(buildRobotsTxt(siteUrl))
        return
      }
      if (pathname === '/sitemap.xml') {
        if (!siteUrl) {
          notFound('sitemap.xml 需要 config.siteUrl（构建期才会产出该文件）')
          return
        }
        const routes = (await scanContentFiles(contentDir)).map((file) =>
          routeFromPath(contentDir, file, localeDirKeys),
        )
        res.setHeader('Content-Type', 'application/xml; charset=utf-8')
        res.setHeader('Cache-Control', 'no-store')
        res.end(buildSitemapXml(routes, siteUrl))
        return
      }
      if (pathname === '/llms.txt' || pathname === '/llms-full.txt') {
        const currentFiles = await scanContentFiles(contentDir)
        const listEntries: Array<{ route: string; title: string; description: string }> = []
        const fullEntries: Array<{
          route: string
          title: string
          description: string
          markdown: string
        }> = []
        for (const file of currentFiles) {
          const route = routeFromPath(contentDir, file, localeDirKeys)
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
        res.end(
          pathname === '/llms.txt'
            ? buildLlmsTxt(config, listEntries, sections)
            : buildLlmsFullTxt(config, fullEntries, sections),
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
      const pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname)
      const page = await renderRoute(pathname)
      if (page) {
        res.setHeader('Content-Type', `${page.contentType}; charset=utf-8`)
        if (page.contentType === 'text/markdown') res.setHeader('Cache-Control', 'no-store')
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

  const server = await createServer({
    root: contentDir,
    appType: 'custom',
    // 未提供 host 时不写入 host 键（保持原有配置对象形状与默认行为）
    server: { port, strictPort: true, ...(host ? { host } : {}) },
    plugins: [
      {
        name: 'oaspress:site-middlewares',
        // configureServer 函数体内注册 = 前置中间件：抢在 Vite 内部静态文件服务之前。
        // 否则 contentDir 下真实存在的 .md 文件（如 components/demo.md）会被 Vite 原样
        // 返回（带 frontmatter），遮蔽页面路由与 markdown 镜像 / 发现文件。
        configureServer(devServer) {
          devServer.middlewares.use(docsCssMiddleware)
          devServer.middlewares.use(discoveryMiddleware)
          devServer.middlewares.use(searchIndexMiddleware)
          devServer.middlewares.use(routeMiddleware)
        },
      },
    ],
  })

  // 内容变更（md / 自定义 HTML）→ 自定义 HMR 事件：客户端对当前路由原地换内容
  // （保留滚动位置与焦点），不整页刷新；同一瞬间的多文件变更合并为一次通知（120ms）。
  // 站点样式 / 配置等结构性变更仍走整页刷新（Vite 对 client.ts import 的 site.css
  // 有原生 CSS 热替换，此处 full-reload 兜底覆盖 /docs.css 合成样式路径）。
  const contentChangedPaths = new Set<string>()
  let contentNotifyTimer: NodeJS.Timeout | null = null
  const notifyContentChanged = (): void => {
    if (contentNotifyTimer !== null) clearTimeout(contentNotifyTimer)
    contentNotifyTimer = setTimeout(() => {
      contentNotifyTimer = null
      contentChangedPaths.clear()
      server.ws.send({ type: 'custom', event: 'oaspress:content-changed', data: {} })
      scheduleSearchRebuild()
    }, 120)
  }

  // markdown / 自定义页内容变更 → 内容热更新事件 + 防抖重建搜索索引；
  // 站点样式变更 → 整页刷新（构建产物目录里的变更忽略）
  const onWatch = (changed: string): void => {
    const normalized = path.normalize(changed)
    if (normalized.includes(`${path.sep}dist${path.sep}`) || normalized.includes(`${path.sep}node_modules${path.sep}`)) {
      return
    }
    if (normalized === siteCssPath) {
      server.ws.send({ type: 'full-reload' })
      return
    }
    if (changed.endsWith('.md') || changed.endsWith('.html')) {
      contentChangedPaths.add(changed)
      notifyContentChanged()
    }
  }
  server.watcher.on('change', onWatch)
  // chokidar 初始扫描会对既有文件补发一轮 'add'：就绪前的 'add' 不算「新增内容页」
  //（否则 dev 启动即多发一次热更新事件 + 多跑一次索引重建）；'ready' 事件兜底定时器双保险
  let watcherReady = false
  const markWatcherReady = (): void => {
    watcherReady = true
  }
  server.watcher.once('ready', markWatcherReady)
  setTimeout(markWatcherReady, 3000).unref?.()
  const onAdd = (changed: string): void => {
    if (!watcherReady) return
    onWatch(changed)
  }
  server.watcher.on('add', onAdd)
  // 删除内容文件同样通知（当前路由可能已不存在 → 客户端回退整页刷新）
  server.watcher.on('unlink', onWatch)

  // dev 搜索：启动即后台建一次索引（不阻塞 dev server 可用性；就绪前客户端
  // 打开搜索给「准备中」提示并允许重试）
  if (devSearchRoot !== null) {
    enqueueSearchRebuild()
    // 进程退出清理临时目录（索引不落 dist / 内容目录）
    process.on('exit', () => {
      try {
        rmSync(devSearchRoot, { recursive: true, force: true })
      } catch {
        // 退出路径上尽力而为；os.tmpdir 残留由系统清理
      }
    })
  }

  await server.listen()
  server.config.logger.info(`oaspress dev → http://localhost:${port}/`, { timestamp: true })
  // 显式指定监听地址时补充可访问地址提示（上面那行原样保留，便于既有解析与习惯）
  if (host === '0.0.0.0' || host === '::') {
    // 通配地址：用 Vite 原生的 Local + Network 地址列表（直接列出本机局域网 IP 访问地址）
    server.printUrls()
  } else if (host && host !== 'localhost') {
    server.config.logger.info(`oaspress dev 监听地址 → http://${host}:${port}/`, { timestamp: true })
  }
  return server
}
