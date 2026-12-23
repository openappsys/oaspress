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
import { createServer, type ViteDevServer } from 'vite'
import {
  collectLanguages,
  createHighlighterFor,
  MarkdownPipeline,
  renderCustomHtmlPage,
} from './markdown.js'
import { buildPager, renderLayout, type PageAssets } from './layout.js'
import { resolvePaths, routeFromPath, scanContentFiles } from './ssg.js'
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

  const server = await createServer({
    root: contentDir,
    appType: 'custom',
    server: { port, strictPort: true },
  })

  // dev 首帧样式（先于 markdown 路由处理）
  server.middlewares.use((req, res, next) => {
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
  })

  // 渲染单个路由：md 走 markdown 管线，.html 自定义页原样放正文
  const renderRoute = async (pathname: string): Promise<{ html: string; notFound: boolean } | null> => {
    const file = resolveRouteFile(contentDir, pathname)
    if (!file) return null
    const route = routeFromPath(contentDir, file)
    let page: RenderedPage
    if (file.endsWith('.html')) {
      page = renderCustomHtmlPage(await readFile(file, 'utf8'), route, config)
    } else {
      page = pipeline.render(await readFile(file, 'utf8'), route)
    }
    const assets: PageAssets = { scripts: ['/assets/client.ts'], styles: ['/docs.css'] }
    const html = renderLayout({ ...page, config, assets, pager: buildPager(config, route) })
    return { html, notFound: false }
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

  // 路由渲染（挂在 Vite 内部中间件之后）：页面请求未命中返回 404 页，
  // 资源请求（带扩展名且非 .html）交给后续中间件
  server.middlewares.use((req, res, next) => {
    void (async () => {
      const pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname)
      const page = await renderRoute(pathname)
      if (page) {
        res.setHeader('Content-Type', 'text/html; charset=utf-8')
        res.end(page.html)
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
