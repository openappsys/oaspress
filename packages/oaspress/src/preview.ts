/** preview：极简静态服务器，服务构建产物目录。 */

import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import path from 'node:path'

const MIME: Record<string, string> = {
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

/** 启动静态 preview 服务器（长驻进程，启动即返回）。 */
export async function startPreviewServer(options: {
  distDir: string
  port?: number
}): Promise<Server> {
  const root = path.resolve(options.distDir)
  if (!existsSync(path.join(root, 'index.html'))) {
    throw new Error(`输出目录不存在或未构建：${root}（先运行 oaspress build）`)
  }
  const port = options.port ?? 4181

  const server = createServer((req, res) => {
    const pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname)
    let filePath = path.normalize(path.join(root, pathname))
    if (!filePath.startsWith(root)) {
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
        createReadStream(notFoundPath).pipe(res)
        return
      }
      res.statusCode = 404
      res.setHeader('Content-Type', 'text/plain; charset=utf-8')
      res.end(`404 Not Found：${pathname}`)
      return
    }
    const ext = path.extname(filePath).toLowerCase()
    res.setHeader('Content-Type', MIME[ext] ?? 'application/octet-stream')
    createReadStream(filePath).pipe(res)
  })

  await new Promise<void>((resolvePromise) => {
    server.listen(port, () => resolvePromise())
  })
  console.log(`oaspress preview → http://localhost:${port}/`)
  return server
}
