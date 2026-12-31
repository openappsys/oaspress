/**
 * 客户端入口插件（dev 与 build 共用同一工厂，行为严格一致）：
 *
 * - 样式加载两分支统一：虚拟模块总是先静态导入 ① 包内基线样式 `dist/styles.css`
 *   与 ② 可选用户 `assets/site.css`（排在基线之后可覆写），再接入客户端脚本——
 *   保证自定义 `assets/client.ts` 分支在 dev（/docs.css）与 build（manifest entry.css）
 *   下都带完整基线样式与覆写，级联顺序一致。
 * - 默认脚本路径（站点无自定义入口）：静态导入包内 `dist/client/entry.js` 的
 *   `bootDocsClient` 并显式调用一次（该模块只导出幂等函数、不在顶层自启）。
 * - 自定义脚本路径（站点存在 `assets/client.ts`）：在上述样式导入之后副作用导入
 *   用户文件——用户接管客户端 JS 启动逻辑（可 `import { bootDocsClient } from
 *   'oaspress/client'` 并自行编排扩展），框架不隐式调用 `bootDocsClient()`。
 * - 包内文件路径一律以编译产物（`dist/`）为基准，用 `import.meta.url` 解析，
 *   与 Node 侧消费方式（CLI / loadConfig / buildSite）的运行位置无关。
 */

import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import type { Plugin } from 'vite'

/** 默认客户端入口虚拟模块 id（Vite resolveId / 浏览器 /@id/ URL 均用此名）。 */
export const CLIENT_VIRTUAL_ID = 'virtual:oaspress-client'

/** resolveId 后带 \0 前缀的内部 id（避免与真实文件路径冲突）。 */
const RESOLVED_CLIENT_VIRTUAL_ID = `\0${CLIENT_VIRTUAL_ID}`

/** 包内基线样式绝对路径（编译产物 dist/styles.css，由构建脚本拷贝）。
 * 源码态运行回退（vitest 直接 import src/*.ts 时 import.meta.url 指向 src/，
 * dist 尚未产出）：回退仓库内 src/styles/base.css——copy-assets 的拷贝源，
 * 内容与 dist 产物同源；编译态 dist 路径必存在，回退分支不触发。 */
export function packageStylesPath(): string {
  const distPath = fileURLToPath(new URL('./styles.css', import.meta.url))
  if (existsSync(distPath)) return distPath
  return fileURLToPath(new URL('./styles/base.css', import.meta.url))
}

/** 包内客户端入口 JS 绝对路径（编译产物 dist/client/entry.js）。 */
export function packageClientEntryPath(): string {
  return fileURLToPath(new URL('./client/entry.js', import.meta.url))
}

/** 站点自定义客户端入口路径（存在才生效）。 */
export function userClientEntryPath(contentDir: string): string {
  return path.join(contentDir, 'assets', 'client.ts')
}

/** 站点可选样式覆写路径（存在才生效，排在包内基线之后加载）。 */
export function userSiteCssPath(contentDir: string): string {
  return path.join(contentDir, 'assets', 'site.css')
}

/** Windows 路径统一成正斜杠（import 说明符跨平台形态一致，JSON.stringify 转义安全）。 */
function toImportPath(p: string): string {
  return p.replace(/\\/g, '/')
}

/**
 * 生成虚拟入口模块代码（见模块头注释的两种分支）。
 * 绝对路径经正斜杠归一 + JSON.stringify 写进模块源码，即合法字符串字面量。
 * `clientScripts`（插件客户端脚本，保序去重）以副作用 import 排在样式之后、
 * 站点入口分支之前——插件能力先于站点 boot 就位。
 */
function virtualClientModuleCode(contentDir: string, clientScripts: readonly string[] = []): string {
  // 两个分支共有的样式导入：基线样式在前、可选用户 site.css 覆写在后
  const lines: string[] = [`import ${JSON.stringify(toImportPath(packageStylesPath()))}`]
  const siteCss = userSiteCssPath(contentDir)
  if (existsSync(siteCss)) lines.push(`import ${JSON.stringify(toImportPath(siteCss))}`)
  // 插件客户端脚本：裸模块说明符由 Vite 从站点 root 解析；保序去重
  // （collectPluginClientScripts 已跨插件去重，此处再拦一道防调用方直传重复）
  const seenScripts = new Set<string>()
  for (const script of clientScripts) {
    if (seenScripts.has(script)) continue
    seenScripts.add(script)
    lines.push(`import ${JSON.stringify(script)}`)
  }

  const userEntry = userClientEntryPath(contentDir)
  if (existsSync(userEntry)) {
    // 分支 A：自定义入口接管 JS 启动逻辑（基线与覆写样式已在上方加载，框架不隐式调 boot）
    lines.push(`import ${JSON.stringify(toImportPath(userEntry))}`)
  } else {
    // 分支 B：默认入口——显式调用包内幂等启动函数
    lines.push(
      `import { bootDocsClient } from ${JSON.stringify(toImportPath(packageClientEntryPath()))}`,
      'void bootDocsClient()',
    )
  }
  return lines.join('\n') + '\n'
}

/**
 * 创建客户端入口插件。dev 与 build 必须传同一 contentDir（buildSite /
 * createSiteViteServer 各自解析后传入），保证两侧入口行为一致；
 * `clientScripts` 为插件客户端脚本清单（已跨插件保序去重），
 * 两侧同样同口径传入（buildSite 与 dev 各自 collectPluginClientScripts）。
 */
export function createClientPlugin(options: { contentDir: string; clientScripts?: readonly string[] }): Plugin {
  const clientScripts = [...(options.clientScripts ?? [])]
  return {
    name: 'oaspress:client-entry',
    resolveId(id) {
      if (id === CLIENT_VIRTUAL_ID || id === RESOLVED_CLIENT_VIRTUAL_ID) {
        return RESOLVED_CLIENT_VIRTUAL_ID
      }
      return null
    },
    load(id) {
      if (id !== RESOLVED_CLIENT_VIRTUAL_ID) return null
      return virtualClientModuleCode(options.contentDir, clientScripts)
    },
  }
}
