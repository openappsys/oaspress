/**
 * 客户端入口插件（dev 与 build 共用同一工厂，行为严格一致）：
 *
 * - 默认路径（外部用户零配置）：生成虚拟模块 `virtual:oaspress-client`——
 *   依次静态导入 ① 包内基线样式 `dist/styles.css`、② 可选用户 `assets/site.css`
 *   （排在基线之后，纯 CSS 覆写）；③ 显式调用包内客户端启动函数
 *   `bootDocsClient()`（`dist/client/entry.js` 导出，不在模块顶层自启，
 *   保证自定义入口分支可复用同一函数且不重复启动）。
 * - 高级路径：站点存在 `assets/client.ts` 时，虚拟模块退化为对该文件的副作用
 *   导入——用户文件完全接管客户端逻辑（可 `import { bootDocsClient } from
 *   'oaspress/client'` 并自行编排），框架不隐式注入任何客户端行为。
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

/** 包内基线样式绝对路径（编译产物 dist/styles.css，由构建脚本拷贝）。 */
export function packageStylesPath(): string {
  return fileURLToPath(new URL('./styles.css', import.meta.url))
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
 */
function virtualClientModuleCode(contentDir: string): string {
  const userEntry = userClientEntryPath(contentDir)
  if (existsSync(userEntry)) {
    // 分支 A：站点自定义入口完全接管客户端逻辑（框架不隐式注入任何行为）
    return `import ${JSON.stringify(toImportPath(userEntry))}\n`
  }
  // 分支 B：默认入口（零客户端文件）——基线样式 → 可选用户覆写 → 显式启动
  const lines: string[] = [`import ${JSON.stringify(toImportPath(packageStylesPath()))}`]
  const siteCss = userSiteCssPath(contentDir)
  if (existsSync(siteCss)) lines.push(`import ${JSON.stringify(toImportPath(siteCss))}`)
  lines.push(
    `import { bootDocsClient } from ${JSON.stringify(toImportPath(packageClientEntryPath()))}`,
    'void bootDocsClient()',
  )
  return lines.join('\n') + '\n'
}

/**
 * 创建客户端入口插件。dev 与 build 必须传同一 contentDir（buildSite /
 * createSiteViteServer 各自解析后传入），保证两侧入口行为一致。
 */
export function createClientPlugin(options: { contentDir: string }): Plugin {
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
      return virtualClientModuleCode(options.contentDir)
    },
  }
}
