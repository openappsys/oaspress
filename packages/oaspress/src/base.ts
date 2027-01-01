/**
 * 子路径部署（`config.base`）纯函数工具：base 归一、站内 URL 前缀拼装与剥离。
 *
 * 部署模型与常规静态站点一致：`build` 产物平铺在 `outDir` 根（`dist/index.html`、
 * `dist/guide/a/index.html`），由服务器把整个产物目录挂载到子路径下（如 GitHub
 * Pages 默认项目地址 `https://<user>.github.io/<repo>/`）。`base` 只负责：
 * - 生成侧：所有站内 URL（导航 / 侧栏 / pager / SEO / sitemap / 搜索入口等）
 *   统一加前缀（`withBase`）；
 * - 服务侧：dev / preview 把带前缀的请求剥回核心路由（`stripBase`）后再走
 *   原有静态 / 路由逻辑。
 *
 * 内部核心路由（页面 `route`、语言前缀、版本前缀、pager 推导等）**永不带 base**——
 * 本模块只在「最终输出 URL」与「请求路径归位」两个边界使用，保证未配置 `base` 时
 * 行为一字不变（`withBase(undefined, path)` 原样返回）。
 */

/**
 * 归一用户配置的 `base`（`config.ts` 调用）：
 * - 非字符串、trim 后为空串或 `'/'` → `undefined`（根路径部署，不启用）；
 * - 含 `://`（完整 URL）、反斜杠、控制字符，或包含 `.` / `..` 相对段、`?` / `#`
 *   （base 只是站内路径前缀，不接受查询与锚点）→ 抛出清晰中文配置错误；
 * - 其余归一为 `/` 开头、`/` 结尾、内部无重复 `/` 的形式：
 *   `'oaspress'` / `'/oaspress'` / `'/oaspress/'` → `'/oaspress/'`；
 *   `'/docs//v2'` → `'/docs/v2/'`。
 */
export function normalizeBase(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  const trimmed = raw.trim()
  if (trimmed === '' || trimmed === '/') return undefined
  if (trimmed.includes('://')) {
    throw new Error(`base 配置不合法：${describeBaseValue(raw)}——base 只接受站内路径前缀（如 '/oaspress/'），不接受完整 URL；域名部分请配置在 siteUrl`)
  }
  if (trimmed.includes('\\') || /[\u0000-\u001f\u007f]/.test(trimmed)) {
    throw new Error(`base 配置不合法：${describeBaseValue(raw)}——不能包含反斜杠或控制字符`)
  }
  const collapsed = trimmed.replace(/\/+/g, '/')
  const segments = collapsed.replace(/^\/+/, '').replace(/\/+$/, '').split('/')
  if (segments.length === 0 || (segments.length === 1 && segments[0] === '')) return undefined
  for (const segment of segments) {
    if (segment === '.' || segment === '..') {
      throw new Error(`base 配置不合法：${describeBaseValue(raw)}——不允许 '.' / '..' 相对路径段（子路径前缀必须是固定的站内绝对路径）`)
    }
    if (segment.includes('?') || segment.includes('#')) {
      throw new Error(`base 配置不合法：${describeBaseValue(raw)}——不能包含 '?' 或 '#'（base 只是路径前缀）`)
    }
  }
  return `/${segments.join('/')}/`
}

/** 告警 / 报错文本里安全描述 base 原始值（转义换行防伪造日志行）。 */
function describeBaseValue(raw: string): string {
  return `'${raw.replace(/[\r\n]+/g, ' ')}'`
}

/**
 * base 的无尾斜杠形态：未启用返回 `''`；`'/oaspress/'` 返回 `'/oaspress'`。
 * 用于请求路径精确匹配（`/oaspress` → 302 到 `/oaspress/`）与前缀判断。
 */
export function baseNoSlash(base: string | undefined): string {
  if (base === undefined || base === '' || base === '/') return ''
  return base.endsWith('/') ? base.slice(0, -1) : base
}

/**
 * 路由路径段百分号编码（canonical / og:url / hreflang / sitemap / RSS / JSON-LD
 * 等**绝对 URL 出口**用）：内部路由键一律原文（解码形态）存储，输出绝对 URL
 * 时按段 encodeURIComponent（空格 / Unicode 等 → RFC 3986 合规；`/` 结构与
 * `-` `_` `.` `~` 保留）。站内 href 在生成处已编码（如 tag 链接），与此同源。
 */
export function encodeRoutePath(route: string): string {
  if (route === '/' || route === '') return route
  return route
    .split('/')
    .map((segment) => (segment === '' ? '' : encodeURIComponent(segment)))
    .join('/')
}

/**
 * 给站内 URL 统一套 base 前缀（输出侧唯一入口）：
 * - `base` 未配置 → 原样返回 `path`（未配 base 行为 100% 不变）；
 * - 外链 `http(s)://`、`mailto:`、`tel:`、其他 `scheme:`、协议相对 `//`、
 *   `#hash` 锚点、空串 → 原样返回；
 * - 站内路径（`/` 开头或相对段）拼上 base 前缀：`withBase('/oaspress/', '/')`
 *   → `'/oaspress/'`，`withBase('/oaspress/', '/guide/a')` → `'/oaspress/guide/a'`；
 * - 幂等：`path` 已经以该 base 开头（`/oaspress` 本身或 `/oaspress/...`）时不重复加，
 *   防调用方重复拼前缀产生 `/oaspress/oaspress/...`。
 */
export function withBase(base: string | undefined, path: string): string {
  if (base === undefined || base === '' || base === '/') return path
  if (path === '') return path
  if (
    path.startsWith('#') ||
    path.startsWith('//') ||
    /^(https?|mailto|tel):/i.test(path) ||
    /^[a-z][a-z0-9+.-]*:/i.test(path)
  ) {
    return path
  }
  const noSlash = baseNoSlash(base)
  // 幂等：已是 base 本身或 base 下的路径
  if (path === noSlash || path.startsWith(base)) return path
  const absolute = path.startsWith('/') ? path : `/${path}`
  if (absolute === '/') return base
  return base + absolute.slice(1)
}

/**
 * 把带 base 前缀的请求路径剥回核心路由（服务侧唯一入口）：
 * - `base` 未配置 → 原样返回 `pathname`；
 * - `pathname` 等于无尾斜杠 base 本身（`/oaspress`）或 base 带尾斜杠形态
 *   （`/oaspress/`）→ 返回 `'/'`；
 * - 以 base（带尾斜杠）开头 → 剥掉前缀返回 `'/' + rest`；
 * - 不属于本 base 的路径（如 `/oaspress-other/x`）原样返回，由调用方决定放行 /
 *   重定向 / 404，绝不误剥形似前缀。
 */
export function stripBase(base: string | undefined, pathname: string): string {
  if (base === undefined || base === '' || base === '/') return pathname
  const noSlash = baseNoSlash(base)
  if (pathname === noSlash || pathname === base) return '/'
  if (pathname.startsWith(base)) return `/${pathname.slice(base.length)}`
  return pathname
}
