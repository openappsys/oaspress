/**
 * 多版本文档核心：版本配置归一与校验、本地版本目录解析、版本文件 ↔ 路由映射、
 * 版本配置视图（侧栏套版本前缀）与版本切换下拉菜单项计算。
 *
 * 路由命名空间规则（版本前缀放在语言前缀**之后**）：
 * - 当前版本：root 语言 `/guide/a`、非 root 语言 `/en/guide/a`（不变）；
 * - 本地历史版本（prefix = 'v0.1'）：root 语言 `/v0.1`、`/v0.1/guide/a`；
 *   非 root 语言 `/en/v0.1`、`/en/v0.1/guide/a`（版本目录含 `en/` 子目录时）。
 *
 * 该结构与多语言天然正交：`localeForRoute` 只看路由首段是否是 locale 目录键——
 * `/v0.1/...` 首段不是 → root locale；`/en/v0.1/...` 首段是 → en locale。
 * 布局层 relPrefix / canonical / og:url 按真实路由计算，天然正确。
 *
 * 主内容扫描排除：本地版本目录子树（无论在 contentDir 外还是嵌套在其中）都从
 * 主内容扫描结果中剔除，历史版本页只按 `/<prefix>/...` 路由构建一次，防重复收录。
 */

import path from 'node:path'
import { resolveLocales, localeForRoute, stripLocalePrefix } from './i18n.js'
import { routeFromPath } from './ssg.js'
import type { DocsConfig, SidebarGroup, VersionItem, VersionsConfig } from './types.js'

/** 版本 prefix 白名单：字母或数字开头，仅字母 / 数字 / 点 / 下划线 / 连字符。 */
const VERSION_PREFIX_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/

/** 外链版本地址白名单：http(s) 开头或以 / 开头的站内路径。 */
function isValidExternalHref(href: string): boolean {
  return /^https?:\/\//i.test(href) || href.startsWith('/')
}

/** 非空字符串（trim 后）守卫。 */
function nonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value : undefined
}

/**
 * versions 配置归一与严格校验（纯数据输出，JSON 可序列化）：
 * - `raw` 非对象 / `items` 不是数组 / 数组为空 → 返回 `undefined`（未启用，
 *   静默保持无多版本行为）；
 * - 每个 item：须为普通对象且 `label` 非空字符串；`dir` 与 `href` **二选一**
 *   （同时提供或都没有 → 抛出清晰中文错误，含 `versions.items[i]` 定位）；
 *   有非空 `href`（http(s) 或 / 开头）时为外链版本（忽略 `prefix`）；
 *   否则必须有合法 `prefix` 与非空 `dir`；
 * - 本地 `prefix` 不得与任何 locale key（含 `root`）冲突、本地版本之间不重复、
 *   外链地址不重复 → 冲突 / 非法时抛出清晰中文 `Error`（配置早期报错不静默）。
 *
 * `localeKeys`：站点 locales 配置的 key 集合（调用方从原始配置提取）。
 */
export function normalizeVersions(raw: unknown, localeKeys: readonly string[]): VersionsConfig | undefined {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const record = raw as { currentLabel?: unknown; items?: unknown }
  if (!Array.isArray(record.items) || record.items.length === 0) return undefined

  const conflictKeys = new Set<string>(['root', ...localeKeys])
  const seenPrefixes = new Set<string>()
  const seenHrefs = new Set<string>()
  const items: VersionItem[] = []

  for (let i = 0; i < record.items.length; i++) {
    const entry = record.items[i]
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new Error(`versions.items[${i}] 必须是对象（含 label 与 dir/href）`)
    }
    const source = entry as Record<string, unknown>
    const label = nonEmptyString(source.label)
    if (label === undefined) {
      throw new Error(`versions.items[${i}] 的 label 必须是非空字符串`)
    }
    const dir = nonEmptyString(source.dir)
    const href = nonEmptyString(source.href)
    if (dir !== undefined && href !== undefined) {
      throw new Error(`versions.items[${i}]（${label}）必须二选一提供 dir 或 href（同时提供无法判定该版本是本地构建还是外链）`)
    }
    const item: VersionItem = { label }
    const sidebar = source.sidebar
    if (sidebar !== undefined && sidebar !== null) {
      if (!Array.isArray(sidebar)) {
        throw new Error(`versions.items[${i}]（${label}）的 sidebar 必须是数组（SidebarGroup[]）`)
      }
      item.sidebar = sidebar as SidebarGroup[]
    }
    if (href !== undefined) {
      if (!isValidExternalHref(href)) {
        throw new Error(`versions.items[${i}]（${label}）的 href 必须以 http:// / https:// 开头或以 / 开头：收到「${href}」`)
      }
      if (seenHrefs.has(href)) {
        throw new Error(`versions.items[${i}]（${label}）的 href 与其他外链版本重复：${href}`)
      }
      seenHrefs.add(href)
      item.href = href
      items.push(item)
      continue
    }
    if (dir === undefined) {
      throw new Error(`versions.items[${i}] 必须二选一提供 dir 或 href`)
    }
    const prefix = nonEmptyString(source.prefix)
    if (prefix === undefined || !VERSION_PREFIX_RE.test(prefix)) {
      throw new Error(
        `versions.items[${i}]（${label}）的 prefix 必须是 URL 安全段（字母或数字开头，仅字母/数字/点/下划线/连字符，如 'v0.1'）：收到「${prefix ?? ''}」`,
      )
    }
    if (conflictKeys.has(prefix)) {
      throw new Error(`versions.items[${i}]（${label}）的 prefix「${prefix}」与语言前缀（locales key）冲突，请换一个前缀段`)
    }
    if (seenPrefixes.has(prefix)) {
      throw new Error(`versions.items[${i}]（${label}）的 prefix「${prefix}」与其他本地版本重复`)
    }
    seenPrefixes.add(prefix)
    item.prefix = prefix
    item.dir = dir
    items.push(item)
  }

  const currentLabel = nonEmptyString(record.currentLabel)
  const result: VersionsConfig = { items }
  if (currentLabel !== undefined) result.currentLabel = currentLabel
  return result
}

/** 解析完成的本地版本项（prefix 与目录绝对路径已定）。 */
export interface LocalVersion {
  item: VersionItem
  /** URL 前缀段（不含斜杠）。 */
  prefix: string
  /** 版本内容目录绝对路径（相对 configDir 解析）。 */
  dirAbs: string
}

/**
 * 把启用的本地版本项解析为 `{ item, prefix, dirAbs }` 数组（外链项不在其中）。
 * 未配置 versions 或全部为外链时返回空数组。
 */
export function resolveLocalVersions(config: DocsConfig, configDir: string): LocalVersion[] {
  const versions = config.versions
  if (!versions || versions.items.length === 0) return []
  const out: LocalVersion[] = []
  for (const item of versions.items) {
    if (item.prefix === undefined || item.dir === undefined) continue
    out.push({ item, prefix: item.prefix, dirAbs: path.resolve(configDir, item.dir) })
  }
  return out
}

/** file 是否落在 dirAbs 目录子树内（防路径逃逸：relative 不以 '..' 开头且非绝对）。 */
export function isInsideDir(file: string, dirAbs: string): boolean {
  const rel = path.relative(dirAbs, file)
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel)
}

/**
 * 主内容扫描结果过滤：剔除全部本地版本目录子树内的文件。
 * `ssg.ts` / `dev.ts` 的主内容扫描调用点都必须先过本过滤，再走主站页面构建——
 * 否则把历史版本目录扫成 `/versions/...` 之类的重复页面。
 */
export function filterMainContentFiles(files: string[], config: DocsConfig, configDir: string): string[] {
  const locals = resolveLocalVersions(config, configDir)
  if (locals.length === 0) return files
  return files.filter((file) => locals.every((v) => !isInsideDir(file, v.dirAbs)))
}

/**
 * 版本目录内文件 → 完整路由（语言前缀 + 版本前缀 + 版本内路径）：
 * - 版本内相对路由首段是 locale 目录键（如 `/en/guide/a`）→ 语言在前：
 *   `/en/v0-1/guide/a`；
 * - 否则 root 语言：`/guide/a` → `/v0-1/guide/a`、`/` → `/v0-1`。
 */
export function versionFileRoute(
  localeDirKeys: readonly string[],
  prefix: string,
  versionDirAbs: string,
  file: string,
): string {
  const relRoute = routeFromPath(versionDirAbs, file)
  const segs = relRoute.split('/').filter(Boolean)
  if (segs.length > 0 && localeDirKeys.includes(segs[0]!)) {
    const inner = segs.length === 1 ? '' : `/${segs.slice(1).join('/')}`
    return `/${segs[0]}/${prefix}${inner}`
  }
  return `/${prefix}${relRoute === '/' ? '' : relRoute}`
}

/** resolveVersionRoute 的命中结果：版本项与版本目录内的相对文件路由。 */
export interface VersionRouteHit {
  item: VersionItem
  prefix: string
  dirAbs: string
  /** 版本目录内的相对文件路由（如 `/guide/a`、`/en`），交给 resolveRouteFile 解析实际文件。 */
  fileRoute: string
}

/**
 * 请求路径 → 本地版本路由解析（dev 用）：pathname 匹配
 * `^/{localeSeg?}/{prefix}(/.*)?$`（localeSeg 是 locale 目录键、prefix 是本地
 * 版本 prefix）时返回版本信息与版本目录内的相对文件路由；否则返回 null
 * （调用方走原 contentDir 主逻辑）。
 */
export function resolveVersionRoute(
  config: DocsConfig,
  configDir: string,
  pathname: string,
): VersionRouteHit | null {
  const locals = resolveLocalVersions(config, configDir)
  if (locals.length === 0) return null
  const { localeDirKeys } = resolveLocales(config)
  const clean = pathname.replace(/\.html?$/, '').replace(/\/+$/, '') || '/'
  const segs = clean.split('/').filter(Boolean)
  // 语言段 + 版本前缀（如 /en/v0-1/guide/a）
  if (segs.length >= 2 && localeDirKeys.includes(segs[0]!)) {
    const hit = locals.find((v) => v.prefix === segs[1])
    if (hit) {
      const rest = segs.slice(2)
      const inner = rest.length === 0 ? '' : `/${rest.join('/')}`
      return { item: hit.item, prefix: hit.prefix, dirAbs: hit.dirAbs, fileRoute: `/${segs[0]}${inner}` }
    }
  }
  // 首段即版本前缀（如 /v0-1、/v0-1/guide/a）
  const hit = locals.find((v) => v.prefix === segs[0])
  if (hit) {
    const rest = segs.slice(1)
    return {
      item: hit.item,
      prefix: hit.prefix,
      dirAbs: hit.dirAbs,
      fileRoute: rest.length === 0 ? '/' : `/${rest.join('/')}`,
    }
  }
  return null
}

/**
 * 站内链接套版本前缀（与 localeLink 相同的跳过规则）：外链 http(s) / 协议相对 //
 * / mailto: / tel: / 锚点 # 原样；站内链接规范化为 `/{prefix}/x`（`/` →
 * `/{prefix}`；已以 `/{prefix}` 开头不重复加）。此后布局层 localeLink 只再加
 * 语言前缀，两种前缀正交组合。
 */
export function versionInnerLink(prefix: string, link: string): string {
  if (link === '') return link
  if (
    link.startsWith('#') ||
    link.startsWith('//') ||
    /^(https?|mailto|tel):/i.test(link)
  ) {
    return link
  }
  const absolute = link.startsWith('/') ? link : `/${link}`
  if (absolute === '/') return `/${prefix}`
  if (absolute === `/${prefix}` || absolute.startsWith(`/${prefix}/`)) return absolute
  return `/${prefix}${absolute}`
}

/**
 * 版本配置视图：以该版本生效侧栏（`item.sidebar ?? config.sidebar`，站内链接
 * 套版本前缀）替换顶层 `sidebar`，并剥离各 locale 的 sidebar 覆写——布局层
 * `effectiveSidebar(locale, versionConfig)` 会再对链接加语言前缀，正好得到
 * root 下 `/{prefix}/x`、en 下 `/en/{prefix}/x` 的完整链接（复用现有管线）。
 * 顶栏 `nav` / `footer` 保持原样指向主站页面（用户随时可回主站）。
 * 仅本地版本可调用（外链版本不在本地构建路由）；`item.prefix` 缺失返回 null。
 * 入参收窄为含 title 的归一化配置（title 随展开原样保留，返回类型同步收窄）。
 */
export function buildVersionConfigView(
  config: DocsConfig & { title: string },
  item: VersionItem,
): (DocsConfig & { title: string }) | null {
  const prefix = item.prefix
  if (prefix === undefined) return null
  const base: SidebarGroup[] = item.sidebar ?? config.sidebar
  const strippedLocales =
    config.locales === undefined
      ? undefined
      : Object.fromEntries(
          Object.entries(config.locales).map(([key, option]) => [key, { ...option, sidebar: undefined }]),
        )
  return {
    ...config,
    sidebar: base.map((group) => ({
      text: group.text,
      ...(group.icon !== undefined ? { icon: group.icon } : {}),
      items: group.items.map((child) => ({
        text: child.text,
        link: versionInnerLink(prefix, child.link),
        ...(child.icon !== undefined ? { icon: child.icon } : {}),
      })),
    })),
    locales: strippedLocales,
  }
}

/** 版本切换下拉菜单项（label + 目标跳转 URL）。 */
export interface VersionMenuEntry {
  label: string
  /** 目标跳转地址：站内路由（/ 开头，真实存在于已构建路由集合）或外链 URL。 */
  value: string
}

/**
 * 当前主版本显示名的解析链：`versions.currentLabel` → `config.version` 的
 * text（string 或 `{ text }`）→ `'latest'`。
 */
export function resolveCurrentVersionLabel(config: DocsConfig): string {
  const versions = config.versions
  if (versions?.currentLabel !== undefined && versions.currentLabel !== '') return versions.currentLabel
  if (typeof config.version === 'string' && config.version !== '') return config.version
  if (config.version && typeof config.version === 'object' && config.version.text !== '') {
    return config.version.text
  }
  return 'latest'
}

/**
 * 从 allRoutes 过滤出属于某本地版本命名空间的全部路由（内部纯 helper）：
 * 每条路由剥离语言前缀段（首段是 locale 目录键时）后，首段 === prefix 即命中。
 * 返回顺序：root 语言版本路由在前、各语言版本路由在后，各自按字典序排列——
 * 优先把用户缺省语言（root）的真实路由作为末级回退目标，且整体确定可复现。
 */
function routesForLocalVersion(
  allRoutes: ReadonlySet<string>,
  prefix: string,
  localeDirKeys: readonly string[],
): string[] {
  const rootRoutes: string[] = []
  const localized: string[] = []
  for (const route of allRoutes) {
    const segs = route.split('/').filter(Boolean)
    if (segs.length === 0) continue
    if (localeDirKeys.includes(segs[0]!)) {
      if (segs.length > 1 && segs[1] === prefix) localized.push(route)
    } else if (segs[0] === prefix) {
      rootRoutes.push(route)
    }
  }
  return [...rootRoutes.sort(), ...localized.sort()]
}

/**
 * 版本切换下拉菜单项计算（纯函数，build 与 dev 共用同一口径）：
 * - 菜单第 0 项固定为当前主版本，其后按 `versions.items` 顺序（外链项 value =
 *   item.href，kind 由渲染层标为 action）；
 * - 先从当前路由剥离语言前缀再剥离版本前缀得到核心内页路由 coreRoute；
 *   当前路由属于某本地版本空间时，该版本菜单项勾选（宿主 value = 其目标值）；
 * - 每个站内菜单项目的 URL 按回退链取**真实存在的路由**（零死链——每一级都必须
 *   通过 `allRoutes.has` 校验，否则继续降级）：
 *   本地版本项 ① 同语言对应页 → ② 同语言版本首页 → ③ root 语言版本首页
 *   `/{prefix}` → ④ 该版本真实存在的第一个路由（`routesForLocalVersion` 排序
 *   后首项，root 语言优先）→ ⑤ 该版本一个页面路由都没有（空版本目录）时跳过
 *   该项不生成菜单项（绝不塞死链进菜单 JSON）；
 *   当前主版本项 ① 同语言对应页 → ② 同语言首页 → ③ 站点根 `/` → ④ 全部路由中
 *   不属于任何本地版本命名空间的第一个已排序路由（主版本页面；全空才回落
 *   排序后 `allRoutes` 首个元素；`allRoutes` 为空才用 `'/'`）。
 *
 * 保证：只要 `allRoutes` 非空，每个非外链菜单项 `value` 都满足 `allRoutes.has(value)`。
 * `allRoutes`：全部已构建页面路由集合（主站 + 全部本地版本页的完整路由）。
 */
export function computeVersionSwitchLinks(
  config: DocsConfig,
  currentRoute: string,
  allRoutes: ReadonlySet<string>,
): VersionMenuEntry[] {
  const versions = config.versions
  if (!versions || versions.items.length === 0) return []
  const { locales, localeDirKeys } = resolveLocales(config)
  const locale = localeForRoute(locales, currentRoute)
  const localePrefix = locale.prefix
  const inner = stripLocalePrefix(locale, currentRoute)

  // 当前归属版本判定：语言内路径首段命中某本地版本 prefix → 剥离得核心路由
  let coreRoute = inner
  for (const item of versions.items) {
    if (item.prefix === undefined) continue
    const withSlash = `/${item.prefix}`
    if (inner === withSlash || inner.startsWith(withSlash + '/')) {
      coreRoute = inner === withSlash ? '/' : inner.slice(withSlash.length)
      break
    }
  }
  const suffix = coreRoute === '/' ? '' : coreRoute

  // 菜单第 0 项：当前主版本回退链（见上方 JSDoc ①②③④，全部真实路由）
  let mainTarget = `${localePrefix}${suffix}`
  if (!allRoutes.has(mainTarget)) mainTarget = localePrefix === '' ? '/' : localePrefix
  if (!allRoutes.has(mainTarget)) mainTarget = '/'
  if (!allRoutes.has(mainTarget)) {
    // ④ 不属于任何本地版本命名空间的第一个已排序路由（主版本页面）
    const localPrefixes = localVersionPrefixes(config)
    const sorted = [...allRoutes].sort()
    const mainRoute = sorted.find((route) => {
      const segs = route.split('/').filter(Boolean)
      const innerSegs = segs.length > 0 && localeDirKeys.includes(segs[0]!) ? segs.slice(1) : segs
      return !localPrefixes.includes(innerSegs[0] ?? '')
    })
    mainTarget = mainRoute ?? sorted[0] ?? '/'
  }
  const entries: VersionMenuEntry[] = [{ label: resolveCurrentVersionLabel(config), value: mainTarget }]

  for (const item of versions.items) {
    if (item.href !== undefined) {
      entries.push({ label: item.label, value: item.href })
      continue
    }
    const prefix = item.prefix!
    // 回退链：同语言对应页 → 同语言版本首页 → root 语言版本首页 → 该版本真实
    // 存在的第一个路由；空版本目录（一个页面路由都没有）→ 跳过该项不生成死链
    let target = `${localePrefix}/${prefix}${suffix}`
    if (!allRoutes.has(target)) target = `${localePrefix}/${prefix}`
    if (!allRoutes.has(target)) target = `/${prefix}`
    if (!allRoutes.has(target)) {
      const versionRoutes = routesForLocalVersion(allRoutes, prefix, localeDirKeys)
      if (versionRoutes.length === 0) continue
      target = versionRoutes[0]!
    }
    entries.push({ label: item.label, value: target })
  }
  return entries
}

/**
 * 本地版本 prefix 成员清单（供客户端判断当前路径所属版本前缀用；与菜单下标
 * 无一一对应关系，客户端须按目标 URL 命名空间匹配）。
 */
export function localVersionPrefixes(config: DocsConfig): string[] {
  return (config.versions?.items ?? [])
    .filter((item) => item.prefix !== undefined)
    .map((item) => item.prefix!)
}

/**
 * 检测本地版本 prefix 与主内容顶层路由段同名冲突（纯函数，build 与 dev 启动共用）：
 * 主内容页面的顶层路径段（语言目录下的首段，如 `/en/v1/x` 的 `v1`）与任一本地
 * 版本 prefix 相同 → 版本页与主内容页会写同一 dist 路径（build 静默互相覆盖、
 * dev 互抢路由）。返回冲突 prefix 的排序清单（去重），无冲突返回空数组。
 */
export function findMainVersionRouteConflicts(
  mainFiles: readonly string[],
  contentDir: string,
  config: DocsConfig,
): string[] {
  const localPrefixes = new Set(localVersionPrefixes(config))
  if (localPrefixes.size === 0) return []
  const { localeDirKeys } = resolveLocales(config)
  const conflicts = new Set<string>()
  for (const file of mainFiles) {
    const route = routeFromPath(contentDir, file, localeDirKeys)
    const segs = route.split('/').filter(Boolean)
    if (segs.length === 0) continue
    const candidate = localeDirKeys.includes(segs[0]!)
      ? segs.length > 1
        ? segs[1]
        : undefined
      : segs[0]
    if (candidate !== undefined && localPrefixes.has(candidate)) conflicts.add(candidate)
  }
  return [...conflicts].sort()
}
