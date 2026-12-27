import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { expect, test } from '@playwright/test'

/**
 * 性能预算门禁（tests/perf-budget.test.mjs 迁入标准 runner；原套件无 check 调用点，
 * 断言以 expect 承接原退出码语义）：
 *  1. loadConfig 读示例站配置后调用 buildSite 输出到临时 outDir（outDir 支持绝对
 *     路径，contentDir 等其余配置不变），测量完整构建耗时 buildMs；
 *  2. 直接使用 buildSite 返回的 clientJs / clientCss（由 Vite manifest 的 entry 与
 *     imports 字段递归收集，排除 dynamicImports 懒加载分包，与首屏阻断模块图严格一致，
 *     不做脆弱的正则源码匹配）；
 *  3. 计算：首屏静态 JS raw / gzip(level 9) 总量、首页样式表 gzip 总量、首页 HTML
 *     按 UTF-8 实际字节计的 raw / gzip 大小；
 *  4. 预算阈值（实测基线 + ~15% 余量；分包减重后 client 首屏静态 JS 实测 gzip
 *     ≈ 42.7 KB，较全量入口时期 136.75 KB 下降约 69%）：
 *       - 首屏静态依赖图 JS gzip 总量 ≤ 50 KB；
 *       - 首页样式表 CSS gzip 总量 ≤ 10 KB（实测 ≈ 5.2 KB）；
 *       - 首页 HTML raw（UTF-8 字节）≤ 60 KB；
 *       - 完整 buildSite 耗时 ≤ 15 秒。
 *     任一超限明细随测试失败输出（各静态依赖 chunk raw/gzip 降序 Top 20）；
 *     finally 清理临时构建目录并校验已删除。
 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const DOCS_DIR = path.join(ROOT, 'docs')
const DIST_DIR = path.join(ROOT, 'packages', 'oaspress', 'dist')

// 预算阈值（实测基线 + ~15% 余量，见文件头注释）
const BUDGET = {
  /** 首屏静态依赖图 JS gzip 总量上限（KB） */
  jsGzipKb: 50,
  /** 首页样式表 CSS gzip 总量上限（KB） */
  cssGzipKb: 10,
  /** 首页 HTML raw（UTF-8 字节）上限（KB） */
  htmlRawKb: 60,
  /** 完整 buildSite 耗时上限（秒） */
  buildSeconds: 15,
}

const kb = (bytes: number) => Math.round((bytes / 1024) * 100) / 100
const gzipBytes = (buffer: Buffer) => zlib.gzipSync(buffer, { level: 9 }).length
const gzipKb = (buffer: Buffer) => kb(gzipBytes(buffer))

test.describe('性能预算门禁', () => {
  test('buildSite 产物体积与完整构建耗时均在预算内（临时 outDir 自清理）', async () => {
    const { loadConfig } = await import(pathToFileURL(path.join(DIST_DIR, 'config.js')).href)
    const { buildSite } = await import(pathToFileURL(path.join(DIST_DIR, 'ssg.js')).href)

    const loaded = await loadConfig(path.join(DOCS_DIR, 'oaspress.config.ts'), DOCS_DIR, { command: 'build' })
    // 临时 outDir 用仓库内独立目录（避免改变 contentDir / publicDir 相对 configDir 解析语义），收尾清理
    const tmpOut = path.join(ROOT, `.tmp-perf-${process.pid}`)
    const config = { ...loaded.config, outDir: tmpOut }

    let buildMs = 0
    let analysis: {
      jsRows: Array<{ rel: string; raw: number; gzip: number }>
      cssRows: Array<{ rel: string; raw: number; gzip: number }>
      jsRaw: number
      jsGzip: number
      cssRaw: number
      cssGzip: number
      htmlRaw: number
      htmlGzip: number
    } | undefined
    try {
      const started = Date.now()
      const built = await buildSite({ config, configDir: DOCS_DIR })
      buildMs = Date.now() - started

      if (!Array.isArray(built.clientJs) || built.clientJs.length === 0) {
        throw new Error('perf-budget: buildSite 返回的 clientJs 为空（无法统计首屏静态依赖图）')
      }
      const jsRows: Array<{ rel: string; raw: number; gzip: number }> = []
      let jsRawTotal = 0
      let jsGzipTotal = 0
      for (const rel of built.clientJs) {
        const file = path.resolve(tmpOut, rel)
        if (!fs.existsSync(file)) throw new Error(`perf-budget: manifest 记录的产物 JS 不存在：${rel}`)
        const bytes = fs.readFileSync(file)
        jsRawTotal += bytes.length
        jsGzipTotal += gzipBytes(bytes)
        jsRows.push({ rel, raw: kb(bytes.length), gzip: kb(gzipBytes(bytes)) })
      }

      const cssRows: Array<{ rel: string; raw: number; gzip: number }> = []
      let cssRawTotal = 0
      let cssGzipTotal = 0
      for (const rel of new Set(built.clientCss)) {
        const file = path.resolve(tmpOut, rel)
        if (!fs.existsSync(file)) throw new Error(`perf-budget: manifest 记录的产物 CSS 不存在：${rel}`)
        const bytes = fs.readFileSync(file)
        cssRawTotal += bytes.length
        cssGzipTotal += gzipBytes(bytes)
        cssRows.push({ rel, raw: kb(bytes.length), gzip: kb(gzipBytes(bytes)) })
      }

      const htmlBuffer = fs.readFileSync(path.join(tmpOut, 'index.html'))
      analysis = {
        jsRows,
        cssRows,
        jsRaw: kb(jsRawTotal),
        jsGzip: kb(jsGzipTotal),
        cssRaw: kb(cssRawTotal),
        cssGzip: kb(cssGzipTotal),
        htmlRaw: kb(htmlBuffer.byteLength),
        htmlGzip: kb(gzipBytes(htmlBuffer)),
      }
    } finally {
      try {
        fs.rmSync(tmpOut, { recursive: true, force: true })
      } catch { /* 清理失败不掩盖构建 / 分析错误 */ }
    }
    if (analysis === undefined) throw new Error('perf-budget: 构建分析结果缺失（build 未完成）')
    const cleaned = !fs.existsSync(tmpOut)

    analysis.jsRows.sort((a, b) => b.gzip - a.gzip)
    console.log('perf-budget: 首屏静态依赖图 JS（manifest imports 递归，dynamicImports 懒加载不计）')
    for (const row of analysis.jsRows.slice(0, 20)) {
      console.log(`  ${row.rel.padEnd(44)} raw ${String(row.raw).padStart(8)} KB  gzip ${String(row.gzip).padStart(7)} KB`)
    }
    console.log('perf-budget: 客户端入口关联样式表 CSS')
    for (const row of analysis.cssRows.slice(0, 20)) {
      console.log(`  ${row.rel.padEnd(44)} raw ${String(row.raw).padStart(8)} KB  gzip ${String(row.gzip).padStart(7)} KB`)
    }

    const buildSeconds = Math.round((buildMs / 1000) * 100) / 100
    const results = [
      { name: '首屏静态 JS gzip 总量', actual: `${analysis.jsGzip} KB`, budget: `≤ ${BUDGET.jsGzipKb} KB`, ok: analysis.jsGzip <= BUDGET.jsGzipKb },
      { name: '入口 CSS gzip 总量', actual: `${analysis.cssGzip} KB`, budget: `≤ ${BUDGET.cssGzipKb} KB`, ok: analysis.cssGzip <= BUDGET.cssGzipKb },
      { name: '首页 HTML raw（UTF-8）', actual: `${analysis.htmlRaw} KB`, budget: `≤ ${BUDGET.htmlRawKb} KB`, ok: analysis.htmlRaw <= BUDGET.htmlRawKb },
      { name: '完整 buildSite 耗时', actual: `${buildSeconds} s`, budget: `≤ ${BUDGET.buildSeconds} s`, ok: buildSeconds <= BUDGET.buildSeconds },
    ]
    let failed = 0
    for (const r of results) {
      console.log(`  ${r.ok ? 'PASS' : 'FAIL'}  ${r.name}: ${r.actual}（预算 ${r.budget}）`)
      if (!r.ok) failed++
    }
    console.log(
      `perf-budget: JS raw ${analysis.jsRaw} KB / gzip ${analysis.jsGzip} KB · CSS raw ${analysis.cssRaw} KB / gzip ${analysis.cssGzip} KB · ` +
      `HTML raw ${analysis.htmlRaw} KB / gzip ${analysis.htmlGzip} KB · build ${buildMs}ms · 临时目录清理=${cleaned}`,
    )
    // 原 `if (failed > 0 || !cleaned) process.exitCode = 1` 的退出码语义由 expect 承接
    expect(failed, '性能预算各项全部达标').toBe(0)
    expect(cleaned, '临时构建目录已清理').toBe(true)
  })
})
