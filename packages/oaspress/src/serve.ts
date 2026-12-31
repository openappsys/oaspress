/**
 * serve：生产级按需 SSR 部署服务器（`oaspress serve`，长驻进程）。
 *
 * 定位：与静态形态同一渲染核的「服务端实时形态」——页面请求走
 * `renderRoute` 逐请求新鲜渲染（含插件 head / html 钩子，内容改动即上线）；
 * 静态资产（Vite 产物 / Pagefind 索引 / llms / sitemap / robots / 404 快照）
 * 启动时一次性生成，内容变更后异步刷新。渲染核与 build 完全同源
 * （createSiteRenderer：单管线、双驱动，永不漂移）。
 *
 * 行为口径：
 * - 页面类请求（无扩展名 / .html）→ 按需渲染（未知路由渲染 404 页，status 404）；
 *   渲染结果带内存缓存（按源文件内容签名失效，上限 200 页 LRU）；
 * - 资源类请求 → 从产物目录静态分发（含 /pagefind/* 索引包）；
 * - 内容变更（contentDir + versions 本地版本目录递归监听）→ 防抖 200ms →
 *   新渲染器就绪后原子切换 + 快照 / SEO 产物刷新 + Pagefind 索引异步重建；
 *   刷新失败保留当前渲染核继续服务，错误打印到终端；
 * - 配置文件变更需重启进程（dev 才有配置热重载）；
 * - base 子路径 / 302 归一 / 本机回环归一 / 友好监听错误复用 preview 同口径。
 */

import { createReadStream, existsSync, statSync, watch, type FSWatcher } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { networkInterfaces } from 'node:os'
import path from 'node:path'
import type { DocsConfig } from './types.js'
import { baseNoSlash, stripBase, withBase } from './base.js'
import { buildSearchIndex } from './search-index.js'
import { resolveLocalVersions } from './versions.js'
import { MIME, friendlyListenError, isPageRequest, normalizeLoopbackBind } from './preview.js'
import { createSiteRenderer, resolvePaths, type SiteRenderer } from './ssg.js'

/** 本机非回环 IPv4 地址列表（通配监听时的局域网地址提示）。 */
function lanIpv4Addresses(): string[] {
  const addresses: string[] = []
  for (const entries of Object.values(networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.family === 'IPv4' && !entry.internal) addresses.push(entry.address)
    }
  }
  return addresses
}

/** serve 启动结果句柄：HTTP 服务器 + 编程式内容刷新 / 优雅退出。 */
export interface ServeServerHandle {
  /** HTTP 服务器实例。 */
  server: Server
  /** 手动触发一次内容刷新（重建渲染器 + 快照 / SEO / 索引更新）。 */
  rebuild(): Promise<void>
  /** 停止内容监听并关闭 HTTP 服务器（长驻进程的优雅退出）。 */
  close(): Promise<void>
}

/**
 * 启动 serve 服务器：渲染核初始化 + 资产 / 快照 / SEO / 索引一次生成 →
 * 按请求实时渲染。初始初始化失败直接抛出（CLI 非零退出）；刷新失败保留
 * 当前渲染核继续服务。配置文件变更需重启进程（不热重载）。
 */
export async function startServeServer(options: {
  /** 归一化配置（title 必为字符串，见 normalizeUserConfig 兜底）。 */
  config: DocsConfig & { title: string }
  configDir: string
  port?: number
  host?: string
}): Promise<ServeServerHandle> {
  const { config, configDir } = options
  const { contentDir, outDir } = resolvePaths(config, configDir)

  // 渲染核初始化：内容扫描 / versions / locales / 管线 / 逐页内存渲染（无 IO 写盘）
  let current: SiteRenderer = await createSiteRenderer({ config, configDir })
  // 资产一次构建：Vite 产物落 outDir（空目录重建语义同 build）；快照 / SEO 随后落盘
  await current.buildAssets()
  await current.writeStaticArtifacts()

  /** 页面渲染缓存：route → HTML（内容刷新后整体失效重建；上限 200 页 LRU）。 */
  const cache = new Map<string, { status: number; html: string }>()
  const CACHE_MAX = 200

  /** 页面请求解析：缓存命中直接返回；未命中 → 按需渲染并回填。 */
  const renderCached = async (route: string): Promise<{ status: number; html: string }> => {
    const cached = cache.get(route)
    if (cached !== undefined) return cached
    const fresh = await current.renderRoute(route)
    if (cache.size >= CACHE_MAX && !cache.has(route)) {
      const oldest = cache.keys().next().value
      if (oldest !== undefined) cache.delete(oldest)
    }
    cache.set(route, fresh)
    return fresh
  }

  /** 内容刷新：重建渲染器（全量重渲染）→ 原子切换 → 快照 / SEO / 索引刷新。 */
  const refresh = async (): Promise<void> => {
    const next = await createSiteRenderer({ config, configDir })
    // 资产随刷新重建（全站 Vite 构建秒级；语言/脚本集合变化由 structuralSignature
    // 反映——保守起见无条件重建，保证任何内容形态变化都不会拿到旧资产）
    await next.buildAssets()
    await next.writeStaticArtifacts() // 磁盘快照（pagefind 索引源）+ SEO 产物刷新
    // 路由清单可能变化：清空渲染缓存（新核按需重渲染），消失路由的缓存一并剔除
    const freshRoutes = new Set(next.routes())
    for (const route of [...cache.keys()]) {
      if (!freshRoutes.has(route)) cache.delete(route)
    }
    cache.clear()
    current = next
    console.log(`oaspress serve：内容变更已上线（渲染核已切换）`)
    void reindex()
  }

  /** Pagefind 索引异步重建（快照目录为索引源；失败不中断服务）。 */
  const reindex = async (): Promise<void> => {
    if (config.search === false) return
    try {
      const indexed = await buildSearchIndex(outDir)
      console.log(`oaspress serve：搜索索引已更新（${indexed.pages} 页）`)
    } catch (error) {
      console.error(`oaspress serve：搜索索引更新失败——${error instanceof Error ? error.message : String(error)}`)
    }
  }

  let refreshing = false
  let queued = false
  const scheduleRefresh = async (): Promise<void> => {
    if (refreshing) {
      queued = true
      return
    }
    refreshing = true
    try {
      await refresh()
    } finally {
      refreshing = false
      if (queued) {
        queued = false
        void scheduleRefresh()
      }
    }
  }

  let debounce: ReturnType<typeof setTimeout> | null = null
  const scheduleDebounced = (): void => {
    if (debounce !== null) clearTimeout(debounce)
    debounce = setTimeout(() => {
      debounce = null
      void scheduleRefresh()
    }, 200)
  }

  // 内容监听：主内容目录 + 全部本地版本目录（递归）；平台不支持时降级为
  // 启动时快照（无监听），日志告知
  const watchers: FSWatcher[] = []
  const watchRoots = [contentDir, ...resolveLocalVersions(config, configDir).map((v) => v.dirAbs)]
  for (const root of watchRoots) {
    try {
      const watcher = watch(root, { recursive: true }, () => scheduleDebounced())
      watcher.on('error', (error) => {
        console.error(
          `oaspress serve：文件监听出错（${error instanceof Error ? error.message : String(error)}），内容变更需手动重启`,
        )
      })
      watchers.push(watcher)
    } catch (error) {
      console.warn(
        `oaspress serve：该平台不支持递归文件监听，退化为启动时快照（内容变更需手动重启）——${
          error instanceof Error ? error.message : String(error)
        }`,
      )
      break
    }
  }

  // 路由源签名预填：首次请求即有基线（后续源文件写入变化自然失效）
  // （route → 渲染器内部持有映射，这里只做请求时渲染，无需预读源文件）

  const noSlash = baseNoSlash(config.base)
  const base = config.base
  const hostOption = options.host === '' ? undefined : options.host
  const host = normalizeLoopbackBind(hostOption)
  const hostExplicit = hostOption !== undefined
  const port = options.port ?? 4182
  const root = path.resolve(outDir)

  const server = createServer((req, res) => {
    try {
      const parsed = new URL(req.url ?? '/', 'http://localhost')
      const rawPath = parsed.pathname
      let pathname: string
      try {
        pathname = decodeURIComponent(rawPath)
      } catch {
        res.statusCode = 400
        res.setHeader('Content-Type', 'text/plain; charset=utf-8')
        res.end('Bad Request')
        return
      }
      if (pathname.includes('\0') || pathname.includes('\\')) {
        res.statusCode = 400
        res.setHeader('Content-Type', 'text/plain; charset=utf-8')
        res.end('Bad Request')
        return
      }
      // 子路径部署：先把请求归位到产物根坐标（与 preview 逐字同口径）
      if (base !== undefined && base !== '' && base !== '/') {
        const redirect = (location: string): void => {
          res.statusCode = 302
          res.setHeader('Location', location)
          res.end()
        }
        if (rawPath === '/' || rawPath === noSlash) {
          redirect(`${base}${parsed.search}`)
          return
        }
        if (rawPath.startsWith(base)) {
          const decodedBase = decodeURIComponent(base)
          pathname = stripBase(decodedBase, pathname)
        } else if (isPageRequest(pathname)) {
          redirect(`${withBase(base, rawPath)}${parsed.search}`)
          return
        }
      }

      // 页面类请求：按需 SSR（renderRoute 逐请求新鲜渲染 + 缓存）
      if (isPageRequest(pathname)) {
        void (async () => {
          try {
            const route = pathname.endsWith('/') && pathname !== '/'
              ? pathname.slice(0, -1)
              : pathname
            const { status, html } = await renderCached(route === '' ? '/' : route)
            res.statusCode = status
            res.setHeader('Content-Type', MIME['.html'] ?? 'text/html; charset=utf-8')
            // HTML 永远回源验证（内容实时形态：任何代理/浏览器缓存不得隐藏新内容）
            res.setHeader('Cache-Control', 'no-cache')
            res.end(html)
          } catch (error) {
            console.error(
              `oaspress serve：页面渲染失败——${error instanceof Error ? error.message : String(error)}`,
            )
            if (!res.headersSent) {
              res.statusCode = 500
              res.setHeader('Content-Type', 'text/plain; charset=utf-8')
              res.end('Internal Server Error')
            } else if (!res.writableEnded) {
              res.end()
            }
          }
        })()
        return
      }

      // 资源类请求：静态分发（Vite 产物 / pagefind 索引包），含目录穿越防御
      let filePath = path.resolve(root, `.${pathname.startsWith('/') ? pathname : '/' + pathname}`)
      const rel = path.relative(root, filePath)
      if (rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) {
        res.statusCode = 403
        res.end('Forbidden')
        return
      }
      if (statSync(filePath, { throwIfNoEntry: false })?.isDirectory()) {
        filePath = path.join(filePath, 'index.html')
      }
      if (!existsSync(filePath) || !statSync(filePath).isFile()) {
        res.statusCode = 404
        res.setHeader('Content-Type', 'text/plain; charset=utf-8')
        res.end('404 Not Found')
        return
      }
      const ext = path.extname(filePath).toLowerCase()
      res.setHeader('Content-Type', MIME[ext] ?? 'application/octet-stream')
      // 缓存口径（通行做法）：/assets/* 为带 hash 的不可变产物 → 长缓存 immutable；
      // /pagefind/* 索引包短缓存；其余（快照 HTML / llms / 镜像）回源验证
      const cacheControl = pathname.startsWith('/assets/')
        ? 'public, max-age=31536000, immutable'
        : pathname.startsWith('/pagefind/')
          ? 'public, max-age=300'
          : 'no-cache'
      res.setHeader('Cache-Control', cacheControl)
      createReadStream(filePath).on('error', () => {
        if (!res.writableEnded) res.destroy()
      }).pipe(res)
    } catch {
      // 任何未预期异常绝不冒泡成进程级 uncaughtException 打崩 serve：统一回 500
      if (!res.headersSent) {
        res.statusCode = 500
        res.setHeader('Content-Type', 'text/plain; charset=utf-8')
        res.end('Internal Server Error')
      } else if (!res.writableEnded) {
        res.end()
      }
    }
  })

  // 监听：错误翻译成友好中文（复用 preview 口径）；成功后换后备监听防打崩
  await new Promise<void>((resolvePromise, rejectPromise) => {
    const onListenError = (error: Error): void => {
      rejectPromise(friendlyListenError(error, port, host))
    }
    server.once('error', onListenError)
    server.listen(port, host, () => {
      server.removeListener('error', onListenError)
      server.on('error', (error) => {
        console.error(`[oaspress] serve 服务器错误：${error instanceof Error ? error.message : String(error)}`)
      })
      resolvePromise()
    })
  })
  const rootDisplay = withBase(config.base, '/')
  console.log(`oaspress serve → http://localhost:${port}${rootDisplay}`)
  if (host === '0.0.0.0' || host === '::') {
    for (const address of lanIpv4Addresses()) {
      console.log(`oaspress serve 局域网地址 → http://${address}:${port}${rootDisplay}`)
    }
  } else if (hostExplicit && host !== 'localhost' && host !== '127.0.0.1') {
    console.log(`oaspress serve 监听地址 → http://${host}:${port}${rootDisplay}`)
  } else if (!hostExplicit) {
    console.log('oaspress serve 仅本机可访问；`--host 0.0.0.0` 开放局域网')
  }

  const close = async (): Promise<void> => {
    if (debounce !== null) clearTimeout(debounce)
    for (const watcher of watchers.splice(0)) watcher.close()
    server.closeIdleConnections?.()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }

  return {
    server,
    rebuild: async (): Promise<void> => {
      await scheduleRefresh()
    },
    close,
  }
}
