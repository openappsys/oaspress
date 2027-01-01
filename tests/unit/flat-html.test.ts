/**
 * flatHtml 扁平 HTML 产物开关单测：
 * - 配置归一：布尔透传、缺省关闭、非布尔抛错（validateFieldTypes 布尔组）；
 * - 路径推导纯函数：关闭恒 null / 开启每路由 `<route>.html` / 根路由不重复；
 * - 真实 buildSite 集成（dist 已构建时跑，缺失自动跳过）：关闭产物布局不变、
 *   开启每页双写且内容逐字节一致、根路由与 404 不双写、内置死链检查照常通过。
 */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'
import { normalizeUserConfig } from '../../packages/oaspress/src/config.js'
import { flatHtmlArtifactFor } from '../../packages/oaspress/src/ssg.js'
import type { DocsConfig } from '../../packages/oaspress/src/types.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const DIST = path.join(ROOT, 'packages', 'oaspress', 'dist')

/** 合法最小配置（sidebar 必填）。 */
function baseConfig(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    sidebar: [{ text: '指南', items: [{ text: '介绍', link: '/' }] }],
    ...extra,
  }
}

describe('flatHtml 配置归一', () => {
  it('缺省不设键（undefined 视为关闭，产物布局不变）', () => {
    expect(normalizeUserConfig(baseConfig()).flatHtml).toBeUndefined()
  })

  it('true / false 布尔透传', () => {
    expect(normalizeUserConfig(baseConfig({ flatHtml: true })).flatHtml).toBe(true)
    expect(normalizeUserConfig(baseConfig({ flatHtml: false })).flatHtml).toBe(false)
  })

  it('非布尔值抛「字段类型错误」（拦截字符串 truthy 静默反向生效）；null 视为未配置', () => {
    expect(() => normalizeUserConfig(baseConfig({ flatHtml: 'true' }))).toThrowError(
      /字段 flatHtml 期望布尔值（boolean），收到 string/,
    )
    expect(() => normalizeUserConfig(baseConfig({ flatHtml: 1 }))).toThrowError(/字段 flatHtml 期望布尔值/)
    expect(() => normalizeUserConfig(baseConfig({ flatHtml: null }))).not.toThrow()
    expect(normalizeUserConfig(baseConfig({ flatHtml: null })).flatHtml).toBeUndefined()
  })
})

describe('flatHtmlArtifactFor 路径推导', () => {
  const outDir = path.join('out', 'dist')

  it('关闭（缺省 / false）恒返回 null——产物布局与历史版本一字不变', () => {
    const off = normalizeUserConfig(baseConfig()) as DocsConfig & { title: string }
    expect(flatHtmlArtifactFor(off, '/', outDir)).toBeNull()
    expect(flatHtmlArtifactFor(off, '/guide/a', outDir)).toBeNull()
    expect(flatHtmlArtifactFor(off, '/en/guide/a', outDir)).toBeNull()
  })

  it('开启：每个非根路由得 `<route>.html` 扁平路径', () => {
    const on = normalizeUserConfig(baseConfig({ flatHtml: true })) as DocsConfig & { title: string }
    expect(flatHtmlArtifactFor(on, '/guide/a', outDir)).toBe(path.join(outDir, 'guide', 'a.html'))
    expect(flatHtmlArtifactFor(on, '/en/guide/a', outDir)).toBe(path.join(outDir, 'en', 'guide', 'a.html'))
    expect(flatHtmlArtifactFor(on, '/components', outDir)).toBe(path.join(outDir, 'components.html'))
  })

  it('开启但根路由返回 null（`/` 产物本就是 index.html，不重复写）', () => {
    const on = normalizeUserConfig(baseConfig({ flatHtml: true })) as DocsConfig & { title: string }
    expect(flatHtmlArtifactFor(on, '/', outDir)).toBeNull()
  })
})

/* ── 真实 buildSite 集成（依赖 dist 编译产物；缺失时跳过，pnpm test 主链路先 build 必有 dist）── */

const distReady = existsSync(path.join(DIST, 'ssg.js'))

/** 最小三页站点（index + guide/a + guide/b），search 关闭跳过 Pagefind。 */
async function buildTmpSite(flatHtml: boolean): Promise<{ outDir: string; cleanup: () => void }> {
  const { buildSite } = await import(pathToFileURL(path.join(DIST, 'ssg.js')).href)
  const { normalizeUserConfig: normalizeFromDist } = await import(
    pathToFileURL(path.join(DIST, 'config.js')).href
  ) as typeof import('../../packages/oaspress/src/config.js')
  const tmp = mkdtempSync(path.join(tmpdir(), 'oaspress-flat-html-'))
  writeFileSync(path.join(tmp, 'index.md'), '# 首页\n\n欢迎。\n')
  mkdirSync(path.join(tmp, 'guide'), { recursive: true })
  writeFileSync(path.join(tmp, 'guide', 'a.md'), '# 指南 A\n\n内容 A。\n')
  writeFileSync(path.join(tmp, 'guide', 'b.md'), '# 指南 B\n\n内容 B。\n')
  const config = normalizeFromDist({
    title: 'flatHtml 集成站',
    sidebar: [
      {
        text: '指南',
        items: [
          { text: '首页', link: '/' },
          { text: 'A', link: '/guide/a' },
          { text: 'B', link: '/guide/b' },
        ],
      },
    ],
    search: false,
    flatHtml,
  })
  await buildSite({ config, configDir: tmp })
  return { outDir: path.join(tmp, 'dist'), cleanup: () => rmSync(tmp, { recursive: true, force: true }) }
}

function listHtmlFiles(dir: string, base = ''): string[] {
  const files: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const rel = base === '' ? entry.name : `${base}/${entry.name}`
    if (entry.isDirectory()) files.push(...listHtmlFiles(path.join(dir, entry.name), rel))
    else if (entry.name.endsWith('.html')) files.push(rel)
  }
  return files.sort()
}

describe.skipIf(!distReady)('buildSite 集成：双写与布局不变', () => {
  it(
    '开关关闭：产物只有目录式 index.html（布局与历史版本一字不变）',
    { timeout: 120_000 },
    async () => {
      const { outDir, cleanup } = await buildTmpSite(false)
      try {
        expect(listHtmlFiles(outDir)).toEqual([
          '404.html',
          '500.html',
          'guide/a/index.html',
          'guide/b/index.html',
          'index.html',
        ])
      } finally {
        cleanup()
      }
    },
  )

  it(
    '开关开启：每页双写且内容逐字节一致；根路由与 404 不双写',
    { timeout: 120_000 },
    async () => {
      const { outDir, cleanup } = await buildTmpSite(true)
      try {
        expect(listHtmlFiles(outDir)).toEqual([
          '404.html',
          '500.html',
          'guide/a.html',
          'guide/a/index.html',
          'guide/b.html',
          'guide/b/index.html',
          'index.html',
        ])
        // 双写内容一致（同一 HTML 字符串写两份）
        for (const route of ['guide/a', 'guide/b']) {
          const directory = readFileSync(path.join(outDir, route, 'index.html'), 'utf8')
          const flat = readFileSync(path.join(outDir, `${route}.html`), 'utf8')
          expect(flat).toBe(directory)
        }
        // 内置死链检查在 buildSite 内部已跑过：能走到这里即通过（扁平 .html 直链兼容不回归）
      } finally {
        cleanup()
      }
    },
  )
})
