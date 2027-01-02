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
 *   （按渲染代际失效，旧代在途结果绝不回填新代；填充时预生成 br / gz 表示，
 *   命中零压缩开销）；
 * - 传输协商：HTML 与静态产物 ETag/304（If-None-Match）+ Accept-Encoding
 *   压缩协商（Vary 分桶，压缩表示独立校验器）；静态文件单区间 Range
 *   （206 / 416，媒体拖动与断点续传）；500 兜底优先用站点自定义 500.md（走完整
 *   布局 / 插件 / 资产管线），缺省回内置自包含 HTML 页（零外部依赖）；
 * - 资源类请求 → 从当前 staging 目录静态分发（启动与每次刷新生成 br / gz
 *   预压缩旁车，Accept-Encoding 直发）；缓存策略由渲染核 manifest 决定：
 *   仅确认带 hash 的 /assets/* 产物 immutable（public/ 与插件固定名资产
 *   no-cache），/pagefind/* 索引包短缓存；
 * - 内容变更（contentDir + versions 本地版本目录递归监听）→ 防抖 200ms →
 *   串行刷新队列构建新 staging（资产 / 快照 / SEO / pagefind 全量自包含）→
 *   原子切换服务根；刷新失败保留当前 staging 继续服务，错误打印到终端；
 *   旧 staging 在途流引用计数删除（计数归零即删 + 60s 强制上限防泄漏，
 *   慢客户端跨重建不再被固定窗口截断）；
 * - **从不写静态产物目录 outDir**——静态 build 产物与实时 staging 彻底分离；
 *   staging 放系统临时目录按实例隔离（mkdtemp 唯一目录），多实例互不干扰；
 * - 配置文件变更需重启进程（dev 才有配置热重载）；
 * - base 子路径（Unicode 安全：解码路径匹配 + 预编码 Location）/ 302 归一 /
 *   本机回环归一 / 友好监听错误复用 preview 同口径。
 */

import { createReadStream, mkdtempSync, rmSync, statSync, watch, type FSWatcher } from 'node:fs'
import { createServer, type Server, type ServerResponse } from 'node:http'
import { brotliCompressSync, constants as zlibConstants, gzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { networkInterfaces, tmpdir } from 'node:os'
import path from 'node:path'
import type { DocsConfig, ResolvedDocsConfig } from './types.js'
import { baseNoSlash, stripBase, withBase } from './base.js'
import { buildSearchIndex } from './search-index.js'
import { resolveLocalVersions } from './versions.js'
import { MIME, friendlyListenError, isPageRequest, normalizeLoopbackBind } from './preview.js'
import { createSiteRenderer, resolvePaths, precompressStaging, type SiteRenderer, INTERNAL_ERROR_HTML } from './ssg.js'

/** 动态 Brotli 压缩质量：5 是「压缩率 / 单核耗时」的通行平衡点（11 只用于构建期预压缩）。 */
const BROTLI_DYNAMIC_QUALITY = 5

/** 包版本号（/healthz 暴露；相对模块定位 package.json，读不到回退 'unknown' 不阻断）。 */
const SERVE_VERSION: string = (() => {
  try {
    const require = createRequire(import.meta.url)
    const manifest = require('../package.json') as { version?: unknown }
    return typeof manifest.version === 'string' && manifest.version !== '' ? manifest.version : 'unknown'
  } catch {
    return 'unknown'
  }
})()

/** 日志格式：pretty（人读单行，缺省）| json（单行 JSON，Loki / ClickHouse 直采）。 */
export type ServeLogFormat = 'pretty' | 'json'

/** serve 统一日志器：info / warn / error / request（访问日志）。 */
export interface ServeLogger {
  info(msg: string, attrs?: Record<string, unknown>): void
  warn(msg: string, attrs?: Record<string, unknown>): void
  error(msg: string, attrs?: Record<string, unknown>): void
  request(entry: { method: string; path: string; status: number; durationMs: number }): void
}

/** 日志行保留键：attrs 里同名键剔除后再展开，保证采集侧键稳定契约不被调用方破坏。 */
const LOG_RESERVED_KEYS = new Set(['time', 'level', 'msg'])

/** 键名与类型恒定（采集侧契约）：json 行 = { time, level, msg, ...attrs }。 */
export function createLogger(format: ServeLogFormat): ServeLogger {
  const emit = (level: 'info' | 'warn' | 'error', msg: string, attrs?: Record<string, unknown>): void => {
    const safeAttrs =
      attrs === undefined
        ? undefined
        : Object.fromEntries(Object.entries(attrs).filter(([key]) => !LOG_RESERVED_KEYS.has(key)))
    if (format === 'json') {
      const line = JSON.stringify({ time: new Date().toISOString(), level, msg, ...safeAttrs })
      // 全级别统一 stdout：「全行 JSON」采集契约（pino 惯例）——error 也走
      // stdout，单流采集（只抓 stdout）不丢日志、不混入非 JSON 文本
      console.log(line)
      return
    }
    const suffix =
      safeAttrs === undefined || Object.keys(safeAttrs).length === 0
        ? ''
        : ' ' +
          Object.entries(safeAttrs)
            .map(([key, value]) => `${key}=${typeof value === 'string' ? value : JSON.stringify(value)}`)
            .join(' ')
    const text = `oaspress serve：${msg}${suffix}`
    if (level === 'error') console.error(text)
    else if (level === 'warn') console.warn(text)
    else console.log(text)
  }
  return {
    info: (msg, attrs) => emit('info', msg, attrs),
    warn: (msg, attrs) => emit('warn', msg, attrs),
    error: (msg, attrs) => emit('error', msg, attrs),
    request: ({ method, path, status, durationMs }) => {
      if (format === 'json') {
        console.log(JSON.stringify({ time: new Date().toISOString(), level: 'info', msg: 'request', method, path, status, durationMs }))
      } else {
        console.log(`[${method}] ${path} ${status} ${durationMs}ms`)
      }
    },
  }
}

/** 内容摘要 token（sha256 base64url 前 27 字符）——HTML ETag 组装用。 */
function contentHashToken(content: string | Buffer): string {
  return createHash('sha256').update(content).digest('base64url').slice(0, 27)
}
/** 静态文件弱校验器（size + mtimeMs 十六进制拼接）。 */
function fileEtag(stat: import('node:fs').Stats): string {
  return `W/"${stat.size.toString(16)}-${stat.mtimeMs.toString(16)}"`
}
/** If-None-Match 请求头与当前 ETag 匹配判定（逗号分隔多值与 `*` 容错；弱比较足够——校验器由本服签发并原样回传）。 */
function etagMatches(ifNoneMatch: string | string[] | undefined, etag: string): boolean {
  if (!ifNoneMatch) return false
  const values = Array.isArray(ifNoneMatch) ? ifNoneMatch : [ifNoneMatch]
  return values.some((v) => v.trim() === etag || v.trim() === 'W/' + etag || v.trim() === '*')
}
/**
 * 解析单区间 Range 头（RFC 9110 §14.2）：返回 null = 格式非法（含多区间，
 * 忽略并回全量 200）；'unsatisfiable' = 首字节越界（416，附全量范围提示头）；
 * 否则为可满足的闭区间（后缀形态 `bytes=-N` 折算为起止字节）。
 */
function parseRange(
  header: string,
  fileSize: number,
): { start: number; end: number } | 'unsatisfiable' | null {
  const match = header.match(/^bytes=(\d*)-(\d*)$/)
  if (match === null) return null
  const startText = match[1] ?? ''
  const endText = match[2] ?? ''
  if (startText === '' && endText === '') return null
  if (startText === '') {
    // 后缀区间：bytes=-N → 最后 N 字节（suffix ≤ 0 视为非法，回全量）
    const suffix = Number.parseInt(endText, 10)
    if (Number.isNaN(suffix) || suffix <= 0) return null
    if (fileSize === 0) return 'unsatisfiable'
    return { start: Math.max(0, fileSize - suffix), end: fileSize - 1 }
  }
  const start = Number.parseInt(startText, 10)
  const end = endText !== '' ? Number.parseInt(endText, 10) : fileSize - 1
  if (Number.isNaN(start) || Number.isNaN(end)) return null
  // 显式 end 才做序判（开放形态 `bytes=N-` 的 start > fileSize-1 属不可满足，非非法）
  if (endText !== '' && start > end) return null
  if (start >= fileSize) return 'unsatisfiable'
  return { start, end: Math.min(end, fileSize - 1) }
}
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

/**
 * 页面 LRU 缓存条目：身份表示与预压缩表示（br / gz）在填充时一次性生成，
 * 缓存命中后按 Accept-Encoding 直接取用——压缩开销只花在未命中渲染上。
 */
interface PageCacheEntry {
  status: number
  /** 身份表示（UTF-8 原文）。 */
  body: Buffer
  /** Brotli 预压缩表示（仅 200 页；动态质量 5）。 */
  br: Buffer | null
  /** gzip 预压缩表示（仅 200 页）。 */
  gz: Buffer | null
  /** 身份表示内容摘要 token（sha256 base64url 前 27 字符，ETag 组装用）。 */
  etagToken: string
  /** 渲染代际（staging 换代即整体失效）。 */
  generation: number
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
  config: ResolvedDocsConfig
  configDir: string
  port?: number
  host?: string
  /** 日志格式：CLI --log-format 优先，缺省读 OASPRESS_LOG_FORMAT，再缺省 pretty。 */
  logFormat?: ServeLogFormat
}): Promise<ServeServerHandle> {
  const { config, configDir } = options
  const envFormat = process.env.OASPRESS_LOG_FORMAT
  const logFormat: ServeLogFormat =
    options.logFormat ?? (envFormat === 'json' || envFormat === 'pretty' ? envFormat : 'pretty')
  const logger = createLogger(logFormat)
  if (options.logFormat === undefined && envFormat !== undefined && envFormat !== 'json' && envFormat !== 'pretty') {
    logger.warn('OASPRESS_LOG_FORMAT 非法（仅 pretty | json），已回退 pretty', { received: envFormat })
  }
  const { contentDir } = resolvePaths(config, configDir)
  const staticOutDir = resolvePaths(config, configDir).outDir
  // staging 放系统临时目录 mkdtemp（按实例唯一）——**绝不能放 contentDir 内**
  // （serve 递归监听 contentDir，staging 写盘会自己触发自己 → 无限刷新循环），
  // 也不能与静态产物目录 outDir 重合（互相覆盖）。前缀含 pid：并行测试进程
  // 各自隔离，互不读到对方的 staging 根
  const stageParent = mkdtempSync(path.join(tmpdir(), `oaspress-serve-${process.pid}-`))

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
  /** 最近一次内容刷新状态（/healthz 暴露；初始为启动即一次成功刷新）。 */
  let lastRefresh: { ok: boolean; at: string; durationMs?: number; error?: string } = {
    ok: true,
    at: new Date().toISOString(),
  }
  let queuedSeq = 0
  let ranSeq = 0
  /** staging 目录按创建顺序（active 为最后一个）；保留最近 2 代，更早的延迟删除。 */
  const stagingOrder: string[] = []
  const deletedStaging = new Set<string>()
  /** 在途静态流（per staging root 计数）：prune 遇活动流改登记待删，归零即删。 */
  const activeStreams = new Map<string, Set<object>>()
  /** 有待删登记但因在途流搁置的目录（归零即删 / 重试驱动，60s 上限强制）。 */
  const pendingDeleteDirs = new Set<string>()
  /** 已排期的删除（staging 代际单调不复用，集合只增不减即可幂等）。 */
  const deleteScheduled = new Set<string>()
  /** 目录仍存在？（删除结果观测；removeDir 容错吞错，以此判定真实结果） */
  const dirExists = (dir: string): boolean => {
    try {
      statSync(dir)
      return true
    } catch {
      return false
    }
  }
  /** 删除目录（最多 4 次尝试、间隔 5s；仍失败保留 pendingDeleteDirs 登记待重试）。 */
  const tryDeleteDir = (dir: string, attempt = 0): void => {
    removeDir(dir)
    if (!dirExists(dir) || attempt >= 3) {
      if (!dirExists(dir)) pendingDeleteDirs.delete(dir)
      return
    }
    pendingDeleteDirs.add(dir)
    later(() => tryDeleteDir(dir, attempt + 1), 5000)
  }
  /** 同路由并发未命中的单飞在途渲染（防缓存未命中风暴）。 */
  const inflight = new Map<string, Promise<PageCacheEntry>>()
  const cache = new Map<string, PageCacheEntry>()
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

  // ── 500 兜底链：正文取渲染核 500 页（站点 500.md 或内置自包含页），每代 boot 后
  //    异步预热进 fallback500Html——同步异常路径（外层 catch）不能 await，用内存快照；
  //    预热失败保留内置页（500.md 自身写坏等），兜底链绝不递归失败 ──
  let fallback500Html: string = INTERNAL_ERROR_HTML
  const warm500Fallback = (renderer: SiteRenderer): void => {
    void renderer.render500().then(
      (html) => {
        fallback500Html = html
      },
      () => {
        /* 保留内置页 */
      },
    )
  }
  /** 统一 500 兜底响应（页面渲染失败 / 未预期异常共用；HEAD 由 Node 抑制响应体）。 */
  const sendInternalError = (res: ServerResponse): void => {
    if (res.headersSent) {
      if (!res.writableEnded) res.end()
      return
    }
    const html = fallback500Html
    res.statusCode = 500
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Content-Length', String(Buffer.byteLength(html)))
    res.end(html)
  }

  /** 下一个 staging 目录：单调递增代际（永不复用，杜绝轮换撞名误删）。 */
  const nextStagingDir = (): string => {
    stageSeq += 1
    const dir = path.join(stageParent, `staging-${stageSeq}`)
    stagedDirs.add(dir)
    stagingOrder.push(dir)
    return dir
  }

  /** 在静态响应开始时登记在途流（按请求时点的服务根——换核后 root 已指向新代，
   *  读旧文件的流必须挂旧目录的计数）；流 close / error / 客户端断开都会触发释放。 */
  const acquireStream = (dir: string): object => {
    const token = {}
    const set = activeStreams.get(dir) ?? new Set<object>()
    set.add(token)
    activeStreams.set(dir, set)
    return token
  }
  const releaseStream = (dir: string, token: object): void => {
    const set = activeStreams.get(dir)
    if (set === undefined) return
    set.delete(token)
    if (set.size === 0) {
      activeStreams.delete(dir)
      // 计数归零且该目录已出保留窗（有待删登记）→ 实际删除（带重试）
      if (pendingDeleteDirs.has(dir)) {
        pendingDeleteDirs.delete(dir)
        tryDeleteDir(dir)
      }
    }
  }
  /** 删除调度：无在途流 → 2.5s 宽限后删；有在途流 → 登记待删（归零即删 + 60s 强制上限防泄漏）。
   *  幂等：同一目录多次调度（prevDir 直调 + pruneStaging 遍历）只排一次。 */
  const scheduleDelete = (dir: string): void => {
    if (deleteScheduled.has(dir)) return
    deleteScheduled.add(dir)
    if ((activeStreams.get(dir)?.size ?? 0) > 0) {
      pendingDeleteDirs.add(dir)
      later(() => {
        pendingDeleteDirs.delete(dir)
        tryDeleteDir(dir)
      }, 60_000)
      return
    }
    later(() => tryDeleteDir(dir), 2500)
  }

  /** 保留最近 2 代（当前 + 上一代），更旧的经删除调度（在途流感知）。 */
  const pruneStaging = (): void => {
    while (stagingOrder.length > 2) {
      const dir = stagingOrder.shift()!
      if (dir === activeDir || deletedStaging.has(dir)) continue
      deletedStaging.add(dir)
      scheduleDelete(dir)
    }
  }

  /** 构建进指定 staging 目录（清空 → 渲染核 → 资产 → 静态产物 → pagefind 索引）。 */
  const bootInto = async (dir: string): Promise<SiteRenderer> => {
    if (path.resolve(dir) === path.resolve(staticOutDir)) {
      throw new Error('staging 目录不得与静态产物目录（outDir）重合')
    }
    if (dir === activeDir) throw new Error(`staging 目录 ${dir} 正在服务，禁止清空重建`)
    removeDir(dir)
    const renderer = await createSiteRenderer({ config: { ...config, outDir: dir }, configDir, logger })
    // 资产随刷新无条件重建（全站 Vite 构建秒级——每个 staging 自包含全量产物，
    // 语言/脚本集合变化由 structuralSignature 反映，保守起见不复用任何旧资产）
    await renderer.buildAssets()
    await renderer.writeStaticArtifacts()
    if (config.search !== false) {
      const indexed = await buildSearchIndex(dir)
      logger.info('搜索索引就绪', { pages: indexed.pages })
    }
    // 静态资源 br / gz 预压缩旁车（含 pagefind 运行文件，与 build 驱动同口径）：
    // serve 静态分发按 Accept-Encoding 协商旁车，JS / CSS / 字体不再回退原文件直传
    await precompressStaging(dir)
    return renderer
  }

  /**
   * 页面请求解析：代际匹配的缓存命中直接返回（LRU 触碰）；未命中或过代 →
   * 按当前渲染核重渲染（换核瞬间在途的旧代渲染**不回填**新代缓存，
   * 且换代瞬间完成的旧代响应会再用当前渲染核重渲染一次，保证资产可达）。
   * 缓存条目在填充时一次性生成身份 + br / gz 预压缩表示与内容摘要 token。
   */
  const makeEntry = (rendered: { status: number; html: string }, generation: number): PageCacheEntry => {
    const body = Buffer.from(rendered.html, 'utf8')
    const cacheable = rendered.status === 200
    return {
      status: rendered.status,
      body,
      br: cacheable
        ? brotliCompressSync(body, { params: { [zlibConstants.BROTLI_PARAM_QUALITY]: BROTLI_DYNAMIC_QUALITY } })
        : null,
      gz: cacheable ? gzipSync(body) : null,
      etagToken: contentHashToken(body),
      generation,
    }
  }
  /** LRU 写入：满则逐出最旧（Map 迭代序 = 插入序；命中走 delete + set 触碰）。 */
  const lruPut = (route: string, entry: PageCacheEntry): void => {
    if (cache.size >= CACHE_MAX && !cache.has(route)) {
      const oldest = cache.keys().next().value
      if (oldest !== undefined) cache.delete(oldest)
    }
    cache.set(route, entry)
  }
  const renderCached = async (route: string): Promise<PageCacheEntry> => {
    const renderer = rendererOf()
    const generation = swapGeneration
    const cached = cache.get(route)
    if (cached !== undefined && cached.generation === swapGeneration) {
      cache.delete(route)
      cache.set(route, cached) // LRU 触碰
      return cached
    }
    // 单飞：同路由并发未命中共享同一次在途渲染（set / finally delete 配对）
    const pending = inflight.get(route)
    if (pending !== undefined) return pending
    const promise = (async (): Promise<PageCacheEntry> => {
      const fresh = await renderer.renderRoute(route)
      // 渲染期间发生换代：用新渲染核再渲染一次（旧代 HTML 引用的旧 hash 资产
      // 已不在新 staging 里），避免响应带上 404 的资产引用
      if (generation !== swapGeneration) {
        const retry = await rendererOf().renderRoute(route)
        const entry = makeEntry(retry, swapGeneration)
        if (retry.status === 200) lruPut(route, entry)
        return entry
      }
      // 仅缓存 200：404 不占 LRU 槽位（防爬虫随机路径稀释真实页面缓存）
      const entry = makeEntry(fresh, generation)
      if (fresh.status === 200) lruPut(route, entry)
      return entry
    })()
    inflight.set(route, promise)
    try {
      return await promise
    } finally {
      inflight.delete(route)
    }
  }

  /** 内容刷新一轮：构建进新 staging → 成功后原子切换服务根 + 代际号，旧 staging 引用计数删除。 */
  const doRefresh = async (): Promise<void> => {
    const started = Date.now()
    const nextDir = nextStagingDir()
    try {
      const next = await bootInto(nextDir)
      // 原子切换：指针赋值（渲染缓存随代际号整体失效）；旧 staging 删除调度
      //（在途流引用计数：归零即删，慢客户端不被截断，60s 强制上限防泄漏）
      const prevDir = activeDir
      activeDir = nextDir
      current = next
      root = nextDir
      swapGeneration += 1
      cache.clear()
      lastRefresh = { ok: true, at: new Date().toISOString(), durationMs: Date.now() - started }
      logger.info('内容变更已上线（staging 原子切换）', { durationMs: Date.now() - started })
      warm500Fallback(next)
      // 多代保留：保留最近 2 代（当前 + 上一代），更旧的经删除调度（在途流感知）
      pruneStaging()
      scheduleDelete(prevDir)
    } catch (error) {
      lastRefresh = {
        ok: false,
        at: new Date().toISOString(),
        durationMs: Date.now() - started,
        error: error instanceof Error ? error.message.split('\n')[0] : String(error),
      }
      removeDir(nextDir)
      throw error
    }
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
        logger.error('内容刷新失败（继续服务上一次内容）', {
          error: error instanceof Error ? error.message.split('\n')[0] : String(error),
        })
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
    warm500Fallback(renderer)
  } catch (error) {
    removeDir(stageParent)
    throw error
  }

  const server = createServer((req, res) => {
    try {
      const parsed = new URL(req.url ?? '/', 'http://localhost')
      const rawPath = parsed.pathname
      // 访问日志（含 405 等非 GET/HEAD 响应；/healthz 探针除外防 K8s 探针刷屏；
      // 状态码在响应 finish 时取定值）——登记在方法门之前，任何方法的响应都有日志
      if (rawPath !== '/healthz' && rawPath !== '/healthz/') {
        const requestStarted = Date.now()
        res.on('finish', () => {
          logger.request({
            method: req.method ?? 'GET',
            path: rawPath,
            status: res.statusCode,
            durationMs: Date.now() - requestStarted,
          })
        })
      }
      // 仅 GET / HEAD：其余方法 405 + Allow（SSR 服务器通行口径）
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.statusCode = 405
        res.setHeader('Allow', 'GET, HEAD')
        res.end('Method Not Allowed')
        return
      }
      // 健康检查：探针打服务根（不随 base 前缀偏移）；进程存活即 200，
      // 刷新失败仍 200（服务在用上一代内容），readiness 语义交给 lastRefresh 字段自判
      if (rawPath === '/healthz' || rawPath === '/healthz/') {
        res.statusCode = 200
        res.setHeader('Content-Type', 'application/json; charset=utf-8')
        res.setHeader('Cache-Control', 'no-store')
        res.end(
          JSON.stringify({
            ok: true,
            name: 'oaspress-serve',
            version: SERVE_VERSION,
            uptimeSec: Math.floor(process.uptime()),
            generation: swapGeneration,
            lastRefresh,
          }),
        )
        return
      }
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
            const entry = await renderCached(route)
            // 表示协商：预压缩表示在缓存填充时已生成，命中零压缩开销。
            // 压缩表示用带编码后缀的弱校验器（表示不同 → 校验器不同，RFC 9110）
            const encoding = pickEncoding(req.headers['accept-encoding'])
            const compressed =
              encoding !== null && entry.status === 200
                ? encoding === 'br'
                  ? entry.br
                  : entry.gz
                : null
            const etag = compressed !== null ? `W/"${entry.etagToken}-${encoding}"` : `"${entry.etagToken}"`
            res.statusCode = entry.status
            res.setHeader('Content-Type', MIME['.html'] ?? 'text/html; charset=utf-8')
            // 实时形态：HTML 永远回源验证（任何代理/浏览器缓存不得隐藏新内容）；
            // 协商响应必须带 Vary，共享缓存按 Accept-Encoding 分桶
            res.setHeader('Cache-Control', 'no-cache')
            res.setHeader('Vary', 'Accept-Encoding')
            res.setHeader('ETag', etag)
            if (etagMatches(req.headers['if-none-match'], etag)) {
              res.statusCode = 304
              res.end()
              return
            }
            const body = compressed ?? entry.body
            if (compressed !== null) res.setHeader('Content-Encoding', encoding!)
            res.setHeader('Content-Length', String(body.length))
            res.end(body)
          } catch (error) {
            logger.error('页面渲染失败', {
              error: error instanceof Error ? error.message : String(error),
            })
            sendInternalError(res)
          }
        })()
        return
      }

      // 资源类请求：从当前 staging 静态分发（Vite 产物 / pagefind 索引包），
      // 目录穿越防御与 preview 同口径；单次 stat + ENOENT 转 404
      // （staging 延迟删除窗口内文件消失时，正确回 404 而非误报 500）。
      // servedRoot = 请求时点的服务根：换代后 root 指向新代，读旧文件的流挂旧目录计数
      const servedRoot = root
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
      if (fileStat === undefined || !fileStat.isFile()) {
        res.statusCode = 404
        res.setHeader('Content-Type', 'text/plain; charset=utf-8')
        res.end('404 Not Found')
        return
      }
      const ext = path.extname(filePath).toLowerCase()
      // rss.xml 用专用 Content-Type（sitemap 等其余 .xml 仍 application/xml）
      res.setHeader(
        'Content-Type',
        ext === '.xml' && pathname.endsWith('/rss.xml')
          ? 'application/rss+xml; charset=utf-8'
          : (MIME[ext] ?? 'application/octet-stream'),
      )
      // 缓存策略由渲染核 manifest 决定：仅确认带 hash 的 /assets/* 产物 immutable
      // （public/assets/* 与插件固定名资产 → no-cache，内容更新不被长缓存卡住）；
      // /pagefind/* 索引包短缓存
      const cacheControl = pathname.startsWith('/pagefind/')
        ? 'public, max-age=300'
        : rendererOf().cacheControlFor(pathname)
      res.setHeader('Cache-Control', cacheControl)
      res.setHeader('Vary', 'Accept-Encoding')
      // 弱 ETag（size + mtime）+ 304：hash 产物 immutable 不回源，其余产物省重复传输；
      // Accept-Ranges 预告分段能力（媒体拖动 / 断点续传）
      const etag = fileEtag(fileStat)
      res.setHeader('ETag', etag)
      res.setHeader('Accept-Ranges', 'bytes')
      if (etagMatches(req.headers['if-none-match'], etag)) {
        res.statusCode = 304
        res.end()
        return
      }
      // 流式分发：在途流按请求时点的服务根计数（close / error / 客户端断开均释放），
      // 删除调度据此感知——慢客户端不再被固定 2.5s 窗口截断。
      // 客户端中断（res 'close'）必须销毁源流：pipe 不会自动 destroy 源 ReadStream，
      // 不销毁则源流挂起、计数永不归零，staging 目录泄漏（Windows 下 fd 锁连 60s
      // 强制删除也回收不了）；releaseStream 以 Set 语义天然幂等
      const streamFile = (target: string, range?: { start: number; end: number }): void => {
        const token = acquireStream(servedRoot)
        const stream = createReadStream(target, range ?? undefined)
        stream.on('close', () => releaseStream(servedRoot, token))
        stream.on('error', () => {
          if (!res.writableEnded) res.destroy()
        })
        res.on('close', () => stream.destroy())
        stream.pipe(res)
      }
      // Range：单区间 206 / 416；与压缩旁车互斥（分段语义针对原文件字节）。
      // HEAD 只回能力头不回体；格式非法（含多区间）→ 忽略，回全量 200
      const rangeHeader = req.headers.range
      if (req.method !== 'HEAD' && typeof rangeHeader === 'string') {
        const range = parseRange(rangeHeader, fileStat.size)
        if (range === 'unsatisfiable') {
          res.statusCode = 416
          res.setHeader('Content-Range', `bytes */${fileStat.size}`)
          res.end()
          return
        }
        if (range !== null) {
          res.statusCode = 206
          res.setHeader('Content-Range', `bytes ${range.start}-${range.end}/${fileStat.size}`)
          res.setHeader('Content-Length', String(range.end - range.start + 1))
          streamFile(filePath, range)
          return
        }
      }
      // 压缩协商：客户端声明 br/gzip 且旁车文件存在 → 分发预压缩产物
      const encoding = pickEncoding(req.headers['accept-encoding'])
      if (encoding !== null) {
        const sidecar = `${filePath}.${encoding}`
        try {
          const sidecarStat = statSync(sidecar)
          if (sidecarStat.isFile()) {
            res.setHeader('Content-Encoding', encoding)
            res.setHeader('Content-Length', String(sidecarStat.size))
            streamFile(sidecar)
            return
          }
        } catch {
          /* 无旁车 → 原文件直传 */
        }
      }
      // 无旁车 / 客户端不支持压缩 → 原文件直传
      res.setHeader('Content-Length', String(fileStat.size))
      streamFile(filePath)
    } catch {
      // 任何未预期异常绝不冒泡成进程级 uncaughtException 打崩 serve：统一回 500
      sendInternalError(res)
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
          logger.error('服务器错误', { error: error instanceof Error ? error.message : String(error) })
        })
        resolvePromise()
      })
    })
  } catch (error) {
    removeDir(stageParent)
    throw error
  }
  const rootDisplay = withBase(config.base, '/')
  logger.info(`serve → http://localhost:${port}${rootDisplay}`)
  if (host === '0.0.0.0' || host === '::') {
    for (const address of lanIpv4Addresses()) {
      logger.info(`serve 局域网地址 → http://${address}:${port}${rootDisplay}`)
    }
  } else if (hostExplicit && host !== 'localhost' && host !== '127.0.0.1') {
    logger.info(`serve 监听地址 → http://${host}:${port}${rootDisplay}`)
  } else if (!hostExplicit) {
    logger.info('serve 仅本机可访问；`--host 0.0.0.0` 开放局域网')
  }

  // 内容监听（listen 成功后建立，防启动失败泄漏 watcher）：
  // 主内容目录 + 全部本地版本目录（递归）；平台不支持时降级为启动时快照
  watchers = []
  const watchRoots = [contentDir, ...resolveLocalVersions(config, configDir).map((v) => v.dirAbs)]
  for (const root of watchRoots) {
    try {
      const watcher = watch(root, { recursive: true }, () => scheduleDebounced())
      watcher.on('error', (error) => {
        logger.error('文件监听出错，内容变更需手动重启', {
          error: error instanceof Error ? error.message : String(error),
        })
      })
      watchers.push(watcher)
    } catch (error) {
      logger.warn('该平台不支持递归文件监听，退化为启动时快照（内容变更需手动重启）', {
        error: error instanceof Error ? error.message : String(error),
      })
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
