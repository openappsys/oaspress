/** 加载 oaspress.config.ts（经 Vite loadConfigFromFile 打包执行，支持标准 TypeScript 与本地相对模块 import）。 */

import { existsSync } from 'node:fs'
import path from 'node:path'
import { loadConfigFromFile } from 'vite'
import type { DocsConfig, DocsSpacing, EditLinkConfig, NormalizedBlogConfig, ResolvedDocsConfig, SocialLink } from './types.js'
import { normalizeBase } from './base.js'
import { normalizeHeadTags } from './page-meta.js'
import { normalizeVersions } from './versions.js'

/** 非空字符串（trim 后）守卫。 */
function nonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value : undefined
}

/** 社交链接数组归一：只保留 text 与 link 均为非空字符串的项（icon / label 可选）。 */
function normalizeSocialLinks(input: unknown): SocialLink[] | undefined {
  if (!Array.isArray(input)) return undefined
  const out: SocialLink[] = []
  for (const entry of input) {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) continue
    const record = entry as Record<string, unknown>
    const text = nonEmptyString(record.text)
    const link = nonEmptyString(record.link)
    if (text === undefined || link === undefined) continue
    const item: SocialLink = { text, link }
    const icon = nonEmptyString(record.icon)
    const label = nonEmptyString(record.label)
    if (icon !== undefined) item.icon = icon
    if (label !== undefined) item.label = label
    out.push(item)
  }
  return out.length > 0 ? out : undefined
}

/** 编辑此页配置归一：pattern 非空字符串才算合法（text 可选），否则整体不设。 */
function normalizeEditLink(input: unknown): EditLinkConfig | undefined {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return undefined
  const record = input as { pattern?: unknown; text?: unknown }
  const pattern = nonEmptyString(record.pattern)
  if (pattern === undefined) return undefined
  const config: EditLinkConfig = { pattern }
  const text = nonEmptyString(record.text)
  if (text !== undefined) config.text = text
  return config
}

/**
 * 死链检查配置归一：`true` → `true`（完全跳过）；非空字符串数组 → 过滤空串后的
 * 字符串数组（豁免名单）；其余（缺省 / `false` / 非法类型 / 全空数组）→ 缺省
 * 开启检查的语义由消费方按「非 true 且非数组」判定，这里保持 `undefined` 不设。
 */
function normalizeIgnoreDeadLinks(input: unknown): boolean | string[] | undefined {
  if (input === true) return true
  if (Array.isArray(input)) {
    const patterns = input.filter((item): item is string => nonEmptyString(item) !== undefined)
    return patterns
  }
  return undefined
}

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

/**
 * markdown 管线扩展归一：`options` 逐键布尔清洗（只保留 boolean 值），
 * `config` 仅保留函数引用（白名单逐字段构造会丢弃函数型字段，这里显式保留）。
 * 整体不是对象或缺省时返回 undefined。
 */
function normalizeMarkdown(raw: unknown): DocsConfig['markdown'] | undefined {
  if (raw === undefined || raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return undefined
  }
  const record = raw as { options?: unknown; config?: unknown }
  const result: DocsConfig['markdown'] = {}
  if (record.options !== undefined && record.options !== null && typeof record.options === 'object' && !Array.isArray(record.options)) {
    const options = record.options as { html?: unknown; linkify?: unknown }
    const cleaned: { html?: boolean; linkify?: boolean } = {}
    if (typeof options.html === 'boolean') cleaned.html = options.html
    if (typeof options.linkify === 'boolean') cleaned.linkify = options.linkify
    if (Object.keys(cleaned).length > 0) result.options = cleaned
  }
  if (typeof record.config === 'function') {
    result.config = record.config as NonNullable<DocsConfig['markdown']>['config']
  }
  return Object.keys(result).length > 0 ? result : undefined
}

/**
 * 站点插件数组归一（唯一扩展契约：生命周期钩子 + 内容能力钩子同一数组）：
 * 非数组 → undefined；数组项须为普通对象，浅构造新对象只保留白名单字段——
 * `name` 非空字符串、五个内容 / 生命周期钩子（transformHead / transformHtml /
 * buildEnd / markdownIt / pageHead）与三个数据字段（head / clientScripts /
 * publicAssets）
 * 保留函数 / 数据引用，绝不做深拷贝抹函数；既无 name 也无任何字段能力的
 * 空插件跳过；全部非法 / 空数组返回 undefined（与其余可选字段「未配置不设键」
 * 的归一口径一致）。
 * 内容能力字段校验（配置加载期抛错定位，绝不静默放行）：
 * - `head` 走 `normalizeHeadTags` 与 `config.head` 同一白名单清洗（非法项静默丢弃）；
 * - `clientScripts` 非数组 → 抛错；数组只保留非空字符串项（保序）；
 * - `publicAssets` 非数组 / 元素缺 `from` / `to` 非法 → 抛错；`to` 归一化去
 *   首尾斜杠后逐段校验（拒绝 `..` / `.` / 反斜杠 / 空段——防产物根之外的路径逃逸）。
 * 抛错信息以 `plugins[<序号>]` 定位，name 非空时附带插件名。
 */
function normalizePlugins(raw: unknown): DocsConfig['plugins'] | undefined {
  if (!Array.isArray(raw)) return undefined
  const out: NonNullable<DocsConfig['plugins']> = []
  for (let index = 0; index < raw.length; index++) {
    const entry = raw[index]
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) continue
    const record = entry as Record<string, unknown>
    const plugin: NonNullable<DocsConfig['plugins']>[number] = {}
    const name = nonEmptyString(record.name)
    if (name !== undefined) plugin.name = name
    const label = name ?? `plugin-${index}`
    if (typeof record.transformHead === 'function') {
      plugin.transformHead = record.transformHead as NonNullable<DocsConfig['plugins']>[number]['transformHead']
    }
    if (typeof record.transformHtml === 'function') {
      plugin.transformHtml = record.transformHtml as NonNullable<DocsConfig['plugins']>[number]['transformHtml']
    }
    if (typeof record.buildEnd === 'function') {
      plugin.buildEnd = record.buildEnd as NonNullable<DocsConfig['plugins']>[number]['buildEnd']
    }
    if (typeof record.markdownIt === 'function') {
      plugin.markdownIt = record.markdownIt as NonNullable<DocsConfig['plugins']>[number]['markdownIt']
    }
    if (typeof record.pageHead === 'function') {
      plugin.pageHead = record.pageHead as NonNullable<DocsConfig['plugins']>[number]['pageHead']
    }
    const head = normalizeHeadTags(record.head)
    if (head !== undefined) plugin.head = head
    if (record.clientScripts !== undefined) {
      if (!Array.isArray(record.clientScripts)) {
        throw new Error(
          `plugins[${index}]（${label}）的 clientScripts 必须是字符串数组，收到 ${safeDescribe(record.clientScripts)}`,
        )
      }
      const scripts = record.clientScripts.filter(
        (item): item is string => typeof item === 'string' && item.trim() !== '',
      )
      if (scripts.length > 0) plugin.clientScripts = scripts
    }
    if (record.publicAssets !== undefined) {
      if (!Array.isArray(record.publicAssets)) {
        throw new Error(
          `plugins[${index}]（${label}）的 publicAssets 必须是数组，收到 ${safeDescribe(record.publicAssets)}`,
        )
      }
      const assets: NonNullable<DocsConfig['plugins']>[number]['publicAssets'] = []
      for (const item of record.publicAssets) {
        if (typeof item !== 'object' || item === null || Array.isArray(item)) {
          throw new Error(`plugins[${index}]（${label}）的 publicAssets 数组项必须是 { from, to } 对象`)
        }
        const { from, to } = item as { from?: unknown; to?: unknown }
        if (typeof from !== 'string' || from.trim() === '') {
          throw new Error(
            `plugins[${index}]（${label}）的 publicAssets[].from 必须是非空字符串（资产目录，相对配置文件目录或绝对路径）`,
          )
        }
        const toNormalized = normalizePublicAssetTo(to, `plugins[${index}]（${label}）`)
        assets.push({ from: from.trim(), to: toNormalized })
      }
      if (assets.length > 0) plugin.publicAssets = assets
    }
    if (
      plugin.name !== undefined ||
      plugin.transformHead !== undefined ||
      plugin.transformHtml !== undefined ||
      plugin.buildEnd !== undefined ||
      plugin.markdownIt !== undefined ||
      plugin.pageHead !== undefined ||
      plugin.head !== undefined ||
      plugin.clientScripts !== undefined ||
      plugin.publicAssets !== undefined
    ) {
      out.push(plugin)
    }
  }
  return out.length > 0 ? out : undefined
}

/**
 * publicAssets `to` 归一化：去首尾斜杠后逐段校验——非空段、无 `.` / `..` 段、
 * 不含反斜杠（Windows 路径分隔符一律拒绝，产物路径只认正斜杠）。非法值抛错
 * （带插件定位与原始值），绝不静默放行防产物根外路径逃逸。
 */
function normalizePublicAssetTo(to: unknown, source: string): string {
  if (typeof to !== 'string') {
    throw new Error(`${source} 的 publicAssets[].to 必须是字符串子路径（如 'math' / 'vendor/katex'），收到 ${safeDescribe(to)}`)
  }
  const trimmed = to.replace(/^\/+|\/+$/g, '')
  if (
    trimmed === '' ||
    to.includes('\\') ||
    trimmed.split('/').some((seg) => seg === '' || seg === '.' || seg === '..')
  ) {
    throw new Error(
      `${source} 的 publicAssets[].to 必须是相对产物根的子路径（如 'math' / 'vendor/katex'；去首尾斜杠后不得含 .. / . / 空段 / 反斜杠），收到 ${safeDescribe(to)}`,
    )
  }
  return trimmed
}

export interface LoadedConfig {
  /** 归一化配置（`title` 经 normalizeUserConfig 兜底必为字符串）。 */
  config: ResolvedDocsConfig
  /** 配置文件所在目录（contentDir / outDir 的基准）。 */
  configDir: string
  /** 配置文件及其本地 import 依赖文件清单（绝对路径，供 dev 监听配置依赖变更） */
  dependencies?: string[]
}

/**
 * 枚举字段白名单校验（dir / shellLayout / langSwitch / themeSwitch / switchTrigger）：
 * 合法字面量原样收下；undefined / null 视为未配置、按缺省回退（不告警）；
 * 其余非法值回退缺省并记入 violations（同一次归一聚合为一条 console.warn，
 * 注明字段、收到值与合法值清单——把「拼写错误静默失效」升为可见告警，
 * 不崩、不硬错，与 spacing 告警同口径）。
 */
function enumField<K extends string>(
  value: unknown,
  field: string,
  allowed: readonly K[],
  fallback: K | undefined,
  violations: string[],
): K | undefined {
  if (value === undefined || value === null) return fallback
  if (typeof value === 'string' && (allowed as readonly string[]).includes(value)) return value as K
  violations.push(
    `${field} 收到 ${safeDescribe(value)}，已回退 ${fallback === undefined ? '未配置（视为缺省）' : `'${fallback}'`}（合法值：${allowed.join(' / ')}）`,
  )
  return fallback
}

/**
 * blog 配置归一（缺省 undefined = 功能关闭）：白名单字段 + 类型校验，
 * 报错口径与 validateFieldTypes 一致（字段路径 + 期望 / 收到类型），
 * 未提供字段补默认值（dir='posts' / postsPerPage=10 / rss=true / rssLimit=20）。
 */
function normalizeBlog(raw: unknown): NormalizedBlogConfig | undefined {
  if (raw === undefined || raw === null) return undefined
  const received = (value: unknown): string =>
    value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(`配置字段类型错误：字段 blog 期望对象（object），收到 ${received(raw)}`)
  }
  const blog = raw as Record<string, unknown>
  const problems: string[] = []
  const dir = blog.dir === undefined || blog.dir === null ? 'posts' : blog.dir
  if (typeof dir !== 'string' || dir.trim() === '') {
    problems.push(`字段 blog.dir 期望非空字符串（string），收到 ${received(dir)}`)
  }
  const positiveInt = (field: 'postsPerPage' | 'rssLimit', fallback: number): number => {
    const value = blog[field]
    if (value === undefined || value === null) return fallback
    if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
      problems.push(
        `字段 blog.${field} 期望正整数（positive integer），收到 ${received(value)}（值：${String(value).slice(0, 40)}）`,
      )
      return fallback
    }
    return value
  }
  const rss = blog.rss === undefined || blog.rss === null ? true : blog.rss
  if (typeof rss !== 'boolean') {
    problems.push(`字段 blog.rss 期望布尔值（boolean），收到 ${received(rss)}`)
  }
  // 须在抛出检查之前求值（违规收集进 problems），不得延迟到 return 语句里
  const postsPerPage = positiveInt('postsPerPage', 10)
  const rssLimit = positiveInt('rssLimit', 20)
  if (problems.length > 0) {
    throw new Error(`配置字段类型错误：${problems.join('；')}`)
  }
  return {
    dir: (dir as string).trim(),
    postsPerPage,
    rss: rss as boolean,
    rssLimit,
  }
}

/**
 * 顶层字段轻量类型校验（不做全 schema）：仅覆盖「原始值未经归一直接透传、写错
 * 类型会在下游零上下文崩溃或静默反向生效」的最常见字段——字符串（title 等）、
 * 布尔（search）、数组（nav）、字符串或对象（footer）、布尔或对象（llms）。
 * 已有专门归一与回退口径的字段（logo / favicon / host / 枚举类——枚举类见
 * enumField 的告警回退）不在此列，行为保持不变。undefined / null 一律跳过（视为未配置）。
 */
function validateFieldTypes(user: Record<string, unknown>): void {
  const problems: string[] = []
  const received = (value: unknown): string => {
    if (value === null) return 'null'
    if (Array.isArray(value)) return 'array'
    return typeof value
  }
  const describe = (value: unknown): string => {
    const text = safeDescribe(value)
    return text.length > 40 ? `${text.slice(0, 40)}…` : text
  }
  const expect = (field: string, expectation: string, ok: (value: unknown) => boolean): void => {
    const value = user[field]
    if (value === undefined || value === null) return
    if (!ok(value)) {
      problems.push(`字段 ${field} 期望${expectation}，收到 ${received(value)}（值：${describe(value)}）`)
    }
  }
  const plainObject = (value: unknown): boolean =>
    typeof value === 'object' && value !== null && !Array.isArray(value)
  for (const field of ['title', 'description', 'lang', 'contentDir', 'outDir', 'siteUrl', 'author']) {
    expect(field, '字符串（string）', (value) => typeof value === 'string')
  }
  expect('search', '布尔值（boolean）', (value) => typeof value === 'boolean')
  expect('flatHtml', '布尔值（boolean）', (value) => typeof value === 'boolean')
  expect('nav', '数组（array）', (value) => Array.isArray(value))
  expect('footer', '字符串或对象（string | object）', (value) => typeof value === 'string' || plainObject(value))
  expect('llms', '布尔值或对象（boolean | object）', (value) => typeof value === 'boolean' || plainObject(value))
  if (problems.length > 0) {
    throw new Error(`配置字段类型错误：${problems.join('；')}`)
  }
}

/** 校验并补齐配置默认值（纯函数，供配置加载与热重载共用同一校验口径）。
 * 返回类型收窄：`title` 在此兜底（缺省 `'文档站'`），下游链路拿到的 title 必为字符串。 */
export function normalizeUserConfig(raw: unknown): Omit<DocsConfig, 'blog'> & { title: string; blog?: NormalizedBlogConfig } {
  const user = raw as Partial<DocsConfig> | undefined
  if (!user || typeof user !== 'object' || !Array.isArray(user.sidebar)) {
    throw new Error('配置文件需 default 导出对象，且必须包含 sidebar 数组')
  }
  validateFieldTypes(user as Record<string, unknown>)
  if (user.locales !== undefined && (typeof user.locales !== 'object' || Array.isArray(user.locales) || user.locales === null)) {
    throw new Error('locales 必须是对象（key 为 URL 前缀段，`root` 表示默认语言）')
  }
  // 枚举字段告警收集：同一次归一至多输出一条 console.warn（见 enumField）
  const enumViolations: string[] = []
  const config: Omit<DocsConfig, 'blog'> & { title: string; blog?: NormalizedBlogConfig } = {
    title: user.title ?? '文档站',
    description: user.description,
    lang: user.lang ?? 'zh-CN',
    // 只接受 'ltr' / 'rtl' 字面量（配置未经编译期检查时的运行期兜底）；
    // 非法值告警并回退未配置（按 lang 推导方向）
    dir: enumField(user.dir, 'dir', ['ltr', 'rtl'] as const, undefined, enumViolations),
    nav: user.nav,
    sidebar: user.sidebar,
    // 只接受合法字面量；非法值告警并回退默认骨架 'topbar'
    shellLayout: enumField(user.shellLayout, 'shellLayout', ['topbar', 'sidebar-first'] as const, 'topbar', enumViolations),
    // 仅接受 true 显式开启（缺省 / 其他 truthy 一律视为 false）
    sidebarTreeLines: user.sidebarTreeLines === true,
    // 页面边距与栏间距：白名单键 + CSS 长度校验，非法值忽略并告警；全非法 / 未提供为 undefined
    spacing: normalizeSpacing(user.spacing),
    // 顶栏切换控件外观：只接受 'icon'，其余（含缺省）回退 'dropdown'，非法值告警
    langSwitch: enumField(user.langSwitch, 'langSwitch', ['dropdown', 'icon'] as const, 'dropdown', enumViolations),
    themeSwitch: enumField(user.themeSwitch, 'themeSwitch', ['dropdown', 'icon'] as const, 'dropdown', enumViolations),
    // 图标下拉展开触发方式：只接受 'hover'，其余（含缺省）回退 'click'，非法值告警
    switchTrigger: enumField(user.switchTrigger, 'switchTrigger', ['click', 'hover'] as const, 'click', enumViolations),
    footer: user.footer,
    locales: user.locales,
    contentDir: user.contentDir ?? '.',
    outDir: user.outDir ?? 'dist',
    // dev / preview / serve 监听地址：非空字符串（trim 后）才生效，其余视为未配置（沿用默认仅本机）
    host:
      typeof user.host === 'string' && user.host.trim() !== ''
        ? user.host.trim()
        : undefined,
    siteUrl: user.siteUrl ? user.siteUrl.replace(/\/+$/, '') : undefined,
    // 子路径部署前缀：非法值（完整 URL / 相对段 / 反斜杠 / 控制字符）配置早期抛
    // 清晰中文错误；空 / '/' / 非字符串归一为 undefined（根路径，行为不变）
    base: normalizeBase(user.base),
    llms: user.llms,
    author: user.author,
    search: user.search,
    blog: normalizeBlog(user.blog),
    // 扁平 HTML 产物开关：布尔透传（缺省 undefined = 关闭；非布尔已在
    // validateFieldTypes 前置抛错；null 视为未配置），关闭时产物布局与
    // 历史版本一字不变
    flatHtml: user.flatHtml ?? undefined,
    // 仅接受 true 显式开启（缺省 / 其他 truthy 一律视为 false，门禁默认严格）
    allowBarrelImport: user.allowBarrelImport === true,
    favicon: typeof user.favicon === 'string' && user.favicon !== '' ? user.favicon : undefined,
    // 品牌图标：非空字符串（trim 后）保留，空串 / 纯空白 / 非字符串视为未配置
    logo:
      typeof user.logo === 'string' && user.logo.trim() !== ''
        ? user.logo.trim()
        : undefined,
    version: normalizeVersion(user.version),
    ogImage: typeof user.ogImage === 'string' && user.ogImage !== '' ? user.ogImage : undefined,
    // 全局标题模板：false / 字符串（含空字符串 '' 表示不拼站点后缀）收，其它类型视为未配置
    titleTemplate:
      user.titleTemplate === false || typeof user.titleTemplate === 'string'
        ? user.titleTemplate
        : undefined,
    // 全局 head 标签：非数组不设；数组逐项清洗（tag 白名单 + 属性名白名单）
    head: normalizeHeadTags(user.head),
    // 社交链接：数组逐项清洗（text/link 必须非空字符串，icon/label 可选）
    socialLinks: normalizeSocialLinks(user.socialLinks),
    // 编辑此页：pattern 非空字符串才算合法配置，否则整体不设
    editLink: normalizeEditLink(user.editLink),
    // 最后更新：仅 true 显式开启（缺省 / 其他 truthy 一律视为 false）
    lastUpdated: user.lastUpdated === true,
    // 死链检查：true 完全跳过；非空字符串数组为豁免名单；缺省 / false 开启检查
    ignoreDeadLinks: normalizeIgnoreDeadLinks(user.ignoreDeadLinks),
    // markdown 管线扩展：options 布尔清洗，config 函数引用原样保留
    markdown: normalizeMarkdown(user.markdown),
    // 站点插件数组（唯一扩展契约）：白名单浅构造保留函数与数据引用；内容能力
    // 字段（head 清洗 / clientScripts / publicAssets 形态）非法抛错定位，
    // 生命周期钩子字段保持 0.1.0 口径（非函数忽略、空插件跳过）
    plugins: normalizePlugins(user.plugins),
    // 多版本文档：非对象 / items 非法形态静默未启用；item 级非法（dir/href 二选一、
    // prefix 与 locale 冲突或重复）在配置早期抛清晰中文错误。纯数据输出，JSON 去重比较不受影响
    versions: normalizeVersions(
      user.versions,
      user.locales !== undefined && user.locales !== null && !Array.isArray(user.locales)
        ? Object.keys(user.locales)
        : [],
    ),
  }
  if (enumViolations.length > 0) {
    console.warn(`[oaspress] 配置枚举字段值不合法，已按缺省回退：${enumViolations.join('；')}`)
  }
  return config
}

/** 经 Vite 官方 loadConfigFromFile 加载并校验配置（打包本地相对依赖且每次调用重新执行，无 ESM 模块缓存残留）。 */
export async function loadConfig(
  configPath?: string,
  cwd: string = process.cwd(),
  options?: { command?: 'serve' | 'build'; mode?: string },
): Promise<LoadedConfig> {
  // oaspress 故意用 Vite 现行 loader 执行 TS 配置（标准做法，加载正常）——
  // 抑制 Vite「configLoader: 'native' 未来默认」的一次性迁移警告（stderr 纯文本），
  // 不打断 serve --log-format json 的采集体验
  process.env.VITE_CONFIG_NATIVE_IGNORE_WARNING ??= 'true'
  const resolved = path.resolve(cwd, configPath ?? 'oaspress.config.ts')
  if (!existsSync(resolved)) {
    throw new Error(`找不到配置文件：${resolved}（可用 --config 指定）`)
  }
  let raw: unknown
  let dependencies: string[] = [resolved]
  try {
    const result = await loadConfigFromFile(
      { command: options?.command ?? 'serve', mode: options?.mode ?? 'development' },
      resolved,
      cwd,
    )
    raw = result?.config
    if (result?.dependencies?.length) {
      dependencies = [...new Set([resolved, ...result.dependencies.map((d) => path.resolve(d))])]
    }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    // cause 保留原始错误对象（含原始栈）：用户侧排错时 console 展开可见完整链路
    throw new Error(`加载配置失败：${resolved}\n原因：${detail}`, { cause: error })
  }
  // 归一校验失败（缺 sidebar / 字段类型错误等）：带上配置文件绝对路径，
  // --config 多站点场景可直接定位到具体文件
  let config: ResolvedDocsConfig
  try {
    config = normalizeUserConfig(raw)
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    // 同上：cause 保留归一化阶段的原始错误（含栈）
    throw new Error(`配置校验失败：${resolved}\n${detail}`, { cause: error })
  }
  return { config, configDir: path.dirname(resolved), dependencies }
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
