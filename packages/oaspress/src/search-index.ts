/**
 * 构建期搜索索引：用 Pagefind（Node API）对构建产物目录建站内搜索索引，
 * 产出 `<outDir>/pagefind/`（pagefind.js 入口 + 分语言索引 + wasm）。
 *
 * 索引内容由页面 HTML 里的声明式属性控制（本框架在 layout 中写入）：
 * - `main[data-pagefind-body]`：只索引正文区（顶栏 / 侧栏 / 目录 / 页脚不进索引）；
 * - `body[data-pagefind-ignore]`：整页排除（404 页）；
 * - 多语言按每页 `<html lang>` 自动分语言建索引，浏览器端按当前页 lang 加载对应索引，
 *   无需在此强制单语言；`.md` 镜像等非 HTML 文件天然不参与（默认只扫 HTML）。
 */

import path from 'node:path'
import { existsSync, rmSync } from 'node:fs'
import * as pagefind from 'pagefind'

export interface SearchIndexResult {
  /** 参与索引的页面数。 */
  pages: number
  /** 索引产物目录（`<outDir>/pagefind`）。 */
  outputDir: string
}

/**
 * Pagefind writeFiles 全量落盘的 UI 变体入口（标准 UI / modular UI / component UI /
 * highlight 及其 CSS）。本框架客户端只用 pagefind.js 低层 API（worker / wasm /
 * 索引 / 分片由 pagefind.js 内部按需加载），这些 UI 变体在页面与客户端包里零引用
 * （实测约 425KB/站点部署体积死重）：写盘后按文件名清单移除，搜索功能不受影响。
 * 清单按文件名精确匹配，pagefind 未来版本新增其他文件不受影响（宁多留不误删）。
 */
const PAGEFIND_UNUSED_ENTRIES: readonly string[] = [
  'pagefind-ui.js',
  'pagefind-ui.css',
  'pagefind-modular-ui.js',
  'pagefind-modular-ui.css',
  'pagefind-component-ui.js',
  'pagefind-component-ui.css',
  'pagefind-highlight.js',
]

/** 移除 pagefind 产物里未被引用的 UI 变体文件（单个失败只跳过，不阻塞构建）。 */
function pruneUnusedPagefindEntries(outputDir: string): void {
  for (const name of PAGEFIND_UNUSED_ENTRIES) {
    const target = path.join(outputDir, name)
    if (!existsSync(target)) continue
    try {
      rmSync(target, { force: true })
    } catch {
      // 删除失败保留文件：只影响部署体积，不影响功能
    }
  }
}

/** 对构建产物目录建索引并落盘。任何一步失败都会抛出带上下文的错误（build 中止）。 */
export async function buildSearchIndex(outDir: string): Promise<SearchIndexResult> {
  try {
    const created = await pagefind.createIndex()
    if (created.errors.length > 0 || !created.index) {
      throw new Error(created.errors.join('；') || '未知原因（未返回索引实例）')
    }
    const added = await created.index.addDirectory({ path: outDir })
    if (added.errors.length > 0) {
      throw new Error(added.errors.join('；'))
    }
    const outputDir = path.join(outDir, 'pagefind')
    const written = await created.index.writeFiles({ outputPath: outputDir })
    if (written.errors.length > 0) {
      throw new Error(written.errors.join('；'))
    }
    pruneUnusedPagefindEntries(outputDir)
    return { pages: added.page_count, outputDir }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new Error(`Pagefind 建索引失败：${detail}`)
  } finally {
    // 释放 Pagefind 后台服务（平台二进制子进程）；失败不影响主流程
    await pagefind.close().catch(() => {})
  }
}
