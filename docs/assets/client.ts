/**
 * 站点自定义客户端入口（docs 示例站 dogfood `assets/client.ts` 高级入口）：
 * - 先启动框架文档客户端（SPA 路由 / 搜索 / 主题 / 移动抽屉等，见 oaspress/client）；
 * - 再按环境注入 Google Tag Manager 统计：
 *   - `import.meta.env.PROD`：仅生产构建（`oaspress build` / `preview` 产物）为 true，
 *     dev server 恒为 false —— 本地 dev 不注入；
 *   - 另排除本地主机（localhost / 127.0.0.1 / [::1] / *.localhost）：本地 preview
 *     打开的正式产物同样不计入统计；
 *   - 正式域名（oaspress.dev 等）正常统计。
 * GTM 容器内配置 GA4 标签；SPA 换页的 page_view 由 GA4 的 history 变化追踪
 * （enhanced measurement「基于浏览器 history 事件的页面浏览」）上报，站点无需额外埋点。
 */

import { bootDocsClient } from 'oaspress/client'

void bootDocsClient()

/** 本地主机判定：本地 dev / preview 不注入统计脚本。 */
function isLocalHost(hostname: string): boolean {
  return (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '[::1]' ||
    hostname.endsWith('.localhost')
  )
}

/** Vite 环境常量最小形态（docs 未引入 vite/client 类型，避免只为类型加构建依赖）。 */
const isProdBuild = (import.meta as unknown as { env?: { PROD?: boolean } }).env?.PROD === true

if (isProdBuild && !isLocalHost(location.hostname)) {
  // 标准 GTM 引导：初始化 dataLayer 并推送 gtm.start（容器加载与计时基准），
  // 再异步加载 gtm.js（容器 ID：GTM-MQ48DFSG，GA4 标签在容器内配置）
  const scope = window as typeof window & { dataLayer?: unknown[] }
  scope.dataLayer = scope.dataLayer ?? []
  scope.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' })
  const gtmScript = document.createElement('script')
  gtmScript.async = true
  gtmScript.src = 'https://www.googletagmanager.com/gtm.js?id=GTM-MQ48DFSG'
  document.head.append(gtmScript)
}
