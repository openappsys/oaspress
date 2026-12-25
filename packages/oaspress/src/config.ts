/** 加载 oaspress.config.ts（Node 26 原生 TypeScript，可直接 import）。 */

import { existsSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import type { DocsConfig } from './types.js'

export interface LoadedConfig {
  config: DocsConfig
  /** 配置文件所在目录（contentDir / outDir 的基准）。 */
  configDir: string
}

/** 解析并校验配置，补齐默认值。 */
export async function loadConfig(
  configPath?: string,
  cwd: string = process.cwd(),
): Promise<LoadedConfig> {
  const resolved = path.resolve(cwd, configPath ?? 'oaspress.config.ts')
  if (!existsSync(resolved)) {
    throw new Error(`找不到配置文件：${resolved}（可用 --config 指定）`)
  }
  let mod: { default?: unknown }
  try {
    mod = (await import(pathToFileURL(resolved).href)) as { default?: unknown }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new Error(
      `加载配置失败：${resolved}\n` +
        '配置文件需使用 Node 可直接执行的 TypeScript 语法（仅类型标注可擦除，勿用 enum/namespace/参数属性）。\n' +
        `原因：${detail}`,
    )
  }
  const user = mod.default as Partial<DocsConfig> | undefined
  if (!user || typeof user !== 'object' || !Array.isArray(user.sidebar)) {
    throw new Error('配置文件需 default 导出对象，且必须包含 sidebar 数组')
  }
  if (user.locales !== undefined && (typeof user.locales !== 'object' || Array.isArray(user.locales) || user.locales === null)) {
    throw new Error('locales 必须是对象（key 为 URL 前缀段，`root` 表示默认语言）')
  }
  const config: DocsConfig = {
    title: user.title ?? '文档站',
    description: user.description,
    lang: user.lang ?? 'zh-CN',
    // 只接受合法字面量（配置未经编译期检查时的运行期兜底）；非法值视为缺省（按 lang 推导）
    dir: user.dir === 'ltr' || user.dir === 'rtl' ? user.dir : undefined,
    nav: user.nav,
    sidebar: user.sidebar,
    // 只接受合法字面量；非法值构建期静默回退默认骨架 'topbar'
    shellLayout: user.shellLayout === 'sidebar-first' ? 'sidebar-first' : 'topbar',
    // 仅接受 true 显式开启（缺省 / 其他 truthy 一律视为 false）
    sidebarTreeLines: user.sidebarTreeLines === true,
    // 顶栏切换控件外观：只接受 'icon'，其余（含缺省 / 非法值）静默回退 'dropdown'
    langSwitch: user.langSwitch === 'icon' ? 'icon' : 'dropdown',
    themeSwitch: user.themeSwitch === 'icon' ? 'icon' : 'dropdown',
    footer: user.footer,
    locales: user.locales,
    contentDir: user.contentDir ?? '.',
    outDir: user.outDir ?? 'dist',
    siteUrl: user.siteUrl ? user.siteUrl.replace(/\/+$/, '') : undefined,
    llms: user.llms,
    author: user.author,
    search: user.search,
    // 仅接受 true 显式开启（缺省 / 其他 truthy 一律视为 false，门禁默认严格）
    allowBarrelImport: user.allowBarrelImport === true,
    favicon: typeof user.favicon === 'string' && user.favicon !== '' ? user.favicon : undefined,
    version: normalizeVersion(user.version),
    ogImage: typeof user.ogImage === 'string' && user.ogImage !== '' ? user.ogImage : undefined,
  }
  return { config, configDir: path.dirname(resolved) }
}

/** version 配置归一：空串 / 空 text 视为未配置；对象需带非空 text。 */
function normalizeVersion(
  version: DocsConfig['version'],
): DocsConfig['version'] {
  if (typeof version === 'string') return version === '' ? undefined : version
  if (version === null || typeof version !== 'object') return undefined
  const text = typeof version.text === 'string' ? version.text : ''
  if (text === '') return undefined
  const href = typeof version.href === 'string' && version.href !== '' ? version.href : undefined
  return { text, href }
}
