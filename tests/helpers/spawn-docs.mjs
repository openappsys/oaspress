/**
 * 文档站 preview server 进程管理（tests/ 下各 e2e 套件共享）：
 * 随机空闲端口探测、spawn、就绪等待、温和关闭 + 超时进程树兜底终止。
 * 只杀自己启动的进程；Windows 走进程树终止（带平台守卫），其余平台信号终止。
 */
import { spawn, spawnSync } from 'node:child_process'
import net from 'node:net'

/** 探测一个随机空闲 IPv4 端口（监听 0 后立即关闭并返回端口号）。 */
export function findFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })
}

/**
 * 启动 preview server（cwd 下以指定 CLI 与端口拉起子进程）：
 * configPath 非空时追加 `--config`（用于另一套骨架的临时配置）；stdout/stderr
 * 全量累积，返回 `{ child, getOutput }` 供失败时打印服务端日志尾部。
 */
export function startDocsServer(port, { cliPath, cwd, configPath = '' }) {
  const args = [cliPath, 'preview', '--port', String(port)]
  if (configPath !== '') args.push('--config', configPath)
  const child = spawn(process.execPath, args, {
    cwd,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let output = ''
  child.stdout.on('data', (chunk) => { output += chunk })
  child.stderr.on('data', (chunk) => { output += chunk })
  return { child, getOutput: () => output }
}

/** 轮询等待 `http://127.0.0.1:<port>/` 返回 200（超时抛错，间隔 250ms）。 */
export async function waitForServerReady(port, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs
  const url = `http://127.0.0.1:${port}/`
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(2000) })
      if (response.ok) return
    } catch { /* 尚未就绪 */ }
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  throw new Error(`preview ${timeoutMs}ms 内未就绪`)
}

/**
 * 停止自己启动的 preview server：先温和终止并等 3s；仍未退出时按平台兜底——
 * Windows 对进程树强制终止（子进程可能持有端口句柄），其余平台 SIGKILL；最后再等 1s。
 */
export async function stopDocsServer(child) {
  if (!child || child.exitCode !== null || child.killed) return
  child.kill()
  const exited = new Promise((resolve) => child.once('exit', resolve))
  const timer = new Promise((resolve) => setTimeout(resolve, 3000))
  await Promise.race([exited, timer])
  if (child.exitCode === null) {
    if (process.platform === 'win32') {
      try {
        spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
      } catch {
        try { child.kill('SIGKILL') } catch { /* 进程已退出 */ }
      }
    } else {
      try { child.kill('SIGKILL') } catch { /* 进程已退出 */ }
    }
  }
  await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 1000))])
}
