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
}

const USAGE = `oaspress — 原生、框架无关的文档站框架

用法：
  oaspress dev     [--config <path>] [--port <n>]   启动开发服务器（默认端口 4180）
  oaspress build   [--config <path>]                构建静态站点到输出目录
  oaspress preview [--config <path>] [--port <n>]   预览构建产物（默认端口 4181）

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
  const { config, configDir } = await loadConfig(options.config)

  if (command === 'dev') {
    await startDevServer({ config, configDir, port: options.port })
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
    await startPreviewServer({ distDir: outDir, port: options.port })
    return
  }
  throw new Error(`未知命令：${command}\n\n${USAGE}`)
}

main().catch((error) => {
  console.error(`[oaspress] ${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = 1
})
