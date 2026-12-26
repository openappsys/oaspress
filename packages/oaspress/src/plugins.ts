/**
 * 站点生命周期插件钩子执行器（`DocsConfig.plugins`）：
 * - `transformHead` / `transformHtml` / `buildEnd` 三个钩子按数组顺序串行执行；
 * - 无插件时零开销快路径（transformHead 返回空数组、transformHtml 原样返回）；
 * - 某个插件钩子抛错 → 包装为带插件名与原始原因的新 Error（`cause` 保留原
 *   错误对象）向上抛出，build 失败 exit 1、dev 返回 500 渲染失败响应；
 * - 插件名缺省用 `plugin-<序号>` 占位（序号从 0 开始，与文档口径一致）。
 */

import { normalizeHeadTags } from './page-meta.js'
import type {
  DocsPlugin,
  DocsPluginBuildEndContext,
  DocsPluginContext,
  HeadTag,
} from './types.js'

/** 插件展示名：name 非空取 name，否则 `plugin-<idx>`（idx 从 0 开始）。 */
function pluginLabel(plugin: DocsPlugin, idx: number): string {
  return typeof plugin.name === 'string' && plugin.name.trim() !== '' ? plugin.name : `plugin-${idx}`
}

/** 错误包装：错误信息定位到插件名与钩子，`cause` 保留原始错误对象。 */
function wrapHookError(hook: 'transformHead' | 'transformHtml' | 'buildEnd', label: string, error: unknown): Error {
  const message = error instanceof Error ? error.message : String(error)
  return new Error(`插件 ${label} 的 ${hook} 执行失败：${message}`, { cause: error })
}

/**
 * 依次执行全部插件的 `transformHead`，收集返回的标签数组并经 head 白名单
 * 统一清洗一次（tag 白名单 + 属性名白名单 + script 防闭合转义）。
 * 返回非数组的插件视为未提供（忽略），保持宽容。
 */
export async function runTransformHeadHooks(
  plugins: readonly DocsPlugin[] | undefined,
  ctx: DocsPluginContext,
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
  plugins: readonly DocsPlugin[] | undefined,
  ctx: DocsPluginContext,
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
  plugins: readonly DocsPlugin[] | undefined,
  ctx: DocsPluginBuildEndContext,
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
