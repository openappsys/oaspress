#!/usr/bin/env node
/** oaspress CLI：dev | build | preview。 */

import path from 'node:path'
import { loadConfig } from './config.js'
import { startDevServer } from './dev.js'
import { startPreviewServer } from './preview.js'
import { buildSite, resolvePaths } from './ssg.js'

interface CliOptions {
  config?: string
  port?: number
  host?: string
}

const USAGE = `oaspress — 原生、框架无关的文档站框架

用法：
  oaspress dev     [--config <path>] [--port <n>] [--host <addr>]   启动开发服务器（默认端口 4180）
  oaspress build   [--config <path>]                                构建静态站点到输出目录
  oaspress preview [--config <path>] [--port <n>] [--host <addr>]   预览构建产物（默认端口 4181）

--host <addr>：监听地址，默认 'localhost'（仅本机）；--host 0.0.0.0 或裸 --host 开放局域网访问。
默认在当前目录查找 oaspress.config.ts。`

function parseOptions(args: string[]): CliOptions {
  const options: CliOptions = {}
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === '--config') {
      options.config = args[++i]
    } else if (arg === '--port') {
      const port = Number(args[++i])
      if (!Number.isInteger(port) || port <= 0 || port > 65535) {
        throw new Error(`无效端口：${args[i]}`)
      }
      options.port = port
    } else if (arg === '--host') {
      const next = args[i + 1]
      // 裸 --host（后面没有值或下一个是另一个选项）：等价于开放全部网卡
      if (next === undefined || next.startsWith('--')) {
        options.host = '0.0.0.0'
        continue
      }
      i++
      const host = next.trim()
      if (host === '') {
        throw new Error('无效 host：--host 需要非空地址（如 0.0.0.0 / 127.0.0.1 / 192.0.2.10）')
      }
      options.host = host
    }
  }
  return options
}

async function main(): Promise<void> {
  const [command, ...rest] = process.argv.slice(2)
  if (command === undefined || command === '--help' || command === '-h') {
    console.log(USAGE)
    return
  }
  const options = parseOptions(rest)
  const { config, configDir, dependencies } = await loadConfig(options.config, process.cwd(), {
    command: command === 'build' ? 'build' : 'serve',
  })

  if (command === 'dev') {
    await startDevServer({
      config,
      configDir,
      port: options.port,
      host: options.host,
      configPath: path.resolve(options.config ?? 'oaspress.config.ts'),
      configDeps: dependencies,
    })
    return
  }
  if (command === 'build') {
    const started = Date.now()
    await buildSite({ config, configDir })
    const { outDir } = resolvePaths(config, configDir)
    console.log(`oaspress build 完成 → ${path.relative(process.cwd(), outDir)}（${Date.now() - started}ms）`)
    return
  }
  if (command === 'preview') {
    const { outDir } = resolvePaths(config, configDir)
    await startPreviewServer({
      distDir: outDir,
      port: options.port,
      host: options.host ?? config.host,
    })
    return
  }
  throw new Error(`未知命令：${command}\n\n${USAGE}`)
}

main().catch((error) => {
  console.error(`[oaspress] ${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = 1
})
