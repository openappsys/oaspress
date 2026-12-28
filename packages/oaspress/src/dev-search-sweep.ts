/**
 * dev 搜索临时目录陈旧清扫：
 *
 * dev server 每次启动在 os.tmpdir() 建 `oaspress-search-*` 索引目录，正常退出
 * 经 devServer.close 与 process exit 两个钩子清理；但 Windows 上测试或用户裸杀
 * 进程（任务管理器 / taskkill / workers 强杀）会绕过这两个钩子，孤儿目录持续
 * 堆积。本模块在 dev 启动时对 os.tmpdir() 做 best-effort 清扫：
 * - 只看「目录名匹配前缀」的目录，两道闸门判定后再删：
 *   1. 时龄闸门：mtime 距 now 超过阈值（1 小时）才进入候选——索引构建以秒计、
 *      重建（rm + mkdir + 写索引）会刷新目录 mtime，新启动实例读到的近期目录
 *      大概率是并发实例持有；
 *   2. pid 存活闸门：候选目录根部写有持有进程的 pid 标记文件（dev.ts 建目录与
 *      每次重建索引时写入），kill(pid, 0) 探活成功 → 活实例持有，保留（时龄
 *      阈值挡不住「空闲 > 1h 的活实例」——长会话无内容变更就不重建索引）；进程
 *      已死（ESRCH）→ 裸杀遗留，删；无 pid 文件或解析失败（历史遗留版本目录）→ 删；
 * - 单个目录删除失败只记录不中断（另一实例占用等），启动照常进行。
 */

import { readdir, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

/** dev 搜索临时目录名前缀（与 dev.ts 的 mkdtemp 模板保持一致）。 */
export const SEARCH_TEMP_DIR_PREFIX = 'oaspress-search-'

/** pid 存活标记文件名（写在临时目录根部，随 rm 递归清理一并带走）。 */
export const SEARCH_TEMP_PID_FILE = 'pid'

/**
 * 陈旧判定阈值（毫秒）：目录 mtime 距 now 超过该值才视为孤儿候选。
 * 取 1 小时：任何合法运行实例的搜索索引目录都会随内容变更重建刷新 mtime，
 * 不会持有 1 小时未动的目录；新启动实例读到 1 小时内的目录视为并发实例持有。
 * 注意这只是第一道闸门：候选仍需过 pid 存活复检（见下方清扫执行器）才会删除。
 */
export const SEARCH_TEMP_DIR_MAX_AGE_MS = 60 * 60 * 1000

/** 清扫结果：成功删除与删除失败的目录清单（供启动日志汇总数量）。 */
export interface SweepStaleSearchDirsResult {
  /** 成功递归删除的目录名列表。 */
  removed: string[]
  /** 删除失败的目录与原因（best-effort：失败不阻塞启动）。 */
  failed: Array<{ dir: string; reason: string }>
}

/**
 * 从 tmpdir 目录项中筛出陈旧的 dev 搜索临时目录名（纯函数，便于单测注入 now）：
 * - 目录名以 {@link SEARCH_TEMP_DIR_PREFIX} 开头（大小写敏感，与 mkdtemp 模板一致）；
 * - mtime 距 `now` 严格大于 `maxAgeMs` 才算陈旧（恰好等于阈值保守保留，
 *   防边界误删刚被并发实例重建的目录）。
 */
export function selectStaleSearchDirNames(
  entries: ReadonlyArray<{ name: string; mtimeMs: number }>,
  now: number,
  maxAgeMs: number = SEARCH_TEMP_DIR_MAX_AGE_MS,
): string[] {
  return entries
    .filter((entry) => entry.name.startsWith(SEARCH_TEMP_DIR_PREFIX) && now - entry.mtimeMs > maxAgeMs)
    .map((entry) => entry.name)
}

/**
 * 读目录根部 pid 标记为持有进程号；文件缺失 / 读取失败 / 内容不是正整数时
 * 返回 null（历史遗留版本的目录或标记损坏，调用方按「无 pid」处理）。
 */
async function readOwnerPid(dirAbs: string): Promise<number | null> {
  let raw: string
  try {
    raw = await readFile(path.join(dirAbs, SEARCH_TEMP_PID_FILE), 'utf8')
  } catch {
    return null
  }
  const pid = Number(raw.trim())
  return Number.isInteger(pid) && pid > 0 ? pid : null
}

/**
 * pid 存活探测（signal 0 只探活，不发实际信号）：
 * - kill 成功 → 活；
 * - ESRCH（进程不存在）→ 死；
 * - 其余错误（如 EPERM：进程存在但无权限向其发信号）→ 保守视为活（宁可漏删不可误删）。
 */
function isPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException | null)?.code !== 'ESRCH'
  }
}

/**
 * 清扫执行器：扫描 root（默认 os.tmpdir()），对全部陈旧候选做 pid 存活复检后，
 * 递归强删确认为遗留在 `oaspress-search-*` 目录，返回删除成功/失败清单。
 * 任何一步失败（root 不可读、单个目录被占用等）都不抛出——清扫是启动的
 * best-effort 前置步骤，绝不阻塞 dev server 起动。
 */
export async function sweepStaleDevSearchDirs(options: {
  /** 扫描根目录（默认 os.tmpdir()；单测注入临时根目录）。 */
  root?: string
  /** 当前时刻（默认 Date.now()；单测注入固定时钟）。 */
  now?: number
  /** 陈旧阈值（默认 1 小时）。 */
  maxAgeMs?: number
  /**
   * 目录删除实现（默认 node:fs rm recursive + force）。单测注入抛错实现，
   * 验证「单个目录删除失败只记录不中断」的失败路径。
   */
  rmImpl?: (target: string) => Promise<void>
} = {}): Promise<SweepStaleSearchDirsResult> {
  const root = options.root ?? tmpdir()
  const now = options.now ?? Date.now()
  const maxAgeMs = options.maxAgeMs ?? SEARCH_TEMP_DIR_MAX_AGE_MS
  const doRm = options.rmImpl ?? ((target: string) => rm(target, { recursive: true, force: true }))

  let candidates: Array<{ name: string; mtimeMs: number }>
  try {
    const dirents = await readdir(root, { withFileTypes: true })
    // 只看目录且名字带前缀的条目：先按名字过滤再 stat，避免对 tmpdir 全量条目做系统调用
    const prefixMatched = dirents.filter(
      (dirent) => dirent.isDirectory() && dirent.name.startsWith(SEARCH_TEMP_DIR_PREFIX),
    )
    const stats = await Promise.allSettled(
      prefixMatched.map((dirent) => stat(path.join(root, dirent.name))),
    )
    candidates = []
    for (let i = 0; i < prefixMatched.length; i++) {
      const result = stats[i]
      if (result && result.status === 'fulfilled') {
        candidates.push({ name: prefixMatched[i]!.name, mtimeMs: result.value.mtimeMs })
      }
      // stat 失败（并发被删 / 权限）：跳过该条目，不算失败也不算删除
    }
  } catch {
    // root 不可读（极端环境）：放弃本次清扫，不阻塞启动
    return { removed: [], failed: [] }
  }

  const staleNames = selectStaleSearchDirNames(candidates, now, maxAgeMs)
  // pid 存活复检（第二道闸门）：时龄阈值挡不住「空闲 > 1h 的活实例」（长会话无
  // 内容变更就不重建索引、目录 mtime 不动），删除前逐个探活：
  // - pid 存在且进程存活（含 EPERM 保守判活）→ 活实例持有，保留；
  // - pid 存在但进程已死（ESRCH）→ 裸杀遗留，删；
  // - 无 pid 文件 / 内容解析失败（历史遗留版本目录或标记损坏）→ 删。
  // 理论竞态取舍：孤儿目录的 pid 被系统复用给新进程时会误判存活、本轮漏删
  //（该进程退出后的下轮清扫正常删除）；换取对活实例零误杀，值得。
  const deletable: string[] = []
  for (const name of staleNames) {
    const pid = await readOwnerPid(path.join(root, name))
    if (pid !== null && isPidAlive(pid)) continue
    deletable.push(name)
  }
  const removed: string[] = []
  const failed: Array<{ dir: string; reason: string }> = []
  // 独立目录互不依赖，小批量并发删除提速（防孤儿目录成百时串行拖慢启动）
  const batchSize = 16
  for (let start = 0; start < deletable.length; start += batchSize) {
    const batch = deletable.slice(start, start + batchSize)
    const outcomes = await Promise.allSettled(batch.map((name) => doRm(path.join(root, name))))
    for (let i = 0; i < batch.length; i++) {
      const outcome = outcomes[i]
      const name = batch[i]!
      if (outcome?.status === 'fulfilled') {
        removed.push(name)
      } else {
        const reason = outcome?.status === 'rejected'
          ? outcome.reason instanceof Error ? outcome.reason.message : String(outcome.reason)
          : '未知原因'
        failed.push({ dir: name, reason })
      }
    }
  }
  return { removed, failed }
}
