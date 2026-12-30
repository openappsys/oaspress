/**
 * 站点插件（`DocsConfig.plugins`，唯一扩展契约）的执行器与收集工具：
 * - `runTransformHeadHooks` / `runTransformHtmlHooks` / `runBuildEndHooks`：
 *   三个生命周期钩子按数组顺序串行执行；
 * - `collectPluginHead`：合并 plugins[].head（全站静态 head，构建期算一次）；
 * - `collectPluginPageHead`：以页面 env 逐个调用 pageHead，收集非空结果；
 * - `collectPluginClientScripts`：合并 clientScripts，跨插件保序去重；
 * - `collectPluginPublicAssets`：展平 publicAssets 清单（带插件名定位）；
 * - `copyPluginPublicAssets`：build 期把 from 目录整目录拷贝到产物根 to 子路径
 *   （目标文件已存在即报错不静默覆盖——与 Vite public/ 产物、其他插件一视同仁）。
 *
 * - 无插件时全部函数走零开销快路径（返回空数组 / 原样返回 / 不做任何 IO）；
 * - 某个插件钩子抛错 → 包装为带插件名与原始原因的新 Error（`cause` 保留原
 *   错误对象）向上抛出，build 失败 exit 1、dev 返回 500 渲染失败响应；
 * - 插件名缺省用 `plugin-<序号>` 占位（序号从 0 开始，与文档口径一致）。
 */

import { copyFile, mkdir, readdir, stat } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { normalizeHeadTags } from './page-meta.js'
import type {
  OaspressPluginBuildEndContext,
  OaspressPluginContext,
  HeadTag,
  OaspressPlugin,
} from './types.js'

/** 插件展示名：name 非空取 name，否则 `plugin-<idx>`（idx 从 0 开始）。 */
function pluginLabel(plugin: OaspressPlugin, idx: number): string {
  return typeof plugin.name === 'string' && plugin.name.trim() !== '' ? plugin.name : `plugin-${idx}`
}

/** 错误包装：错误信息定位到插件名与钩子，`cause` 保留原始错误对象。 */
function wrapHookError(
  hook: 'transformHead' | 'transformHtml' | 'buildEnd' | 'pageHead',
  label: string,
  error: unknown,
): Error {
  const message = error instanceof Error ? error.message : String(error)
  return new Error(`插件 ${label} 的 ${hook} 执行失败：${message}`, { cause: error })
}

/**
 * 依次执行全部插件的 `transformHead`，收集返回的标签数组并经 head 白名单
 * 统一清洗一次（tag 白名单 + 属性名白名单 + script 防闭合转义）。
 * 返回非数组的插件视为未提供（忽略），保持宽容。
 */
export async function runTransformHeadHooks(
  plugins: readonly OaspressPlugin[] | undefined,
  ctx: OaspressPluginContext,
): Promise<HeadTag[]> {
  if (plugins === undefined || plugins.length === 0) return []
  const collected: HeadTag[] = []
  for (let idx = 0; idx < plugins.length; idx++) {
    const plugin = plugins[idx]!
    const hook = plugin.transformHead
    if (typeof hook !== 'function') continue
    let result: unknown
    try {
      result = await hook(ctx)
    } catch (error) {
      throw wrapHookError('transformHead', pluginLabel(plugin, idx), error)
    }
    if (Array.isArray(result)) collected.push(...(result as HeadTag[]))
  }
  return normalizeHeadTags(collected) ?? []
}

/**
 * 依次执行全部插件的 `transformHtml`：仅当返回值为字符串时更新当前 HTML
 * （返回 undefined / null / 非字符串视为不变更）。
 */
export async function runTransformHtmlHooks(
  html: string,
  plugins: readonly OaspressPlugin[] | undefined,
  ctx: OaspressPluginContext,
): Promise<string> {
  if (plugins === undefined || plugins.length === 0) return html
  let current = html
  for (let idx = 0; idx < plugins.length; idx++) {
    const plugin = plugins[idx]!
    const hook = plugin.transformHtml
    if (typeof hook !== 'function') continue
    let result: unknown
    try {
      result = await hook(current, ctx)
    } catch (error) {
      throw wrapHookError('transformHtml', pluginLabel(plugin, idx), error)
    }
    if (typeof result === 'string') current = result
  }
  return current
}

/** 依次执行全部插件的 `buildEnd`（无该钩子的插件跳过）。仅 build 期调用。 */
export async function runBuildEndHooks(
  plugins: readonly OaspressPlugin[] | undefined,
  ctx: OaspressPluginBuildEndContext,
): Promise<void> {
  if (plugins === undefined || plugins.length === 0) return
  for (let idx = 0; idx < plugins.length; idx++) {
    const plugin = plugins[idx]!
    const hook = plugin.buildEnd
    if (typeof hook !== 'function') continue
    try {
      await hook(ctx)
    } catch (error) {
      throw wrapHookError('buildEnd', pluginLabel(plugin, idx), error)
    }
  }
}

/** 合并 plugins[].head（全站静态 head；数组序）。未配置返回空数组。 */
export function collectPluginHead(plugins: readonly OaspressPlugin[] | undefined): HeadTag[] {
  if (plugins === undefined || plugins.length === 0) return []
  const out: HeadTag[] = []
  for (const plugin of plugins) {
    if (plugin.head !== undefined) out.push(...plugin.head)
  }
  return out
}

/**
 * 以页面 env 逐个调用 plugins[].pageHead，收集非数组返回值之外的标签结果
 * （插件数组序；`null` / `undefined` / 非数组视为本页不注入，保持宽容）。
 * 某个插件的 pageHead 抛错 → 包装为带插件名与原始原因的 Error
 * （cause 保留原对象），build 失败 / dev 500 与生命周期钩子同口径。
 */
export function collectPluginPageHead(
  plugins: readonly OaspressPlugin[] | undefined,
  env: Record<string, unknown>,
): HeadTag[] {
  if (plugins === undefined || plugins.length === 0) return []
  const out: HeadTag[] = []
  for (let idx = 0; idx < plugins.length; idx++) {
    const plugin = plugins[idx]!
    const hook = plugin.pageHead
    if (typeof hook !== 'function') continue
    let result: unknown
    try {
      result = hook(env)
    } catch (error) {
      throw wrapHookError('pageHead', pluginLabel(plugin, idx), error)
    }
    if (Array.isArray(result)) out.push(...(result as HeadTag[]))
  }
  return out
}

/** 合并 plugins[].clientScripts，跨插件保序去重。未配置返回空数组。 */
export function collectPluginClientScripts(plugins: readonly OaspressPlugin[] | undefined): string[] {
  if (plugins === undefined || plugins.length === 0) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const plugin of plugins) {
    for (const script of plugin.clientScripts ?? []) {
      if (seen.has(script)) continue
      seen.add(script)
      out.push(script)
    }
  }
  return out
}

/** 展平 plugins[].publicAssets（带插件展示名，拷贝 / 中间件报错定位用）。 */
export function collectPluginPublicAssets(
  plugins: readonly OaspressPlugin[] | undefined,
): Array<{ pluginName: string; from: string; to: string }> {
  if (plugins === undefined || plugins.length === 0) return []
  const out: Array<{ pluginName: string; from: string; to: string }> = []
  for (let idx = 0; idx < plugins.length; idx++) {
    const plugin = plugins[idx]!
    for (const asset of plugin.publicAssets ?? []) {
      out.push({ pluginName: pluginLabel(plugin, idx), from: asset.from, to: asset.to })
    }
  }
  return out
}

/**
 * build 期静态资产拷贝：逐条把 from（相对 configDir 解析，或绝对路径）整目录
 * 拷贝到 `<outDir>/<to>`。在 Vite build（含 public/ 拷贝）之后调用，与 public
 * 同产物根；目标文件已存在 → 抛错带插件名与目标路径，不静默覆盖。
 * from 目录不存在 → 抛错（配置期未查存在性，此处统一收口）。
 */
export async function copyPluginPublicAssets(
  plugins: readonly OaspressPlugin[] | undefined,
  configDir: string,
  outDir: string,
): Promise<void> {
  const assets = collectPluginPublicAssets(plugins)
  if (assets.length === 0) return
  for (const { pluginName, from, to } of assets) {
    const srcRoot = path.resolve(configDir, from)
    const statResult = await stat(srcRoot).catch(() => null)
    if (statResult === null || !statResult.isDirectory()) {
      throw new Error(`插件 '${pluginName}' 的 publicAssets from 目录不存在（或不是目录）：${srcRoot}`)
    }
    const destRoot = path.join(outDir, to)
    await copyTree(srcRoot, destRoot, pluginName, srcRoot)
  }
}

/** 递归拷贝目录树：目录合并、文件逐个落盘（已存在即抛错，不静默覆盖）。 */
async function copyTree(srcRoot: string, destRoot: string, pluginName: string, fromLabel: string): Promise<void> {
  for (const entry of await readdir(srcRoot, { withFileTypes: true })) {
    const src = path.join(srcRoot, entry.name)
    const dest = path.join(destRoot, entry.name)
    if (entry.isDirectory()) {
      await copyTree(src, dest, pluginName, fromLabel)
    } else if (entry.isFile()) {
      if (existsSync(dest)) {
        throw new Error(
          `插件 '${pluginName}' 的 publicAssets 与已有产物冲突（不静默覆盖）：${dest}` +
            `（from: ${fromLabel}；请调整 to 子路径或清理产物后重试）`,
        )
      }
      await mkdir(path.dirname(dest), { recursive: true })
      await copyFile(src, dest)
    }
  }
}
