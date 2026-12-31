/**
 * serve：生产级按需 SSR 部署服务器（`oaspress serve`，长驻进程）。
 *
 * 定位：与静态形态同一渲染核的「服务端实时形态」——页面请求走
 * `renderRoute` 逐请求新鲜渲染（含插件 head / html 钩子，内容改动即上线）；
 * 静态资产（Vite 产物 / Pagefind 索引 / llms / sitemap / robots / 404 快照）
 * 构建进独立 staging 目录，内容变更后原子切换服务根。渲染核与 build 完全
 * 同源（createSiteRenderer：单管线、双驱动，永不漂移）。
 *
 * 行为口径：
 * - 仅 GET / HEAD（其余 405 + Allow）；页面类请求（无扩展名 / .html）→ 按需
 *   渲染（未知路由渲染 404 页，status 404）；渲染结果带 200 页 LRU 缓存
 *   （按渲染代际失效，旧代在途结果绝不回填新代）；
 * - 资源类请求 → 从当前 staging 目录静态分发；缓存策略由渲染核 manifest 决定：
 *   仅确认带 hash 的 /assets/* 产物 immutable（public/ 与插件固定名资产
 *   no-cache），/pagefind/* 索引包短缓存；
 * - 内容变更（contentDir + versions 本地版本目录递归监听）→ 防抖 200ms →
 *   串行刷新队列构建新 staging（资产 / 快照 / SEO / pagefind 全量自包含）→
 *   原子切换服务根；刷新失败保留当前 staging 继续服务，错误打印到终端；
 *   旧 staging 延迟 2.5s 删除（在途请求读旧文件的宽限窗口）；
 * - **从不写静态产物目录 outDir**——静态 build 产物与实时 staging 彻底分离；
 *   staging 放系统临时目录按实例隔离（mkdtemp 唯一目录），多实例互不干扰；
 * - 配置文件变更需重启进程（dev 才有配置热重载）；
 * - base 子路径（Unicode 安全：解码路径匹配 + 预编码 Location）/ 302 归一 /
 *   本机回环归一 / 友好监听错误复用 preview 同口径。
 */

import { createReadStream, existsSync, mkdtempSync, rmSync, statSync, watch, type FSWatcher } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { brotliCompressSync, gzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import { networkInterfaces, tmpdir } from 'node:os'
import path from 'node:path'
import type { DocsConfig } from './types.js'
import { baseNoSlash, stripBase, withBase } from './base.js'
import { buildSearchIndex } from './search-index.js'
import { resolveLocalVersions } from './versions.js'
import { MIME, friendlyListenError, isPageRequest, normalizeLoopbackBind } from './preview.js'
import { createSiteRenderer, resolvePaths, type SiteRenderer } from './ssg.js'

/** Accept-Encoding 协商：br 优先于 gzip（压缩率更高），q=0 视为显式拒绝。 */
function pickEncoding(header: string | undefined): 'br' | 'gzip' | null {
  if (!header) return null
  let br = false
  let gzip = false
  for (const part of header.split(',')) {
    const [token, ...params] = part.trim().split(';')
    const name = token.trim().toLowerCase()
    let q = 1
    for (const param of params) {
      const match = param.trim().match(/^q=([\d.]+)$/)
      if (match) q = Number(match[1])
    }
    if (q === 0) {
      if (name === 'br') br = false
      if (name === 'gzip') gzip = false
      continue
    }
    if (name === 'br') br = true
    if (name === 'gzip') gzip = true
  }
  if (br) return 'br'
  if (gzip) return 'gzip'
  return null
}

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
  /** 停止内容监听并关闭 HTTP 服务器（长驻进程的优雅退出；幂等）。 */
  close(): Promise<void>
}

/**
 * 启动 serve 服务器：渲染核初始化 + 资产 / 快照 / SEO / 索引一次生成 →
 * 按请求实时渲染。初始初始化失败清理 staging 后原样抛出（CLI 非零退出）；
 * 刷新失败保留当前 staging 继续服务。配置文件变更需重启进程（不热重载）。
 */
export async function startServeServer(options: {
  /** 归一化配置（title 必为字符串，见 normalizeUserConfig 兜底）。 */
  config: DocsConfig & { title: string }
  configDir: string
  port?: number
  host?: string
}): Promise<ServeServerHandle> {
  const { config, configDir } = options
  const { contentDir } = resolvePaths(config, configDir)
  const staticOutDir = resolvePaths(config, configDir).outDir
  // staging 放系统临时目录 mkdtemp（按实例唯一）——**绝不能放 contentDir 内**
  // （serve 递归监听 contentDir，staging 写盘会自己触发自己 → 无限刷新循环），
  // 也不能与静态产物目录 outDir 重合（互相覆盖）
  const stageParent = mkdtempSync(path.join(tmpdir(), 'oaspress-serve-'))

  const stagedDirs = new Set<string>()
  const timers = new Set<ReturnType<typeof setTimeout>>()
  let stageSeq = 0
  let closing = false
  let closed = false
  let pendingRefresh = false
  let refreshChain: Promise<void> = Promise.resolve()
  let watchers: FSWatcher[] = []
  let debounce: ReturnType<typeof setTimeout> | null = null
  let activeDir = ''
  let current: SiteRenderer | null = null
  let swapGeneration = 0
  let queuedSeq = 0
  let ranSeq = 0
  /** staging 目录按创建顺序（active 为最后一个）；保留最近 2 代，更早的延迟删除。 */
  const stagingOrder: string[] = []
  const deletedStaging = new Set<string>()
  /** 同路由并发未命中的单飞在途渲染（防缓存未命中风暴）。 */
  const inflight = new Map<string, Promise<{ status: number; html: string }>>()
  const cache = new Map<string, { status: number; html: string; generation: number }>()
  const CACHE_MAX = 200

  /** 定时器登记（close 时统一清理，防延迟删除在关闭后触发）。 */
  const later = (fn: () => void, ms: number): void => {
    const timer = setTimeout(() => {
      timers.delete(timer)
      fn()
    }, ms)
    timers.add(timer)
  }
  const clearTimers = (): void => {
    for (const timer of timers) clearTimeout(timer)
    timers.clear()
  }
  /** 最佳努力删目录（失败忽略——下次轮换前会先清空）。 */
  const removeDir = (dir: string): void => {
    try {
      rmSync(dir, { recursive: true, force: true })
    } catch {
      /* 忽略 */
    }
  }
  /** 当前渲染核取用（未初始化即抛错——状态显式化）。 */
  const rendererOf = (): SiteRenderer => {
    if (current === null) throw new Error('渲染核未就绪（初始构建未完成）')
    return current
  }

  /** 下一个 staging 目录：单调递增代际（永不复用，杜绝轮换撞名误删）。 */
  const nextStagingDir = (): string => {
    stageSeq += 1
    const dir = path.join(stageParent, `staging-${stageSeq}`)
    stagedDirs.add(dir)
    stagingOrder.push(dir)
    return dir
  }

  /** 保留最近 2 代（当前 + 上一代），更旧的延迟 2.5s 删除（在途请求读旧文件的宽限窗口）。 */
  const pruneStaging = (): void => {
    while (stagingOrder.length > 2) {
      const dir = stagingOrder.shift()!
      if (dir === activeDir || deletedStaging.has(dir)) continue
      deletedStaging.add(dir)
      later(() => removeDir(dir), 2500)
    }
  }

  /** 构建进指定 staging 目录（清空 → 渲染核 → 资产 → 静态产物 → pagefind 索引）。 */
  const bootInto = async (dir: string): Promise<SiteRenderer> => {
    if (path.resolve(dir) === path.resolve(staticOutDir)) {
      throw new Error('staging 目录不得与静态产物目录（outDir）重合')
    }
    if (dir === activeDir) throw new Error(`staging 目录 ${dir} 正在服务，禁止清空重建`)
    removeDir(dir)
    const renderer = await createSiteRenderer({ config: { ...config, outDir: dir }, configDir })
    // 资产随刷新无条件重建（全站 Vite 构建秒级——每个 staging 自包含全量产物，
    // 语言/脚本集合变化由 structuralSignature 反映，保守起见不复用任何旧资产）
    await renderer.buildAssets()
    await renderer.writeStaticArtifacts()
    if (config.search !== false) {
      const indexed = await buildSearchIndex(dir)
      console.log(`oaspress serve：搜索索引就绪（${indexed.pages} 页）`)
    }
    return renderer
  }

  /**
   * 页面请求解析：代际匹配的缓存命中直接返回（LRU 触碰）；未命中或过代 →
   * 按当前渲染核重渲染（换核瞬间在途的旧代渲染**不回填**新代缓存，
   * 且换代瞬间完成的旧代响应会再用当前渲染核重渲染一次，保证资产可达）。
   */
  const renderCached = async (route: string): Promise<{ status: number; html: string }> => {
    const renderer = rendererOf()
    const generation = swapGeneration
    const cached = cache.get(route)
    if (cached !== undefined && cached.generation === swapGeneration) {
      cache.delete(route)
      cache.set(route, cached) // LRU 触碰
      return cached
    }
    // 单飞：同路由并发未命中只渲染一次
    const pendingRender = inflight.get(route)
    if (pendingRender !== undefined) return pendingRender
    const fresh = await renderer.renderRoute(route)
    inflight.delete(route)
    // 渲染期间发生换代：用新渲染核再渲染一次（旧代 HTML 引用的旧 hash 资产
    // 已不在新 staging 里），避免响应带上 404 的资产引用
    if (generation !== swapGeneration) {
      const retry = await rendererOf().renderRoute(route)
      if (retry.status === 200) {
        if (cache.size >= CACHE_MAX && !cache.has(route)) {
          const oldest = cache.keys().next().value
          if (oldest !== undefined) cache.delete(oldest)
        }
        cache.set(route, { status: retry.status, html: retry.html, generation: swapGeneration })
      }
      return retry
    }
    // 仅缓存 200：404 不占 LRU 槽位（防爬虫随机路径稀释真实页面缓存）
    if (fresh.status !== 200) return fresh
    if (cache.size >= CACHE_MAX && !cache.has(route)) {
      const oldest = cache.keys().next().value
      if (oldest !== undefined) cache.delete(oldest)
    }
    cache.set(route, { status: fresh.status, html: fresh.html, generation: swapGeneration })
    return fresh
  }

  /** 内容刷新一轮：构建进新 staging → 成功后原子切换服务根 + 代际号，旧 staging 延迟删除。 */
  const doRefresh = async (): Promise<void> => {
    const started = Date.now()
    const nextDir = nextStagingDir()
    const next = await bootInto(nextDir)
    // 原子切换：指针赋值（渲染缓存随代际号整体失效）；旧 staging 延迟删除
    // （在途请求仍在读旧文件——2.5s 宽限后清理）
    const prevDir = activeDir
    activeDir = nextDir
    current = next
    root = nextDir
    swapGeneration += 1
    cache.clear()
    console.log(`oaspress serve：内容变更已上线（staging 原子切换，${Date.now() - started}ms）`)
    // 多代保留：保留最近 2 代（当前 + 上一代），更旧的延迟删除
    pruneStaging()
    later(() => removeDir(prevDir), 2500)
  }

  /**
   * 串行刷新队列（按请求序号去重）：多次变更合并为一次；rebuild() 语义 =
   * 「等在途刷新完成后必然再跑一轮」（渲染当轮最新内容）；失败保留旧核继续
   * 服务，错误打印到终端，且**不清除后续请求的待刷标记**（失败后排队的刷新
   * 仍会执行）。
   */
  const requestRefresh = (): Promise<void> => {
    const seq = ++queuedSeq
    const run = refreshChain.then(async () => {
      if (ranSeq >= seq) return
      ranSeq = seq
      await doRefresh()
    })
    const settled = run.then(
      () => undefined,
      (error) => {
        console.error(
          `oaspress serve：内容刷新失败（继续服务上一次内容）——${error instanceof Error ? error.message.split('\n')[0] : String(error)}`,
        )
      },
    )
    refreshChain = settled
    return settled
  }

  const scheduleDebounced = (): void => {
    if (debounce !== null) clearTimeout(debounce)
    debounce = setTimeout(() => {
      debounce = null
      void requestRefresh()
    }, 200)
  }

  const noSlash = baseNoSlash(config.base)
  const base = config.base
  // Unicode 安全的 base 形态：解码（用于路径匹配，含段边界）与百分号编码
  // （用于 Location 头，Node 对非 ASCII 头会抛 ERR_INVALID_CHAR）
  let basePrefix = ''
  let encodedBasePrefix = ''
  if (base !== undefined && base !== '' && base !== '/') {
    try {
      basePrefix = decodeURIComponent(base).replace(/\/+$/, '')
    } catch {
      basePrefix = base.replace(/\/+$/, '')
    }
    encodedBasePrefix = encodeURI(basePrefix)
  }
  const noSlashEncoded = encodeURI(baseNoSlash(base))
  const hostOption = options.host === '' ? undefined : options.host
  const host = normalizeLoopbackBind(hostOption)
  const hostExplicit = hostOption !== undefined
  const port = options.port ?? 4182
  // 服务根：始终指向「当前正在服务的 staging 目录」（刷新成功后原子切换）
  let root = ''

  // 初始启动：构建进首个 staging 并切为服务根（失败清理 staging 后原样抛出）
  try {
    const dir = nextStagingDir()
    const renderer = await bootInto(dir)
    activeDir = dir
    current = renderer
    root = dir
  } catch (error) {
    removeDir(stageParent)
    throw error
  }

  const server = createServer((req, res) => {
    try {
      // 仅 GET / HEAD：其余方法 405 + Allow（SSR 服务器通行口径）
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.statusCode = 405
        res.setHeader('Allow', 'GET, HEAD')
        res.end('Method Not Allowed')
        return
      }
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
      // 子路径部署（Unicode 安全）：base 匹配走解码后的 pathname（含段边界），
      // Location 头统一用预编码形态（不把原始配置串直接写响应头）
      if (basePrefix !== '') {
        const redirect = (location: string): void => {
          res.statusCode = 302
          res.setHeader('Location', location)
          res.end()
        }
        if (rawPath === '/' || rawPath === noSlashEncoded) {
          redirect(`${encodedBasePrefix}/${parsed.search}`)
          return
        }
        if (pathname === basePrefix || pathname.startsWith(basePrefix + '/')) {
          pathname = pathname.slice(basePrefix.length) || '/'
        } else if (isPageRequest(pathname)) {
          redirect(`${encodedBasePrefix}${rawPath}${parsed.search}`)
          return
        }
      }

      // 页面类请求：按需 SSR（renderRoute 逐请求新鲜渲染 + 代际化 LRU 缓存）
      if (isPageRequest(pathname)) {
        void (async () => {
          try {
            const route = current!.normalizeRoute(pathname === '' ? '/' : pathname)
            const { status, html } = await renderCached(route)
            res.statusCode = status
            res.setHeader('Content-Type', MIME['.html'] ?? 'text/html; charset=utf-8')
            // 实时形态：HTML 永远回源验证（任何代理/浏览器缓存不得隐藏新内容）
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

      // 资源类请求：从当前 staging 静态分发（Vite 产物 / pagefind 索引包），
      // 目录穿越防御与 preview 同口径；单次 stat + ENOENT 转 404
      // （staging 延迟删除窗口内文件消失时，正确回 404 而非误报 500）
      let filePath = path.resolve(root, `.${pathname.startsWith('/') ? pathname : '/' + pathname}`)
      const rel = path.relative(root, filePath)
      if (rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) {
        res.statusCode = 403
        res.end('Forbidden')
        return
      }
      let stat: import('node:fs').Stats | undefined
      try {
        stat = statSync(filePath)
      } catch {
        stat = undefined
      }
      if (stat?.isDirectory()) filePath = path.join(filePath, 'index.html')
      let fileStat: import('node:fs').Stats | undefined
      try {
        fileStat = statSync(filePath)
      } catch {
        fileStat = undefined
      }
      if (!fileStat?.isFile()) {
        res.statusCode = 404
        res.setHeader('Content-Type', 'text/plain; charset=utf-8')
        res.end('404 Not Found')
        return
      }
      const ext = path.extname(filePath).toLowerCase()
      res.setHeader('Content-Type', MIME[ext] ?? 'application/octet-stream')
      // 缓存策略由渲染核 manifest 决定：仅确认带 hash 的 /assets/* 产物 immutable
      // （public/assets/* 与插件固定名资产 → no-cache，内容更新不被长缓存卡住）；
      // /pagefind/* 索引包短缓存
      const cacheControl = pathname.startsWith('/pagefind/')
        ? 'public, max-age=300'
        : rendererOf().cacheControlFor(pathname)
      res.setHeader('Cache-Control', cacheControl)
      // 压缩协商：客户端声明 br/gzip 且旁车文件存在 → 分发预压缩产物
      const encoding = pickEncoding(req.headers['accept-encoding'])
      const sidecar = encoding !== null
        ? filePath + (encoding === 'br' ? '.br' : '.gz')
        : null
      if (sidecar !== null && existsSync(sidecar) && statSync(sidecar).isFile()) {
        res.setHeader('Content-Encoding', encoding!)
        res.setHeader('Content-Length', String(statSync(sidecar).size))
        createReadStream(sidecar).on('error', () => {
          if (!res.writableEnded) res.destroy()
        }).pipe(res)
        return
      }
      // 无旁车 / 客户端不支持压缩 → 原文件直传
      res.setHeader('Content-Length', String(statSync(filePath).size))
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

  // 监听：错误翻译成友好中文（复用 preview 口径）；失败时清理 staging 防泄漏
  try {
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
  } catch (error) {
    removeDir(stageParent)
    throw error
  }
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

  // 内容监听（listen 成功后建立，防启动失败泄漏 watcher）：
  // 主内容目录 + 全部本地版本目录（递归）；平台不支持时降级为启动时快照
  watchers = []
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

  const close = async (): Promise<void> => {
    if (closed) return
    closing = true
    if (debounce !== null) clearTimeout(debounce)
    debounce = null
    for (const watcher of watchers.splice(0)) watcher.close()
    clearTimers()
    // 等在途刷新链收尾（上限 10s，防编排器无限等待），随后强制收尾连接
    await Promise.race([
      refreshChain,
      new Promise<void>((resolve) => setTimeout(resolve, 10_000)),
    ])
    server.closeIdleConnections?.()
    await Promise.race([
      new Promise<void>((resolve) => server.close(() => resolve())),
      new Promise<void>((resolve) => setTimeout(resolve, 5_000)),
    ])
    server.closeAllConnections?.()
    removeDir(stageParent)
    closed = true
  }

  return {
    server,
    rebuild: async (): Promise<void> => {
      if (closing || closed) throw new Error('serve 已关闭，无法触发内容刷新')
      await requestRefresh()
    },
    close,
  }
}
