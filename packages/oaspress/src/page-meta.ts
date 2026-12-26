/**
 * 页面元信息工具：head 标签清洗（站点级与页级共用同一规则，避免两处分叉）与
 * 「编辑此页 / 最后更新」链接解析。
 *
 * head 清洗：tag 白名单（meta / link / style / script）+ 属性名白名单 +
 * 内容转义建议，构建期把不可信输入收敛成规范的 `HeadTag[]`；渲染（layout.ts）
 * 与归一（markdown.ts / config.ts）共用本模块。
 *
 * 「编辑此页 / 最后更新」：`resolvePageMetaExtras` 由 ssg（build）与 dev 共用；
 * git 取时静默降级（非 git 仓 / 超时 / 无提交记录 → undefined，绝不影响渲染），
 * 并按源文件 mtime 做进程内缓存（文件没变不重复 fork git 子进程）。
 */

import { execFileSync } from 'node:child_process'
import { statSync } from 'node:fs'
import path from 'node:path'
import type { DocsConfig, HeadTag } from './types.js'

/** head 标签白名单（其它标签一律忽略；不支持 base，避免改变全页相对 URL 解析）。 */
const HEAD_TAG_WHITELIST = new Set(['meta', 'link', 'style', 'script'])

/** 合法 HTML 标签名（锚定开头字母，防标签注入）。 */
const TAG_NAME_RE = /^[a-zA-Z][a-zA-Z0-9-]*$/

/** 合法属性名（防引号 / 空格 / 等号注入）。 */
const ATTR_NAME_RE = /^[a-zA-Z_:][a-zA-Z0-9_:.-]*$/

/** 属性值合法类型。 */
type AttrValue = string | number | boolean

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** 单个属性值 → 字符串（布尔转 'true'/'false'，数字转十进制字符串）。 */
function attrToString(value: unknown): string | undefined {
  if (typeof value === 'string') return value
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  return undefined
}

/**
 * 清洗单个 head 标签项：tag 不在白名单 / 名称非法 → null（调用方跳过该标签）；
 * attrs 过滤非法属性名与不可序列化值。
 */
function normalizeHeadTag(entry: unknown): HeadTag | null {
  if (!Array.isArray(entry) || entry.length === 0) return null
  const tag = entry[0]
  if (typeof tag !== 'string' || !TAG_NAME_RE.test(tag) || !HEAD_TAG_WHITELIST.has(tag.toLowerCase())) {
    return null
  }
  const attrsInput = entry.length > 1 ? entry[1] : undefined
  const attrs: Record<string, string> = {}
  if (isPlainObject(attrsInput)) {
    for (const [name, value] of Object.entries(attrsInput)) {
      if (!ATTR_NAME_RE.test(name)) continue
      const serialized = attrToString(value)
      if (serialized === undefined) continue
      attrs[name] = serialized
    }
  }
  // 标记属性由渲染层强制覆盖（保证 SPA 同步可识别），这里先原样保留
  const content = typeof entry[2] === 'string' ? entry[2] : undefined
  const normalized: HeadTag = [tag.toLowerCase(), attrs]
  if (content !== undefined) normalized.push(content)
  return normalized
}

/**
 * 清洗 head 标签数组（frontmatter `head` 与配置 `head` 共用）：非数组返回
 * `undefined`（表示「未提供」）；数组内非法项逐个跳过，返回规范 `HeadTag[]`。
 */
export function normalizeHeadTags(input: unknown): HeadTag[] | undefined {
  if (!Array.isArray(input)) return undefined
  const out: HeadTag[] = []
  for (const entry of input) {
    const tag = normalizeHeadTag(entry)
    if (tag !== null) out.push(tag)
  }
  return out
}

/** 「最后更新」缓存条目：按源文件 mtime 判断是否需要重取 git 时间。 */
const LAST_UPDATED_CACHE = new Map<string, { mtimeMs: number; value?: number }>()

/**
 * 解析页面的「编辑此页」链接与「最后更新」时间：
 * - `editLinkHref`：`config.editLink.pattern` 非空且给了源文件路径时，把 `:path`
 *   与 `{path}` 占位替换为相对 configDir 的 POSIX 编码路径；
 * - `lastUpdatedMs`：仅 `config.lastUpdated === true` 且源文件在 git 仓内有提交
 *   记录时返回毫秒时间戳；一切异常（非 git 仓 / 超时 / git 缺失 / 无提交）静默
 *   返回 undefined，绝不影响构建或渲染。
 */
export function resolvePageMetaExtras(
  config: DocsConfig,
  configDir: string,
  sourceFilePath?: string,
): { editLinkHref?: string; lastUpdatedMs?: number } {
  const result: { editLinkHref?: string; lastUpdatedMs?: number } = {}

  const pattern = config.editLink?.pattern
  if (typeof pattern === 'string' && pattern !== '' && sourceFilePath !== undefined) {
    const relPath = path.relative(configDir, sourceFilePath).replace(/\\/g, '/')
    const encodedPath = relPath.split('/').map(encodeURIComponent).join('/')
    result.editLinkHref = pattern.replaceAll(':path', encodedPath).split('{path}').join(encodedPath)
  }

  if (config.lastUpdated === true && sourceFilePath !== undefined) {
    const stat = statSync(sourceFilePath, { throwIfNoEntry: false })
    const mtimeMs = stat?.mtimeMs ?? 0
    const cached = LAST_UPDATED_CACHE.get(sourceFilePath)
    if (cached !== undefined && cached.mtimeMs === mtimeMs) {
      result.lastUpdatedMs = cached.value
    } else {
      let value: number | undefined
      try {
        const relPath = path.relative(configDir, sourceFilePath).replace(/\\/g, '/')
        const output = execFileSync('git', ['log', '-1', '--format=%ct', '--', relPath], {
          cwd: configDir,
          encoding: 'utf8',
          timeout: 5000,
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'ignore'],
        }).trim()
        const seconds = Number.parseInt(output, 10)
        if (Number.isFinite(seconds) && seconds > 0) value = seconds * 1000
      } catch {
        // 非 git 仓 / git 缺失 / 无提交记录 / 超时：静默降级不显示
      }
      LAST_UPDATED_CACHE.set(sourceFilePath, { mtimeMs, value })
      result.lastUpdatedMs = value
    }
  }

  return result
}
