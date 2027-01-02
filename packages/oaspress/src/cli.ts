#!/usr/bin/env node
/** oaspress CLI：dev | build | serve | preview | init，全局另有 --help/-h 与 --version/-v。 */

import { realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { loadConfig } from './config.js'
import { initProject } from './init.js'
import { startDevServer } from './dev.js'
import { startPreviewServer } from './preview.js'
import { startServeServer } from './serve.js'
import { buildSite, resolvePaths } from './ssg.js'

interface CliOptions {
  config?: string
  port?: number
  host?: string
  logFormat?: 'pretty' | 'json'
}

const USAGE = `oaspress — 原生、框架无关的内容站框架

用法：
  oaspress dev     [--config <path>] [--port <n>] [--host <addr>]   启动开发服务器（默认端口 4180）
  oaspress build   [--config <path>]                                构建静态站点到输出目录
  oaspress serve   [--config <path>] [--port <n>] [--host <addr>] [--log-format <pretty|json>]   生产级实时部署：启动即构建 + 内容监听秒级增量重建（默认端口 4182）
  oaspress preview [--config <path>] [--port <n>] [--host <addr>]   预览构建产物（默认端口 4181）
  oaspress init    [dir] [--title <标题>] [--force]                 在目录生成文档站骨架（缺省当前目录；已存在同名文件需 --force 覆盖）
  oaspress --help / -h     打印本用法说明
  oaspress --version / -v  打印版本号

--host <addr>：监听地址，缺省仅本机回环（dev / preview / serve 同口径绑 '127.0.0.1'，显式 'localhost' 同样归一）；--host 0.0.0.0 或裸 --host 开放局域网访问。
--log-format <pretty|json>（仅 serve）：日志输出格式——json 为单行结构化 JSON（stdout 全行可解析，Loki / ClickHouse 直采）；也可用环境变量 OASPRESS_LOG_FORMAT 设置。
默认在当前目录查找 oaspress.config.ts。未知命令与未知选项直接报错退出（非零退出码并给出 --help 指引），不静默忽略。`

/** 读取包版本号（--version 输出源）：相对模块定位 package.json，读不到回退 'unknown' 不阻断 CLI。 */
export function resolvePackageVersion(): string {
  try {
    const require = createRequire(import.meta.url)
    const manifest = require('../package.json') as { version?: unknown }
    return typeof manifest.version === 'string' && manifest.version !== '' ? manifest.version : 'unknown'
  } catch {
    return 'unknown'
  }
}

/** 各命令可用选项白名单：build 不监听端口，故不接受 --port / --host；--log-format 仅 serve。 */
function allowedOptions(command: string): readonly string[] {
  if (command === 'build') return ['--config <path>']
  return command === 'serve'
    ? ['--config <path>', '--port <n>', '--host <addr>', '--log-format <pretty|json>']
    : ['--config <path>', '--port <n>', '--host <addr>']
}

/**
 * 解析 dev / build / preview / serve 共用选项（serve 另有 --log-format）。白名单外的
 * 选项（含拼写错误）直接报错——静默忽略会把打错字酿成神秘行为；
 * 带值选项缺值、多余位置参数同样报错。
 */
export function parseOptions(args: string[], command: string): CliOptions {
  const options: CliOptions = {}
  const allowed = allowedOptions(command)
  const allowedText = allowed.join(' ')
  // build 不监听端口，--port / --host 仅 dev / preview 接受
  const acceptsServerOptions = command !== 'build'
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === '--config') {
      const value = args[++i]
      if (value === undefined || value.startsWith('--')) {
        throw new Error(`选项 --config 需要一个值（如 --config oaspress.config.ts）；运行 oaspress --help 查看用法`)
      }
      options.config = value
    } else if (arg === '--port' || arg === '--host') {
      if (!acceptsServerOptions) {
        throw new Error(
          `oaspress ${command} 不支持选项：${arg}（可用：${allowedText}）；运行 oaspress --help 查看用法`,
        )
      }
      if (arg === '--port') {
        const value = args[++i]
        if (value === undefined || value.startsWith('--')) {
          throw new Error(`选项 --port 需要一个值（如 --port 5000）；运行 oaspress --help 查看用法`)
        }
        const port = Number(value)
        if (!Number.isInteger(port) || port <= 0 || port > 65535) {
          throw new Error(`无效端口：${value}`)
        }
        options.port = port
      } else {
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
    } else if (arg === '--log-format') {
      if (command !== 'serve') {
        throw new Error(
          `oaspress ${command} 不支持选项：--log-format（仅 serve 可用）；运行 oaspress --help 查看用法`,
        )
      }
      const value = args[++i]
      if (value !== 'pretty' && value !== 'json') {
        throw new Error(
          `无效日志格式：${value ?? '（缺失）'}（仅 pretty | json）；运行 oaspress --help 查看用法`,
        )
      }
      options.logFormat = value
    } else if (arg.startsWith('--') || arg.startsWith('-')) {
      throw new Error(
        `未知选项：${arg}（oaspress ${command} 可用：${allowedText}）；运行 oaspress --help 查看用法`,
      )
    } else {
      throw new Error(
        `oaspress ${command} 不接受位置参数：${arg}（可用：${allowedText}）；运行 oaspress --help 查看用法`,
      )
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
export function parseInitArgs(args: string[]): InitArgs {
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
  if (command === '--version' || command === '-v') {
    console.log(resolvePackageVersion())
    return
  }
  if (command === 'init') {
    runInit(rest)
    return
  }
  // 未知命令在加载配置之前直接报错（改前会先走 loadConfig：配置缺失时报
  // 「找不到配置文件」，把命令拼写错误误导成配置问题）
  if (command !== 'dev' && command !== 'build' && command !== 'serve' && command !== 'preview') {
    throw new Error(
      `未知命令：${command}（可用命令：dev / build / serve / preview / init）；运行 oaspress --help 查看完整用法`,
    )
  }
  const options = parseOptions(rest, command)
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
  if (command === 'serve') {
    const handle = await startServeServer({
      config,
      configDir,
      port: options.port,
      host: options.host ?? config.host,
      logFormat: options.logFormat,
    })
    // 长驻进程优雅退出：SIGINT（Ctrl+C）/ SIGTERM（编排器停止）→ 关监听与内容监听后退出；
    // 关闭失败 → 记录错误并以非零码退出；重复信号 → 立即强制退出（130）
    let shuttingDown = false
    const shutdown = (signal: string): void => {
      if (shuttingDown) process.exit(130)
      shuttingDown = true
      handle.close().then(
        () => process.exit(0),
        (error) => {
          console.error(`[oaspress] serve 退出清理失败：${error instanceof Error ? error.message : String(error)}`)
          process.exit(1)
        },
      )
    }
    process.once('SIGINT', () => shutdown('SIGINT'))
    process.once('SIGTERM', () => shutdown('SIGTERM'))
    return
  }
  // command 已收窄为 'preview'
  const { outDir } = resolvePaths(config, configDir)
  await startPreviewServer({
    distDir: outDir,
    port: options.port,
    host: options.host ?? config.host,
    base: config.base,
  })
}

/**
 * 仅当本模块作为 bin 入口被直接执行时才运行 main（单测导入解析函数不触发副作用）。
 * 兼容 .bin 符号链接安装：argv[1] 先按原样比对，失配再 realpath 比对。
 */
function isDirectInvocation(): boolean {
  const entry = process.argv[1]
  if (!entry) return false
  try {
    if (import.meta.url === pathToFileURL(entry).href) return true
  } catch {
    // argv[1] 不是合法路径时继续走 realpath 兜底
  }
  try {
    return import.meta.url === pathToFileURL(realpathSync(entry)).href
  } catch {
    return false
  }
}

if (isDirectInvocation()) {
  main().catch((error) => {
    const message = `[oaspress] ${error instanceof Error ? error.message : String(error)}\n`
    // dev / preview 长驻命令启动失败（端口占用 / 非法 host 等）必须真正退出：
    // 启动链路已拉起的后台服务子进程（Pagefind 索引服务等）会挂住事件循环，
    // 仅设 exitCode 进程不会退出——先等错误文本冲刷完成再以非零码硬退出
    process.stderr.write(message, () => {
      if (cliCommand === 'dev' || cliCommand === 'preview' || cliCommand === 'serve') process.exit(1)
      process.exitCode = 1
    })
  })
}
