#!/usr/bin/env node
/** oaspress CLI：dev | build | preview | init。 */

import path from 'node:path'
import { loadConfig } from './config.js'
import { initProject } from './init.js'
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
  oaspress init    [dir] [--title <标题>] [--force]                 在目录生成文档站骨架（缺省当前目录；已存在同名文件需 --force 覆盖）

--host <addr>：监听地址，缺省仅本机回环（dev 'localhost' / preview '127.0.0.1'）；--host 0.0.0.0 或裸 --host 开放局域网访问。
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

interface InitArgs {
  dir: string
  title?: string
  force: boolean
}

/** 解析 init 子命令参数：一个位置参数目录 + --title <标题> + --force。 */
function parseInitArgs(args: string[]): InitArgs {
  const result: InitArgs = { dir: '.', force: false }
  let dirSet = false
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === '--title') {
      const value = args[++i]
      if (value === undefined || value.startsWith('--')) {
        throw new Error('--title 需要跟一个非空标题文本')
      }
      result.title = value
    } else if (arg === '--force') {
      result.force = true
    } else if (arg.startsWith('--')) {
      throw new Error(`init 不支持选项：${arg}（可用：[dir] --title <标题> --force）`)
    } else if (dirSet) {
      throw new Error('init 只接受一个目录参数')
    } else {
      result.dir = arg
      dirSet = true
    }
  }
  return result
}

/** init 子命令：生成骨架并打印下一步指引（非交互，不读 stdin）。 */
function runInit(args: string[]): void {
  const { dir, title, force } = parseInitArgs(args)
  const targetDir = path.resolve(process.cwd(), dir)
  const { createdFiles } = initProject({ targetDir, title, force })
  const displayDir = path.relative(process.cwd(), targetDir) || '.'
  console.log(`oaspress init：已生成文档站骨架 → ${displayDir}（${createdFiles.length} 个文件）`)
  const steps: string[] = []
  if (displayDir !== '.') steps.push(`cd ${displayDir}`)
  steps.push('pnpm install', 'pnpm dev        # http://localhost:4180')
  console.log(`下一步：\n  ${steps.join('\n  ')}`)
}

let cliCommand = ''

async function main(): Promise<void> {
  const [command, ...rest] = process.argv.slice(2)
  cliCommand = command ?? ''
  if (command === undefined || command === '--help' || command === '-h') {
    console.log(USAGE)
    return
  }
  if (command === 'init') {
    runInit(rest)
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
      base: config.base,
    })
    return
  }
  throw new Error(`未知命令：${command}\n\n${USAGE}`)
}

main().catch((error) => {
  const message = `[oaspress] ${error instanceof Error ? error.message : String(error)}\n`
  // dev / preview 长驻命令启动失败（端口占用 / 非法 host 等）必须真正退出：
  // 启动链路已拉起的后台服务子进程（Pagefind 索引服务等）会挂住事件循环，
  // 仅设 exitCode 进程不会退出——先等错误文本冲刷完成再以非零码硬退出
  process.stderr.write(message, () => {
    if (cliCommand === 'dev' || cliCommand === 'preview') process.exit(1)
    process.exitCode = 1
  })
})
