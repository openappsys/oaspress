/**
 * 静态站点构建：扫描 markdown → 渲染页面 → Vite 产出客户端资源 → 套 layout 写 dist。
 */

import { readdir, readFile, mkdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { build } from 'vite'
import { collectLanguages, createHighlighterFor, MarkdownPipeline } from './markdown.js'
import { buildPager, relPrefix, renderLayout, type PageAssets } from './layout.js'
import type { DocsConfig } from './types.js'

export interface SitePaths {
  contentDir: string
  outDir: string
}

/** 解析内容目录与输出目录（相对配置文件目录）。 */
export function resolvePaths(config: DocsConfig, configDir: string): SitePaths {
  return {
    contentDir: path.resolve(configDir, config.contentDir ?? '.'),
    outDir: path.resolve(configDir, config.outDir ?? 'dist'),
  }
}

const SKIP_DIR_NAMES = new Set(['node_modules', '.git', 'dist'])

/** 递归收集内容目录下全部 .md 文件（跳过 node_modules / .git / dist）。 */
async function walkMarkdown(dir: string, acc: string[]): Promise<void> {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP_DIR_NAMES.has(entry.name)) continue
      await walkMarkdown(path.join(dir, entry.name), acc)
    } else if (entry.isFile() && entry.name.endsWith('.md')) {
      acc.push(path.join(dir, entry.name))
    }
  }
}

/** 递归收集内容目录下全部 .md 文件。 */
export async function scanMarkdownFiles(contentDir: string): Promise<string[]> {
  const files: string[] = []
  await walkMarkdown(contentDir, files)
  return files.sort()
}

/** 内容文件路径 → 路由（index.md → '/'，components/demo.md → '/components/demo'）。 */
export function routeFromPath(contentDir: string, file: string): string {
  const rel = path.relative(contentDir, file).replace(/\\/g, '/')
  const withoutExt = rel.replace(/\.md$/, '')
  if (withoutExt === 'index') return '/'
  return `/${withoutExt}`
}

interface ManifestEntry {
  file: string
  css?: string[]
}

/** 读取 Vite manifest 并移除内部目录。 */
async function consumeManifest(outDir: string): Promise<Record<string, ManifestEntry>> {
  const manifestPath = path.join(outDir, '.vite', 'manifest.json')
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as Record<string, ManifestEntry>
  await rm(path.join(outDir, '.vite'), { recursive: true, force: true })
  return manifest
}

/** 精确全量入口导入（引号内就是 '@oas-ui/ui' 本体；子路径 '@oas-ui/ui/xxx' 不匹配）。 */
const BARREL_IMPORT_RE = /["']@oas-ui\/ui["']/

/**
 * build 门禁：客户端入口禁止全量导入 '@oas-ui/ui'（会把全部组件打进单文件）。
 * 只允许子路径按需导入（如 import '@oas-ui/ui/basic/button'）。
 */
async function assertSubpathImports(clientEntry: string): Promise<void> {
  let source: string
  try {
    source = await readFile(clientEntry, 'utf8')
  } catch {
    return // 入口文件缺失交给后续 Vite 构建报错
  }
  if (BARREL_IMPORT_RE.test(source)) {
    throw new Error(
      `客户端入口 ${clientEntry} 包含全量入口导入 '@oas-ui/ui'：` +
        '请改为子路径按需导入（如 import \'@oas-ui/ui/basic/button\'），避免把组件库全部组件打入客户端包',
    )
  }
}

/** 静态构建入口。 */
export async function buildSite(options: {
  config: DocsConfig
  configDir: string
}): Promise<void> {
  const { config, configDir } = options
  const { contentDir, outDir } = resolvePaths(config, configDir)

  const files = await scanMarkdownFiles(contentDir)
  const clientEntry = path.join(contentDir, 'assets', 'client.ts')

  await assertSubpathImports(clientEntry)

  const sources = await Promise.all(files.map((file) => readFile(file, 'utf8')))
  const highlighter = await createHighlighterFor(collectLanguages(sources))
  const pipeline = new MarkdownPipeline(highlighter, config)

  const pages = files.map((file, i) => {
    const route = routeFromPath(contentDir, file)
    return { route, rendered: pipeline.render(sources[i], route) }
  })

  // 1) 客户端资源（oas-ui 组件 + 主题 + 站点样式），带 manifest 以便拿到 hash 文件名
  await build({
    root: contentDir,
    base: './',
    appType: 'custom',
    build: {
      outDir,
      emptyOutDir: true,
      manifest: true,
      rolldownOptions: {
        input: { client: clientEntry },
      },
    },
  })

  const manifest = await consumeManifest(outDir)
  const entry = manifest['assets/client.ts']
  if (!entry) {
    throw new Error(`构建产物缺少客户端入口（manifest 未找到 assets/client.ts）`)
  }

  // 2) 每页套 layout 写 HTML（资源用页面深度对应的相对路径）
  for (const page of pages) {
    const rel = relPrefix(page.route)
    const assets: PageAssets = {
      scripts: [rel + entry.file],
      styles: (entry.css ?? []).map((css) => rel + css),
    }
    const html = renderLayout({
      ...page.rendered,
      config,
      assets,
      pager: buildPager(config, page.route),
    })
    const outFile =
      page.route === '/' ? path.join(outDir, 'index.html') : path.join(outDir, page.route, 'index.html')
    await mkdir(path.dirname(outFile), { recursive: true })
    await writeFile(outFile, html, 'utf8')
  }
}
