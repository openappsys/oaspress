/**
 * D-M2 pagefind 落盘死重过滤回归（真实 Pagefind Node API 建索引）：
 * writeFiles 全量落盘的 UI 变体入口（pagefind-ui / modular-ui / component-ui /
 * highlight 及其 CSS）在构建产物中被移除；核心运行时（pagefind.js / worker /
 * entry.json / wasm / pf_meta）完整保留，搜索加载面不受影响。
 *
 * 「曾被写入再被删除」证据链（防名单拼错恒绿）：
 * - 快照用例直接驱动 pagefind writeFiles 落盘一份原始产物，证明 7 个名单文件
 *   确实由 pagefind 写出（名单拼错 / pagefind 未来版本不再产出某文件时此用例红）；
 * - 主用例再证 buildSearchIndex 之后这 7 个文件全部不在盘上（移除逻辑生效）。
 * 两段合起来才等价于「本框架先写入后移除」，单独一段存在平凡通过面。
 */

import { afterAll, describe, expect, it } from 'vitest'
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { buildSearchIndex } from '../../packages/oaspress/src/search-index.js'

// pagefind 是 packages/oaspress 的 workspace 依赖（根 tests 无法裸名解析）：
// 经包内 symlink 直连其 ESM 入口，与 src/search-index.ts 用的是同一模块实例面
const pagefind: typeof import('pagefind') = await import(
  pathToFileURL(path.resolve(import.meta.dirname, '../../packages/oaspress/node_modules/pagefind/lib/index.js')).href,
)

/** 与 search-index.ts 的 PAGEFIND_UNUSED_ENTRIES 名单保持一致（此处注释锚人工同步）。 */
const UI_VARIANTS = [
  'pagefind-ui.js',
  'pagefind-ui.css',
  'pagefind-modular-ui.js',
  'pagefind-modular-ui.css',
  'pagefind-component-ui.js',
  'pagefind-component-ui.css',
  'pagefind-highlight.js',
] as const

const SITE = mkdtempSync(path.join(tmpdir(), 'oaspress-search-index-unit-'))
writeFileSync(
  path.join(SITE, 'index.html'),
  '<html lang="zh-CN"><body><main data-pagefind-body><h1>搜索单测</h1><p>包含中文词：文档、组件。</p></main></body></html>',
  'utf8',
)

/** 原始 writeFiles 快照目录（与 SITE 隔离，避免互相污染索引输入）。 */
const RAW = mkdtempSync(path.join(tmpdir(), 'oaspress-pagefind-raw-'))
const RAW_OUT = path.join(RAW, 'pagefind')

afterAll(() => {
  rmSync(SITE, { recursive: true, force: true })
  rmSync(RAW, { recursive: true, force: true })
})

describe('buildSearchIndex 落盘过滤', () => {
  it('UI 变体死重被移除，核心运行时与语言索引保留', async () => {
    const result = await buildSearchIndex(SITE)
    expect(result.pages).toBe(1)
    const pagefindDir = result.outputDir
    // 核心运行时面：客户端 search.ts 动态 import pagefind.js，其余由其内部按需加载
    expect(existsSync(path.join(pagefindDir, 'pagefind.js'))).toBe(true)
    expect(existsSync(path.join(pagefindDir, 'pagefind-worker.js'))).toBe(true)
    expect(existsSync(path.join(pagefindDir, 'pagefind-entry.json'))).toBe(true)
    // 语言索引面（按索引语言产出）
    expect(readdirSync(path.join(pagefindDir, 'index')).some((f) => f.endsWith('.pf_index'))).toBe(true)
    expect(readdirSync(path.join(pagefindDir, 'fragment')).some((f) => f.endsWith('.pf_fragment'))).toBe(true)
    // UI 变体死重：页面与客户端包零引用，构建后不落盘
    for (const name of UI_VARIANTS) {
      expect(existsSync(path.join(pagefindDir, name)), `${name} 不应落盘`).toBe(false)
    }
  })

  it('writeFiles 落盘快照：7 个 UI 变体确由 pagefind 写出（移除名单与实际产物对齐）', async () => {
    const created = await pagefind.createIndex()
    expect(created.errors, 'createIndex 不应有错误').toEqual([])
    const added = await created.index.addDirectory({ path: SITE })
    expect(added.errors, 'addDirectory 不应有错误').toEqual([])
    const written = await created.index.writeFiles({ outputPath: RAW_OUT })
    expect(written.errors, 'writeFiles 不应有错误').toEqual([])
    // 删除前落盘快照：名单逐一对齐 pagefind 真实产物——快照里查无此名即名单拼错
    const listing = readdirSync(RAW_OUT)
    for (const name of UI_VARIANTS) {
      expect(listing, `${name} 应被 pagefind writeFiles 写入`).toContain(name)
    }
  })
})
