/**
 * dev 搜索临时目录陈旧清扫单测：
 *  - selectStaleSearchDirNames 纯函数判定：过期删 / 新鲜留 / 非前缀留、
 *    恰好等于阈值保守保留、前缀大小写敏感、自定义阈值生效；
 *  - sweepStaleDevSearchDirs 执行器（注入临时根目录 + 固定时钟）：真实临时目录
 *    三场景（过期删 / 新留 / 非前缀留）+ 前缀同名文件不误删 + 删除结果落盘核对、
 *    root 不可读不抛错（best-effort）；
 *  - pid 存活复检（第二道闸门）：活 pid 保留 / 死 pid 删除 / 无 pid 历史遗留删 /
 *    标记损坏删 / 时龄 ≤ 阈值不探活直接保留；
 *  - rm 失败路径：注入抛错 rmImpl → failed 记录目录与原因、不中断其余删除。
 */

import { mkdir, mkdtemp, readdir, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import {
  SEARCH_TEMP_DIR_MAX_AGE_MS,
  SEARCH_TEMP_DIR_PREFIX,
  SEARCH_TEMP_PID_FILE,
  selectStaleSearchDirNames,
  sweepStaleDevSearchDirs,
} from '../../packages/oaspress/src/dev-search-sweep.js'

/** 固定时钟（毫秒时间戳），与真实当前时间解耦。 */
const NOW = 1_800_000_000_000
const HOUR = SEARCH_TEMP_DIR_MAX_AGE_MS

describe('selectStaleSearchDirNames 纯函数判定', () => {
  it('过期（> 1h）删、新鲜（< 1h）留、非前缀留', () => {
    const entries = [
      { name: 'oaspress-search-old', mtimeMs: NOW - HOUR - 1 },
      { name: 'oaspress-search-new', mtimeMs: NOW - 1000 },
      { name: 'some-other-dir', mtimeMs: NOW - HOUR * 24 },
      { name: 'oaspress-search-note', mtimeMs: NOW - HOUR - 1 },
    ]
    expect(selectStaleSearchDirNames(entries, NOW)).toEqual([
      'oaspress-search-old',
      'oaspress-search-note',
    ])
  })

  it('恰好等于阈值保守保留（防边界误删并发实例目录）；仅严格超阈值才判陈旧', () => {
    const entries = [
      { name: 'oaspress-search-edge', mtimeMs: NOW - HOUR },
      { name: 'oaspress-search-past', mtimeMs: NOW - HOUR - 1 },
    ]
    expect(selectStaleSearchDirNames(entries, NOW)).toEqual(['oaspress-search-past'])
  })

  it('前缀大小写敏感（与 dev.ts mkdtemp 模板一致）；自定义阈值生效', () => {
    expect(SEARCH_TEMP_DIR_PREFIX).toBe('oaspress-search-')
    const entries = [
      { name: 'Oaspress-search-upper', mtimeMs: NOW - HOUR * 24 },
      { name: 'oaspress-search-x', mtimeMs: NOW - 5000 },
    ]
    expect(selectStaleSearchDirNames(entries, NOW)).toEqual([])
    expect(selectStaleSearchDirNames(entries, NOW, 1000)).toEqual(['oaspress-search-x'])
  })
})

describe('sweepStaleDevSearchDirs 执行器（注入临时根目录 + 固定时钟）', () => {
  const roots: string[] = []

  afterAll(async () => {
    for (const root of roots) await rm(root, { recursive: true, force: true }).catch(() => {})
  })

  it('真实临时目录三场景：过期删 / 新留 / 非前缀留；前缀同名文件不误删', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'oaspress-sweep-test-'))
    roots.push(root)
    const staleDir = path.join(root, 'oaspress-search-stale')
    const freshDir = path.join(root, 'oaspress-search-fresh')
    const otherDir = path.join(root, 'unrelated-site')
    const staleFile = path.join(root, 'oaspress-search-file')
    // 过期目录里放真实子结构（pagefind 产物形状），验证递归强删
    await mkdir(path.join(staleDir, 'pagefind'), { recursive: true })
    await writeFile(path.join(staleDir, 'pagefind', 'pagefind.js'), '// index', 'utf8')
    await mkdir(freshDir, { recursive: true })
    await mkdir(otherDir, { recursive: true })
    await writeFile(staleFile, 'not a dir', 'utf8')
    const old = new Date(NOW - HOUR * 2)
    const fresh = new Date(NOW - 1000)
    await utimes(staleDir, old, old)
    // 新鲜目录 mtime 同样显式注入到固定时钟附近：真实 mtime 相对注入的 NOW
    // 可能落在「未来」（本测试固定时钟为虚构时刻），会破坏「新留」场景的确定性
    await utimes(freshDir, fresh, fresh)
    await utimes(otherDir, old, old)
    await utimes(staleFile, old, old)

    const result = await sweepStaleDevSearchDirs({ root, now: NOW })

    expect(result.removed).toEqual(['oaspress-search-stale'])
    expect(result.failed).toEqual([])
    const remaining = (await readdir(root)).sort()
    expect(remaining).toEqual(['oaspress-search-file', 'oaspress-search-fresh', 'unrelated-site'])
  })

  it('root 不可读（不存在）返回空结果不抛错——best-effort 不阻塞启动', async () => {
    const missing = path.join(tmpdir(), `oaspress-sweep-missing-${process.pid}-${Date.now()}`)
    const result = await sweepStaleDevSearchDirs({ root: missing, now: NOW })
    expect(result).toEqual({ removed: [], failed: [] })
  })
})

describe('sweepStaleDevSearchDirs pid 存活复检（第二道闸门）与 rm 失败路径', () => {
  const roots: string[] = []

  afterAll(async () => {
    for (const root of roots) await rm(root, { recursive: true, force: true }).catch(() => {})
  })

  /** 建一个候选目录：可选写 pid 标记（undefined = 不写，模拟历史遗留目录），mtime 注入到 now - ageMs。 */
  async function makeCandidate(root: string, name: string, ageMs: number, pid?: string): Promise<string> {
    const dir = path.join(root, name)
    await mkdir(dir, { recursive: true })
    if (pid !== undefined) await writeFile(path.join(dir, SEARCH_TEMP_PID_FILE), pid, 'utf8')
    const t = new Date(NOW - ageMs)
    await utimes(dir, t, t)
    return dir
  }

  it('时龄超阈值 + pid 活（本测试进程自身）→ 活实例持有，保留不删', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'oaspress-sweep-pid-alive-'))
    roots.push(root)
    await makeCandidate(root, 'oaspress-search-alive', HOUR + 5000, String(process.pid))

    const result = await sweepStaleDevSearchDirs({ root, now: NOW })

    expect(result.removed).toEqual([])
    expect(result.failed).toEqual([])
    expect(await readdir(root)).toEqual(['oaspress-search-alive'])
  })

  it('时龄超阈值 + pid 死（99999999 跨平台 ESRCH）→ 裸杀遗留，删除', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'oaspress-sweep-pid-dead-'))
    roots.push(root)
    await makeCandidate(root, 'oaspress-search-dead', HOUR + 5000, '99999999')

    const result = await sweepStaleDevSearchDirs({ root, now: NOW })

    expect(result.removed).toEqual(['oaspress-search-dead'])
    expect(result.failed).toEqual([])
    expect(await readdir(root)).toEqual([])
  })

  it('无 pid 文件（历史遗留目录）与 pid 内容非整数（标记损坏）都按遗留删除', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'oaspress-sweep-pid-legacy-'))
    roots.push(root)
    await makeCandidate(root, 'oaspress-search-legacy', HOUR + 5000)
    await makeCandidate(root, 'oaspress-search-corrupt', HOUR + 5000, 'not-a-pid')

    const result = await sweepStaleDevSearchDirs({ root, now: NOW })

    expect(result.removed.sort()).toEqual(['oaspress-search-corrupt', 'oaspress-search-legacy'])
    expect(result.failed).toEqual([])
    expect(await readdir(root)).toEqual([])
  })

  it('时龄 ≤ 阈值第一道闸门直接保留（不探活）：死 pid + 新鲜 mtime 同样保留', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'oaspress-sweep-fresh-'))
    roots.push(root)
    await makeCandidate(root, 'oaspress-search-fresh-dead', 1000, '99999999')

    const result = await sweepStaleDevSearchDirs({ root, now: NOW })

    expect(result.removed).toEqual([])
    expect(await readdir(root)).toEqual(['oaspress-search-fresh-dead'])
  })

  it('rm 注入抛错：failed 记录目录与原因、不中断其余删除、不向调用方抛出', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'oaspress-sweep-rmfail-'))
    roots.push(root)
    const broken = await makeCandidate(root, 'oaspress-search-broken', HOUR + 5000, '99999999')
    const healthy = await makeCandidate(root, 'oaspress-search-healthy', HOUR + 5000, '99999999')

    const result = await sweepStaleDevSearchDirs({
      root,
      now: NOW,
      rmImpl: async (target) => {
        if (target === broken) throw new Error('EBUSY: resource busy or locked, rename failed')
        await rm(target, { recursive: true, force: true })
      },
    })

    expect(result.removed).toEqual(['oaspress-search-healthy'])
    expect(result.failed).toHaveLength(1)
    expect(result.failed[0]!.dir).toBe('oaspress-search-broken')
    expect(result.failed[0]!.reason).toContain('EBUSY')
    expect(await readdir(root)).toEqual(['oaspress-search-broken'])
  })
})
