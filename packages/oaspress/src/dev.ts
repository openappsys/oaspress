/**
 * dev server：Vite dev server + markdown 路由中间件。
 *
 * - 访问 `/`、`/components/demo` 等路由实时渲染 markdown；
 * - 客户端入口 `/assets/client.ts` 走 Vite 转换管线（组件注册 / 主题 / 站点样式）；
 * - markdown 文件变更 → full reload。
 */

import { readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { createServer, type Connect, type ViteDevServer } from 'vite'
import {
  collectLanguages,
  createHighlighterFor,
  MarkdownPipeline,
  parseFrontmatter,
  renderCustomHtmlPage,
} from './markdown.js'
import { buildPager, renderLayout, type PageAssets } from './layout.js'
import { resolvePaths, routeFromPath, scanContentFiles } from './ssg.js'
import {
  buildLlmsFullTxt,
  buildLlmsTxt,
  buildRobotsTxt,
  buildSitemapXml,
  normalizeSiteUrl,
  stripFrontmatter,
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

/** 启动 dev server（长驻进程，启动即返回）。 */
export async function startDevServer(options: {
  config: DocsConfig
  configDir: string
  port?: number
}): Promise<ViteDevServer> {
  const { config, configDir } = options
  const { contentDir } = resolvePaths(config, configDir)
  const port = options.port ?? 4180

  // 预加载高亮器（首扫内容目录全部围栏语言；新增语言需重启 dev）
  const files = await scanContentFiles(contentDir)
  const mdSources = await Promise.all(
    files.filter((file) => file.endsWith('.md')).map((file) => readFile(file, 'utf8')),
  )
  const highlighter = await createHighlighterFor(collectLanguages(mdSources))
  const pipeline = new MarkdownPipeline(highlighter, config)

  // dev 首帧样式：/docs.css = @oas-ui/theme token css + 站点 assets/site.css。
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
  const siteCssPath = path.join(contentDir, 'assets', 'site.css')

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
    const route = routeFromPath(contentDir, file)
    if (wantsMarkdown && file.endsWith('.md')) {
      return {
        body: parseFrontmatter(await readFile(file, 'utf8')).body,
        contentType: 'text/markdown',
        notFound: false,
      }
    }
    let page: RenderedPage
    if (file.endsWith('.html')) {
      page = renderCustomHtmlPage(await readFile(file, 'utf8'), route, config)
    } else {
      page = pipeline.render(await readFile(file, 'utf8'), route)
    }
    const assets: PageAssets = { scripts: ['/assets/client.ts'], styles: ['/docs.css'] }
    const html = renderLayout({ ...page, config, assets, pager: buildPager(config, route) })
    return { body: html, contentType: 'text/html', notFound: false }
  }

  // 404 布局（与 build 的 dist/404.html 同构：根路由、无上下页、无面包屑）
  const notFoundHtml = (): string => {
    const assets: PageAssets = { scripts: ['/assets/client.ts'], styles: ['/docs.css'] }
    return renderLayout({
      route: '/',
      title: '页面不存在',
      description: '',
      headings: [],
      bodyHtml: '',
      config,
      assets,
      pager: { prev: null, next: null },
      bodyOverride: [
        `<h1>404</h1>`,
        `<p class="docs-404-text">页面不存在或已被移动。</p>`,
        `<p><a href="/">返回首页</a></p>`,
      ].join('\n'),
    })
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
      res.setHeader('Content-Type', 'text/css; charset=utf-8')
      res.setHeader('Cache-Control', 'no-store')
      res.end(`${themeCss}\n${siteCss}`)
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
          routeFromPath(contentDir, file),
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
          const route = routeFromPath(contentDir, file)
          const source = await readFile(file, 'utf8')
          if (file.endsWith('.html')) {
            const page = renderCustomHtmlPage(source, route, config)
            listEntries.push({ route, title: page.title, description: page.description })
          } else {
            const page = pipeline.render(source, route)
            listEntries.push({ route, title: page.title, description: page.description })
            fullEntries.push({
              route,
              title: page.title,
              description: page.description,
              markdown: stripFrontmatter(source),
            })
          }
        }
        res.setHeader('Content-Type', 'text/plain; charset=utf-8')
        res.setHeader('Cache-Control', 'no-store')
        res.end(
          pathname === '/llms.txt'
            ? buildLlmsTxt(config, listEntries)
            : buildLlmsFullTxt(config, fullEntries),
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
      res.end(notFoundHtml())
    })().catch((error) => {
      res.statusCode = 500
      res.setHeader('Content-Type', 'text/plain; charset=utf-8')
      res.end(`页面渲染失败：${error instanceof Error ? error.message : String(error)}`)
    })
  }

  const server = await createServer({
    root: contentDir,
    appType: 'custom',
    server: { port, strictPort: true },
    plugins: [
      {
        name: 'oaspress:site-middlewares',
        // configureServer 函数体内注册 = 前置中间件：抢在 Vite 内部静态文件服务之前。
        // 否则 contentDir 下真实存在的 .md 文件（如 components/demo.md）会被 Vite 原样
        // 返回（带 frontmatter），遮蔽页面路由与 markdown 镜像 / 发现文件。
        configureServer(devServer) {
          devServer.middlewares.use(docsCssMiddleware)
          devServer.middlewares.use(discoveryMiddleware)
          devServer.middlewares.use(routeMiddleware)
        },
      },
    ],
  })

  // markdown / 自定义页 / 站点样式变更 → 整页刷新（构建产物目录里的变更忽略）
  const onWatch = (changed: string): void => {
    const normalized = path.normalize(changed)
    if (normalized.includes(`${path.sep}dist${path.sep}`) || normalized.includes(`${path.sep}node_modules${path.sep}`)) {
      return
    }
    if (
      changed.endsWith('.md') ||
      changed.endsWith('.html') ||
      normalized === siteCssPath
    ) {
      server.ws.send({ type: 'full-reload' })
    }
  }
  server.watcher.on('change', onWatch)
  server.watcher.on('add', onWatch)

  await server.listen()
  server.config.logger.info(`oaspress dev → http://localhost:${port}/`, { timestamp: true })
  return server
}
