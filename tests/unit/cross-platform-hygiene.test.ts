/**
 * 跨平台卫生门禁（防回潮）：
 *  1. 源码不得携带机器相关硬编码路径（Windows 个人家目录 / 个人绝对路径 /
 *     会话归档目录痕迹）——扫描 scripts/tests 下的 mjs 脚本、packages/oaspress/src
 *     下的 ts 与 css、以及 README.md；
 *  2. scripts 下所有非注释代码行里的进程树强杀调用，必须带平台守卫
 *     （向前 6 行窗口内出现 win32 判定），保证非 Windows 平台走信号终止分支。
 *
 * 禁用子串按字符组装（本文件自身不携带字面量），逐文件逐子串断言并给出
 * 文件相对路径与命中的禁用项标签。
 */

import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

/** 反斜杠字符（按码组装，避免本文件出现 Windows 路径字面量）。 */
const BS = String.fromCharCode(92)

/** 禁用子串清单（label 用于失败信息，needle 为实际匹配串）。 */
const FORBIDDEN: Array<{ label: string; needle: string }> = [
  { label: 'Windows 个人家目录硬编码（正斜杠写法）', needle: ['C:', '/', 'Users', '/'].join('') },
  { label: 'Windows 个人家目录硬编码（反斜杠写法）', needle: ['C:', BS, 'Users', BS].join('') },
  { label: '个人绝对路径硬编码（正斜杠写法）', needle: ['D:', '/', 'dev'].join('') },
  { label: '个人绝对路径硬编码（反斜杠写法）', needle: ['D:', BS, 'dev'].join('') },
  { label: '个人用户名碎片（机器相关硬编码）', needle: ['x', 'y', 's', 'h', 'z'].join('') },
  { label: '会话归档目录痕迹', needle: ['archive-', '2026-'].join('') },
]

/** 递归收集目录下指定扩展名文件（跳过 node_modules 与 dist 产物）。 */
function collectFiles(dir: string, exts: string[]): string[] {
  const out: string[] = []
  let entries: string[]
  try {
    entries = readdirSync(dir)
  } catch {
    return out
  }
  for (const entry of entries) {
    const abs = path.join(dir, entry)
    const st = statSync(abs, { throwIfNoEntry: false })
    if (!st) continue
    if (st.isDirectory()) {
      if (entry === 'node_modules' || entry === 'dist' || entry === '.tmp') continue
      out.push(...collectFiles(abs, exts))
    } else if (exts.some((ext) => entry.endsWith(ext))) {
      out.push(abs)
    }
  }
  return out
}

/** 扫描目标文件全集：scripts 脚本、框架源码、README。 */
function scanTargets(): string[] {
  return [
    ...collectFiles(path.join(ROOT, 'scripts'), ['.mjs']),
    ...collectFiles(path.join(ROOT, 'tests'), ['.mjs']),
    ...collectFiles(path.join(ROOT, 'packages', 'oaspress', 'src'), ['.ts', '.css']),
    path.join(ROOT, 'README.md'),
  ]
}

describe('源码无机器相关硬编码路径', () => {
  it('scripts / packages 源码 / README 不含禁用子串', () => {
    const violations: string[] = []
    for (const file of scanTargets()) {
      const content = readFileSync(file, 'utf8')
      for (const { label, needle } of FORBIDDEN) {
        if (content.includes(needle)) {
          const rel = path.relative(ROOT, file)
          const line = content.slice(0, content.indexOf(needle)).split('\n').length
          violations.push(`${rel}:${line} → ${label}`)
        }
      }
    }
    expect(violations, violations.join('\n')).toEqual([])
  })
})

describe('进程树强杀调用带平台守卫', () => {
  it('scripts 里每个非注释 taskkill 调用，向前 6 行窗口内（含本行）出现 win32 判定', () => {
    const violations: string[] = []
    for (const file of [...collectFiles(path.join(ROOT, 'scripts'), ['.mjs']), ...collectFiles(path.join(ROOT, 'tests'), ['.mjs'])]) {
      const lines = readFileSync(file, 'utf8').split(/\r?\n/)
      const isComment = (line: string): boolean => {
        const t = line.trim()
        return t === '' || t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')
      }
      lines.forEach((line, index) => {
        if (!line.includes('taskkill') || isComment(line)) return
        const window = lines.slice(Math.max(0, index - 6), index + 1)
        if (!window.some((l) => l.includes('win32'))) {
          violations.push(
            `${path.relative(ROOT, file)}:${index + 1} → taskkill 调用缺 win32 平台守卫（前 6 行窗口）`,
          )
        }
      })
    }
    expect(violations, violations.join('\n')).toEqual([])
  })
})
