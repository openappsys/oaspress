/** preview：极简静态服务器，服务构建产物目录（支持 config.base 子路径前缀）。 */

import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { networkInterfaces } from 'node:os'
import path from 'node:path'
import { baseNoSlash, stripBase, withBase } from './base.js'

/** MIME 映射（preview 与 serve 共用同一套静态分发型别）。 */
export const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.map': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
}

/** 本机非回环 IPv4 地址列表（用于通配监听时提示局域网访问地址）。 */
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
 * 把监听期错误翻译成带处置建议的中文提示（dev / preview 共用同一口径）：
 * - EADDRINUSE：端口被占用 → 换 --port 或释放占用进程；
 * - EACCES：无监听权限（<1024 需特权）→ 换端口；
 * - EADDRNOTAVAIL / ENOTFOUND：host 不是本机可绑定地址 → 检查 host 配置；
 * - 其余错误原样透传（保留原始信息）。
 */
export function friendlyListenError(error: unknown, port: number, host?: string): Error {
  const code = typeof error === 'object' && error !== null && 'code' in error
    ? String((error as { code: unknown }).code)
    : ''
  const message = error instanceof Error ? error.message : String(error)
  const hostDisplay = host ?? 'localhost'
  // Vite dev server strictPort 下端口占用抛的是自包装错误（无 code，message 形如
  // "Port 4180 is already in use"），一并归一为同一中文口径
  const busyMatch = message.match(/Port (\d+) is already in use/)
  if (code === 'EADDRINUSE' || busyMatch !== null) {
    return new Error(`端口 ${busyMatch?.[1] ?? port} 已被占用，请换用 --port <其他端口> 或释放占用该端口的进程后重试`)
  }
  if (code === 'EACCES') {
    return new Error(`端口 ${port} 无监听权限（1024 以下端口通常需要特权），请换用 --port <其他端口>`)
  }
  if (code === 'EADDRNOTAVAIL' || code === 'ENOTFOUND') {
    return new Error(
      `监听地址无效：${hostDisplay} 不是本机可绑定的地址，请检查配置文件 host 或 --host 参数（本机回环用 127.0.0.1，开放局域网用 0.0.0.0）`,
    )
  }
  return error instanceof Error ? error : new Error(String(error))
}

/** 是否是「页面类」请求：无扩展名或 .html（资源请求不做 base 重定向）。
 * preview（静态文件回退 404.html）与 serve（按需渲染路由）共用同一判定。 */
export function isPageRequest(pathname: string): boolean {
  if (pathname.endsWith('/')) return true
  const last = pathname.slice(pathname.lastIndexOf('/') + 1)
  return !last.includes('.') || last.endsWith('.html')
}

/**
 * 监听 host 归一：「缺省（undefined / 空串）与显式 'localhost'」语义为本机回环 →
 * 统一绑定字面量 '127.0.0.1'（dev 与 preview 同口径）。Linux 容器里 'localhost'
 * 的双栈解析（127.0.0.1 / ::1）不确定，Node 监听与客户端探测跨地址不做回退，
 * 字面量绑定让监听地址确定、与测试探测同侧必达；显式 '::1' / '0.0.0.0' /
 * 局域网 IP 等其他值原样透传。终端打印给用户的 URL 仍用 localhost（浏览器自带
 * 回环回退，不影响访问体验）。
 */
export function normalizeLoopbackBind(host: string | undefined): string {
  if (host === undefined || host === '' || host === 'localhost') return '127.0.0.1'
  return host
}

/**
 * 启动静态 preview 服务器（长驻进程，启动即返回）。
 * `host` 未配置或显式 `'localhost'` 时绑定字面量 127.0.0.1（仅本机回环，安全默认，
 * 见 normalizeLoopbackBind；空串 host 视同未配置，防 API 直调 `listen('')` 绑定
 * 全部接口）；显式配置（config.host 或 CLI --host / 裸 --host）按给定地址绑定
 * （0.0.0.0 开放局域网）。监听失败（端口占用 / 无效地址）抛带处置建议的中文错误，
 * 由 CLI 统一以非零码退出。
 * `base` 为子路径部署前缀（`config.base`，可选）：
 * - 带 base 前缀的请求剥回产物根相对路径后读文件（`/oaspress/guide/a` →
 *   `outDir/guide/a/index.html`，产物平铺模型，与 GitHub Pages 挂载一致）；
 * - `/` 与 base 无尾斜杠形态 302 到 `<base>/`；不在 base 下的页面类请求
 *   302 到带前缀路径（防迷路），资源类请求按普通 404 处理。
 */
export async function startPreviewServer(options: {
  distDir: string
  port?: number
  host?: string
  base?: string
}): Promise<Server> {
  const root = path.resolve(options.distDir)
  if (!existsSync(path.join(root, 'index.html'))) {
    throw new Error(`输出目录不存在或未构建：${root}（先运行 oaspress build）`)
  }
  const port = options.port ?? 4181
  // 空串 host 兜底为未配置：API 直调传 '' 时 http listen 会绑定全部接口（node 把
  // 空串视同通配 host），归一成 undefined 走下方安全默认
  const hostOption = options.host === '' ? undefined : options.host
  // 回环归一：未配置 host 或显式 'localhost'（配置与 --host 都按此口径）统一绑
  // 字面量 127.0.0.1（仅本机回环，监听地址确定，与文档一致）；显式 host 照旧按
  // 给定地址绑定（0.0.0.0 / 具体 IP / ::1 均可）
  const host = normalizeLoopbackBind(hostOption)
  const hostExplicit = hostOption !== undefined
  const base = options.base
  const noSlash = baseNoSlash(base)

  const server = createServer((req, res) => {
    try {
      const parsed = new URL(req.url ?? '/', 'http://localhost')
      // rawPath 为已编码纯 ASCII 字符串：用于拼 Location 头（不触发 ERR_INVALID_CHAR）；
      // pathname 为单次安全解码结果：用于本地文件路径映射与页面判断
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
      // 子路径部署：先把请求归位到产物根坐标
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
          // 不在 base 下的页面类请求 302 到带前缀路径（Location 用编码 rawPath 拼）
          redirect(`${withBase(base, rawPath)}${parsed.search}`)
          return
        }
      }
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
        // 页面类请求（无扩展名 / .html）回退 404.html；资源请求保持纯文本 404
        const ext = path.extname(filePath).toLowerCase()
        const notFoundPath = path.join(root, '404.html')
        if ((ext === '' || ext === '.html') && existsSync(notFoundPath)) {
          res.statusCode = 404
          res.setHeader('Content-Type', MIME['.html'] ?? 'text/html; charset=utf-8')
          createReadStream(notFoundPath).on('error', () => { if (!res.writableEnded) res.destroy() }).pipe(res)
          return
        }
        res.statusCode = 404
        res.setHeader('Content-Type', 'text/plain; charset=utf-8')
        res.end('404 Not Found')
        return
      }
      const ext = path.extname(filePath).toLowerCase()
      res.setHeader('Content-Type', MIME[ext] ?? 'application/octet-stream')
      createReadStream(filePath).on('error', () => { if (!res.writableEnded) res.destroy() }).pipe(res)
    } catch {
      // 任何未预期异常绝不冒泡成进程级 uncaughtException 打崩 preview：统一回 500
      if (!res.headersSent) {
        res.statusCode = 500
        res.setHeader('Content-Type', 'text/plain; charset=utf-8')
        res.end('Internal Server Error')
      } else if (!res.writableEnded) {
        res.end()
      }
    }
  })

  // 监听：error 事件先接住再翻译成友好中文错误（EADDRINUSE / 无效 host 不再裸崩）；
  // 监听成功后换成只记录的后备监听，后续瞬时 error 不产生未处理事件打崩进程
  await new Promise<void>((resolvePromise, rejectPromise) => {
    const onListenError = (error: Error): void => {
      rejectPromise(friendlyListenError(error, port, host))
    }
    server.once('error', onListenError)
    server.listen(port, host, () => {
      server.removeListener('error', onListenError)
      server.on('error', (error) => {
        console.error(`[oaspress] preview 服务器错误：${error instanceof Error ? error.message : String(error)}`)
      })
      resolvePromise()
    })
  })
  const rootDisplay = withBase(base, '/')
  console.log(`oaspress preview → http://localhost:${port}${rootDisplay}`)
  if (host === '0.0.0.0' || host === '::') {
    for (const address of lanIpv4Addresses()) {
      console.log(`oaspress preview 局域网地址 → http://${address}:${port}${rootDisplay}`)
    }
  } else if (hostExplicit && host !== 'localhost' && host !== '127.0.0.1') {
    console.log(`oaspress preview 监听地址 → http://${host}:${port}${rootDisplay}`)
  } else if (!hostExplicit) {
    // 缺省绑定是安全默认而非用户显式选择：补一行提示，避免误以为服务可被局域网访问
    console.log('oaspress preview 仅本机可访问；`--host 0.0.0.0` 开放局域网')
  }
  return server
}
