/** 加载 oaspress.config.ts（Node 26 原生 TypeScript，可直接 import）。 */

import { existsSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import type { DocsConfig, DocsSpacing } from './types.js'

/** spacing 各键 → 公开 CSS 变量名（校验白名单与 layout 输出共用同一张映射表）。 */
export const SPACING_VAR_NAMES = {
  pageMargin: '--docs-page-gutter',
  maxWidth: '--docs-layout-max-width',
  sidebarMainGap: '--docs-sidebar-main-gap',
  mainTocGap: '--docs-main-toc-gap',
  sidebarWidth: '--docs-sidebar-width',
  tocWidth: '--docs-toc-width',
} as const satisfies Record<keyof DocsSpacing, string>

/** CSS 长度白名单：数字（可带小数）+ 允许单位（px / rem / em / % / vw），不含空白与任何
 * 其他字符（拒绝分号、括号、url(、var(、表达式等注入载体）；`0` 也要求带单位（写 '0px'）。 */
const CSS_LENGTH_PATTERN = /^(?:0|[0-9]*\.?[0-9]+)(?:px|rem|em|%|vw)$/

/** 纯函数：配置值是否为白名单内的 CSS 长度字符串。 */
export function isValidCssLength(value: unknown): value is string {
  return typeof value === 'string' && CSS_LENGTH_PATTERN.test(value.trim())
}

/**
 * spacing 配置归一：仅保留白名单键 + 合法长度值（trim 后写入），非法项丢弃；
 * 未提供或全部非法时返回 undefined。warn = true 时对每个非法项输出一次简短中文告警
 * （含非法键与原始值文本，便于定位）。纯函数，除告警外无副作用。
 */
export function normalizeSpacing(raw: unknown, warn: boolean = true): DocsSpacing | undefined {
  if (raw === undefined || raw === null) return undefined
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    if (warn) {
      console.warn(`[oaspress] spacing 配置需为对象，已忽略：${safeDescribe(raw)}`)
    }
    return undefined
  }
  const source = raw as Record<string, unknown>
  const result: Record<string, string> = {}
  const invalid: string[] = []
  const keys = Object.keys(SPACING_VAR_NAMES) as Array<keyof DocsSpacing>
  for (const key of keys) {
    const value = source[key]
    if (value === undefined) continue
    if (isValidCssLength(value)) {
      result[key] = value.trim()
    } else {
      invalid.push(`${key}=${safeDescribe(value)}`)
    }
  }
  // 白名单之外的未知键同样告警忽略（避免拼写错误静默失效）
  for (const key of Object.keys(source)) {
    if (!(keys as string[]).includes(key) && source[key] !== undefined) {
      invalid.push(`${key}=${safeDescribe(source[key])}`)
    }
  }
  if (warn && invalid.length > 0) {
    console.warn(
      `[oaspress] spacing 配置含非法项（长度须为数字+单位，如 '24px' / '2rem' / '5%'），已忽略：${invalid.join('；')}`,
    )
  }
  return Object.keys(result).length > 0 ? (result as DocsSpacing) : undefined
}

/** 告警文本里安全描述任意值：字符串原样加引号（转义换行防伪造日志行），其余走 JSON。 */
function safeDescribe(value: unknown): string {
  if (typeof value === 'string') return `'${value.replace(/[\r\n]+/g, ' ')}'`
  try {
    const text = JSON.stringify(value)
    return text === undefined ? String(value) : text
  } catch {
    return String(value)
  }
}

export interface LoadedConfig {
  config: DocsConfig
  /** 配置文件所在目录（contentDir / outDir 的基准）。 */
  configDir: string
}

/** 解析并校验配置，补齐默认值。 */
let loadConfigSeq = 0

export async function loadConfig(
  configPath?: string,
  cwd: string = process.cwd(),
  options?: { cacheBust?: boolean },
): Promise<LoadedConfig> {
  const resolved = path.resolve(cwd, configPath ?? 'oaspress.config.ts')
  if (!existsSync(resolved)) {
    throw new Error(`找不到配置文件：${resolved}（可用 --config 指定）`)
  }
  let mod: { default?: unknown }
  try {
    // Node ESM 按完整 URL（含 query）缓存模块：cacheBust 时追加递增查询串触发重新执行，
    // 同时保留 file:// 协议与原始目录基准（相对 import 与类型擦除行为不变）。
    const baseUrl = pathToFileURL(resolved).href
    const url = options?.cacheBust ? `${baseUrl}?oaspress-reload=${Date.now()}-${++loadConfigSeq}` : baseUrl
    mod = (await import(url)) as { default?: unknown }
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
    // 页面边距与栏间距：白名单键 + CSS 长度校验，非法值忽略并告警；全非法 / 未提供为 undefined
    spacing: normalizeSpacing(user.spacing),
    // 顶栏切换控件外观：只接受 'icon'，其余（含缺省 / 非法值）静默回退 'dropdown'
    langSwitch: user.langSwitch === 'icon' ? 'icon' : 'dropdown',
    themeSwitch: user.themeSwitch === 'icon' ? 'icon' : 'dropdown',
    // 图标下拉展开触发方式：只接受 'hover'，其余（含缺省 / 非法值）静默回退 'click'
    switchTrigger: user.switchTrigger === 'hover' ? 'hover' : 'click',
    footer: user.footer,
    locales: user.locales,
    contentDir: user.contentDir ?? '.',
    outDir: user.outDir ?? 'dist',
    // dev / preview 监听地址：非空字符串（trim 后）才生效，其余视为未配置（沿用默认仅本机）
    host:
      typeof user.host === 'string' && user.host.trim() !== ''
        ? user.host.trim()
        : undefined,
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
