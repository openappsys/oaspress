/**
 * 构建期内部死链检查（纯 Node 同步扫描渲染产物，无浏览器依赖，毫秒级）：
 * 收集 `outDir` 全部 `.html`（跳过 `pagefind/` 与 `.vite/`），提取剥离
 * `<script>` / `<style>` / HTML 注释后的 `<a href>`，逐条校验：
 * - 目标页面路由（含 404 页对应路由 `/404`，否则 skip link 会被误报）与页内
 *   `#锚点`（支持 URL 编码锚点）；
 * - 相对路径 `./b` / `../c` 与根绝对路径 `/xxx` 按 WHATWG `URL` 浏览器语义解析；
 * - 静态文件（public 拷贝、`.md` 镜像等）与路由 HTML 别名（`/x/index`、
 *   `/x.html`）不误报；
 * - 外链与任何 `scheme:` 协议链接、协议相对 `//` 链接、空 `href` 跳过；
 * - 子路径部署（`base`）：以 base 开头的链接先剥前缀再校验；不带 base 前缀的
 *   站内根绝对链接（`/xxx`）在子路径挂载下会指向域名根，报死链提示补 base 前缀
 *   （确需指向域名根部的链接可用 `ignoreDeadLinks` 显式豁免）；
 * - `ignoreDeadLinks`：`true` 完全跳过；字符串数组按「精确相等 + 尾部 `*` 前缀
 *   匹配」对完整 href 或路径部分豁免；
 * - 未加引号的裸值 href（`<a href=/foo>`）与引号形态同一套校验链，不漏检；
 * - Windows（大小写不敏感卷）：磁盘命中但路径大小写与产物不一致的链接补报
 *   （大小写敏感部署平台将 404）；非 Windows 保持精确匹配语义。
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { baseNoSlash, stripBase } from './base.js'

/** 单条死链问题：from = 源页路由；href = 解码后的链接原文；kind = 失效类型。 */
export interface DeadLinkIssue {
  from: string
  href: string
  kind: 'route' | 'file' | 'anchor'
  target?: string
  reason: string
}

export interface DeadLinksCheckResult {
  issues: DeadLinkIssue[]
  checkedLinks: number
  checkedPages: number
}

/** 安全 decodeURIComponent（畸形编码回落原串）。 */
function safeDecode(input: string): string {
  try {
    return decodeURIComponent(input)
  } catch {
    return input
  }
}

/** 规范路由键：安全解码 + 去末尾多余斜杠（根 `/` 保留）。 */
function normRoute(route: string): string {
  const decoded = safeDecode(route)
  if (decoded === '/' || decoded === '') return '/'
  const stripped = decoded.replace(/\/+$/, '')
  return stripped === '' ? '/' : stripped
}

/** 最小 HTML 实体解码（href 与锚点比较用）。 */
function decodeEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
}

/** 递归收集目录内全部 .html 文件（跳过 pagefind / .vite 目录）。 */
function collectHtmlFiles(dir: string, out: string[]): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (entry.name === 'pagefind' || entry.name === '.vite') continue
      collectHtmlFiles(path.join(dir, entry.name), out)
    } else if (entry.isFile() && entry.name.endsWith('.html')) {
      out.push(path.join(dir, entry.name))
    }
  }
}

/** 产物文件绝对路径 → 规范路由（index.html 归目录路由、其它 .html 去后缀；统一前导 /）。 */
function routeFromHtmlFile(file: string, outDir: string): string {
  const rel = path.relative(outDir, file).replace(/\\/g, '/')
  if (rel === 'index.html') return '/'
  if (rel.endsWith('/index.html')) return `/${rel.slice(0, -'/index.html'.length)}`
  return `/${rel.slice(0, -'.html'.length)}`
}

/** 剥离 script / style / 注释（这些区块内的链接文本不参与扫描）。 */
function stripNonTextBlocks(html: string): string {
  return html
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[\s\S]*?<\/style>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
}

/** 从剥离后的 HTML 收集全部 id 值（解码实体）。 */
function collectIds(html: string): Set<string> {
  const ids = new Set<string>()
  for (const match of html.matchAll(/\bid\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    ids.add(decodeEntities(match[1] ?? match[2] ?? ''))
  }
  return ids
}

/** 是否应跳过该链接（外链 / 协议链接 / 协议相对 / 空）。 */
function isSkippableHref(href: string): boolean {
  if (href === '') return true
  if (/^[a-z][a-z0-9+.-]*:/i.test(href)) return true
  if (href.startsWith('//')) return true
  return false
}

/** 豁免匹配：模式尾部 `*` → 前缀匹配，否则精确相等；href 或路径部分任一命中即豁免。 */
function isIgnoredHref(href: string, pathPart: string, patterns: string[]): boolean {
  for (const pattern of patterns) {
    if (pattern === '') continue
    if (pattern.endsWith('*')) {
      const prefix = pattern.slice(0, -1)
      if (href.startsWith(prefix) || pathPart.startsWith(prefix)) return true
    } else if (pattern === href || pattern === pathPart) {
      return true
    }
  }
  return false
}

/** 链接拆分：hash（不含 #）→ 余下部分去 query → pathPart。 */
function splitHref(href: string): { hash: string; pathPart: string } {
  const hashIndex = href.indexOf('#')
  const hash = hashIndex >= 0 ? href.slice(hashIndex + 1) : ''
  const withoutHash = hashIndex >= 0 ? href.slice(0, hashIndex) : href
  const queryIndex = withoutHash.indexOf('?')
  const pathPart = queryIndex >= 0 ? withoutHash.slice(0, queryIndex) : withoutHash
  return { hash, pathPart }
}

/** 目标路由精确查表（`/x/index.html`、静态 `.html` 直链等文件级路径由下方磁盘存在性检查覆盖，与 preview 一致）。 */
function lookupRouteIds(targetPath: string, routeTable: Map<string, Set<string>>): Set<string> | undefined {
  return routeTable.get(normRoute(targetPath))
}

/** 目标 pathname → outDir 内绝对路径；逃逸（越出 outDir）返回 null。 */
function resolveTargetInside(outDir: string, targetPath: string): string | null {
  const decoded = safeDecode(targetPath)
  const fileAbs = path.resolve(outDir, `.${decoded.startsWith('/') ? decoded : '/' + decoded}`)
  const relCheck = path.relative(outDir, fileAbs)
  if (relCheck === '' || relCheck.startsWith('..') || path.isAbsolute(relCheck)) return null
  return fileAbs
}

/**
 * Windows 大小写精确复核：NTFS（Windows）等大小写不敏感卷上 `statSync` 会跨大小写命中
 * （链接 `/Guide/X` 命中产物 `guide/x`），构建机不报、部署到大小写敏感平台即 404。
 * 逐段用父目录列表比对精确文件名（目录集合按次缓存，扫描全程毫秒级不受影响）；
 * 仅 Windows 平台调用（非 Windows 保持 statSync 的精确匹配语义）。
 * 目录列表读取失败时保守放行（返回 true，不误报）。
 */
function exactCaseTargetExists(
  outDir: string,
  targetPath: string,
  dirCache: Map<string, Set<string>>,
): boolean {
  const fileAbs = resolveTargetInside(outDir, targetPath)
  if (fileAbs === null) return false
  const segs = path.relative(outDir, fileAbs).split(path.sep)
  let dir = outDir
  for (let i = 0; i < segs.length; i++) {
    const seg = segs[i]!
    let names = dirCache.get(dir)
    if (names === undefined) {
      try {
        names = new Set(readdirSync(dir))
      } catch {
        return true
      }
      dirCache.set(dir, names)
    }
    if (!names.has(seg)) return false
    if (i < segs.length - 1) dir = path.join(dir, seg)
  }
  return true
}

/** 与 preview / 常规静态服务器同口径的磁盘存在判定（解码中文文件名；目录落 index.html；防路径逃逸）。 */
function staticTargetExists(outDir: string, targetPath: string): boolean {
  const fileAbs = resolveTargetInside(outDir, targetPath)
  if (fileAbs === null) return false
  try {
    const st = statSync(fileAbs, { throwIfNoEntry: false })
    if (!st) return false
    if (st.isFile()) return true
    if (st.isDirectory()) return statSync(path.join(fileAbs, 'index.html'), { throwIfNoEntry: false })?.isFile() === true
    return false
  } catch {
    return false
  }
}

/**
 * 扫描构建产物中的内部死链（同步、毫秒级）。
 * 返回 issues 与扫描计数；`ignoreDeadLinks === true` 直接早退（计数为 0）。
 * `base`：子路径部署前缀（可选）——链接路径先按 base 解析（以 base 开头的链接
 * 剥掉前缀后查路由表与 outDir 文件，不带前缀的链接按原样查），保证带前缀的
 * 站内链接不误报、产物平铺模型下两类写法都能对上真实产物。
 */
export function collectDeadLinks(options: {
  outDir: string
  ignoreDeadLinks?: boolean | string[]
  base?: string
}): DeadLinksCheckResult {
  const { outDir, ignoreDeadLinks, base } = options
  if (ignoreDeadLinks === true) {
    return { issues: [], checkedLinks: 0, checkedPages: 0 }
  }
  const patterns = Array.isArray(ignoreDeadLinks)
    ? ignoreDeadLinks.filter((item) => typeof item === 'string' && item !== '')
    : []

  const resolvedOutDir = path.resolve(outDir)
  if (!existsSync(resolvedOutDir)) {
    return { issues: [], checkedLinks: 0, checkedPages: 0 }
  }

  // ── 收集页面：路由 → 页内 id 集合 ──
  const htmlFiles: string[] = []
  collectHtmlFiles(resolvedOutDir, htmlFiles)
  const routeTable = new Map<string, Set<string>>()
  for (const file of htmlFiles) {
    const route = normRoute(routeFromHtmlFile(file, resolvedOutDir))
    const html = readFileSync(file, 'utf8')
    const ids = collectIds(stripNonTextBlocks(html))
    const existing = routeTable.get(route)
    if (existing !== undefined) {
      for (const id of ids) existing.add(id)
    } else {
      routeTable.set(route, ids)
    }
  }

  // ── 逐页扫描链接 ──
  const issues: DeadLinkIssue[] = []
  let checkedLinks = 0
  // 裸值 href（`<a href=/foo>`，无引号）与引号形态同一套校验链——markdown
  // `html:true` 直写原生 HTML 即可产出此形态，漏检等于静默放行上线死链。
  // 开标签前缀引号感知：'…' / "…" 包住的整段值里的 `>` 不截断（title 含 `>`
  // 的 `<a>` 的 href 不再漏检）；前缀非贪婪保持「首个 href 生效」语义；
  // 分支首字符互斥（裸字符不含引号反斜杠、引号分支吃成对引号与 `\` 转义对），
  // 回退线性不爆炸
  const hrefRe =
    /<a\b(?:[^"'>\\]|'(?:\\[\s\S]|[^'\\])*'|"(?:\\[\s\S]|[^"\\])*")*?\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi
  // Windows 大小写精确复核的目录列表缓存（仅 win32 使用；一次扫描内逐目录只列一次）
  const caseDirCache = new Map<string, Set<string>>()
  for (const file of htmlFiles) {
    const from = normRoute(routeFromHtmlFile(file, resolvedOutDir))
    const html = stripNonTextBlocks(readFileSync(file, 'utf8'))
    for (const match of html.matchAll(hrefRe)) {
      const rawHref = decodeEntities(match[1] ?? match[2] ?? match[3] ?? '').trim()
      checkedLinks++
      if (isSkippableHref(rawHref)) continue
      const { hash, pathPart } = splitHref(rawHref)
      if (patterns.length > 0 && isIgnoredHref(rawHref, pathPart, patterns)) continue

      // 子路径部署下，不带 base 前缀的站内根绝对 <a href="/..."> 在浏览器里会指向
      // 域名根（挂载点之外），即便平铺产物目录里恰好有同名文件也属上线死链：
      // 构建期直接报死链并提示补 base 或用 ignoreDeadLinks 豁免（如 .html 自定义页手写链接）
      if (
        base !== undefined &&
        base !== '' &&
        pathPart.startsWith('/') &&
        !pathPart.startsWith('//') &&
        !pathPart.startsWith(base) &&
        pathPart !== baseNoSlash(base)
      ) {
        issues.push({
          from,
          href: rawHref,
          kind: 'route',
          target: pathPart,
          reason: `站内链接缺少 base 前缀 ${base}（子路径部署下会指向域名根；可改为带前缀或相对链接，确需指根域可加 ignoreDeadLinks）：${pathPart}`,
        })
        continue
      }

      // 目标 pathname：纯 #hash → 当前页；否则按浏览器 URL 语义解析；
      // 子路径部署时按 base 解析（带 base 前缀剥掉，不带前缀原样保留）
      let targetPath: string
      if (pathPart === '') {
        targetPath = from
      } else {
        const pageBase = from === '/' ? 'http://oaspress.internal/' : `http://oaspress.internal${from}`
        try {
          targetPath = stripBase(base, new URL(pathPart, pageBase).pathname)
        } catch {
          issues.push({
            from,
            href: rawHref,
            kind: 'route',
            target: pathPart,
            reason: `链接无法解析为有效 URL：${pathPart}`,
          })
          continue
        }
      }
      const targetNorm = normRoute(targetPath)
      const targetIds = lookupRouteIds(targetPath, routeTable)

      if (targetIds !== undefined) {
        // 命中目标页：校验锚点（原始与解码两种形态都查）
        if (hash !== '') {
          const decoded = safeDecode(hash)
          if (!targetIds.has(hash) && !targetIds.has(decoded)) {
            issues.push({
              from,
              href: rawHref,
              kind: 'anchor',
              target: targetNorm,
              reason: `目标页 ${targetNorm} 缺少锚点 #${decoded}`,
            })
          }
        }
        continue
      }

      // 未命中路由：按 preview / 静态服务器同口径查磁盘文件（含中文名解码、目录 index.html、防逃逸）
      const fileExists = staticTargetExists(resolvedOutDir, targetPath)
      if (!fileExists) {
        issues.push({
          from,
          href: rawHref,
          kind: 'route',
          target: targetNorm,
          reason: `目标页面或文件不存在：${targetNorm}`,
        })
        continue
      }
      // Windows 大小写不敏感卷上 stat 跨大小写命中 ≠ 大小写敏感部署平台可达：
      // 磁盘命中但逐段精确大小写不一致 → 补报（平台守卫，非 Windows 保持精确匹配语义）
      if (process.platform === 'win32' && !exactCaseTargetExists(resolvedOutDir, targetPath, caseDirCache)) {
        issues.push({
          from,
          href: rawHref,
          kind: 'route',
          target: targetNorm,
          reason: `目标文件存在但路径大小写与产物不一致（大小写敏感部署平台将 404）：${targetNorm}`,
        })
      }
    }
  }

  return { issues, checkedLinks, checkedPages: routeTable.size }
}
