/**
 * HTML layout：站点壳层由 oas-ui 组件构成
 * （oas-app-bar / oas-sidebar / oas-anchor / oas-switch），
 * sidebar / 目录数据以 JSON 属性传入，主题初始化脚本内联防闪烁。
 * main 带 tabindex="-1"：客户端路由换页后程序化聚焦，提示读屏器焦点位移。
 */

import { escapeHtml } from './markdown.js'
import type { DocsConfig, Heading, PagerLink, RenderedPage } from './types.js'

/** 侧栏组件的 items 视图模型（分组 + 子项）。 */
export interface SidebarVm {
  label: string
  value: string
  children: Array<{ label: string; value: string }>
}

/** 锚点组件的 items 视图模型（h2 顶层 + h3 子级）。 */
export interface AnchorVm {
  href: string
  title: string
  children?: AnchorVm[]
}

/** 页面资源标签（dev 与 build 两种来源）。 */
export interface PageAssets {
  /** 客户端入口脚本路径（页面相对 / 站点绝对）。 */
  scripts: string[]
  /** 样式表路径（dev 为 /docs.css 合成样式，build 为 Vite 抽取的 hash css）。 */
  styles: string[]
}

export interface LayoutInput extends RenderedPage {
  config: DocsConfig
  assets: PageAssets
  pager: { prev: PagerLink | null; next: PagerLink | null }
}

/** 主题初始化：早于首帧应用 dark 类，避免闪烁。 */
const THEME_BOOT =
  "try{var k='oaspress:theme';var s=localStorage.getItem(k);if(s==='dark'||(!s&&matchMedia('(prefers-color-scheme: dark)').matches)){document.documentElement.classList.add('dark')}}catch(e){}"

/** 单引号属性里安全放 JSON：转义 & 与 '。 */
function jsonAttr(value: unknown): string {
  return JSON.stringify(value).replace(/&/g, '&amp;').replace(/'/g, '&#39;')
}

/** 路由深度 → 资源相对前缀（'/'→''，'/components/demo'→'../../'）。 */
export function relPrefix(route: string): string {
  const depth = route.split('/').filter(Boolean).length
  return depth === 0 ? '' : '../'.repeat(depth)
}

/** 配置侧栏 → 侧栏组件 items。 */
export function buildSidebarVm(config: DocsConfig): SidebarVm[] {
  return config.sidebar.map((group, index) => ({
    label: group.text,
    value: `__group_${index}`,
    children: group.items.map((item) => ({ label: item.text, value: item.link })),
  }))
}

/** 页面标题 → 锚点组件 items（h2 顶层、h3 挂子级）。 */
export function buildAnchorVm(headings: Heading[]): AnchorVm[] {
  const result: AnchorVm[] = []
  for (const heading of headings) {
    if (heading.level === 2) {
      result.push({ href: `#${heading.slug}`, title: heading.text })
    } else if (heading.level === 3 && result.length > 0) {
      const parent = result[result.length - 1]
      parent.children = parent.children ?? []
      parent.children.push({ href: `#${heading.slug}`, title: heading.text })
    }
  }
  return result
}

/** 按 sidebar 顺序推导上一页 / 下一页。 */
export function buildPager(
  config: DocsConfig,
  route: string,
): { prev: PagerLink | null; next: PagerLink | null } {
  const flat: PagerLink[] = []
  for (const group of config.sidebar) {
    for (const item of group.items) flat.push({ text: item.text, link: item.link })
  }
  const index = flat.findIndex((item) => item.link === route)
  if (index < 0) return { prev: null, next: null }
  return {
    prev: index > 0 ? flat[index - 1] : null,
    next: index < flat.length - 1 ? flat[index + 1] : null,
  }
}

/** 生成整页 HTML。 */
export function renderLayout(input: LayoutInput): string {
  const { config, route } = input
  const rel = relPrefix(route)
  const pageTitle = `${input.title} · ${config.title}`
  const lang = escapeHtml(config.lang ?? 'zh-CN')

  const navHtml = (config.nav ?? [])
    .map(
      (item) =>
        `<a class="docs-nav-link" slot="trailing" href="${escapeHtml(item.link)}">${escapeHtml(item.text)}</a>`,
    )
    .join('\n    ')

  const stylesHtml = input.assets.styles
    .map((css) => `<link rel="stylesheet" href="${escapeHtml(css)}">`)
    .join('\n  ')
  const scriptsHtml = input.assets.scripts
    .map(
      (js) => `<script type="module" crossorigin src="${escapeHtml(js)}"></script>`,
    )
    .join('\n  ')

  const sidebarVm = buildSidebarVm(config)
  const anchorVm = buildAnchorVm(input.headings)
  const tocHtml =
    anchorVm.length > 0
      ? `
    <div class="docs-toc-heading">本页目录</div>
    <oas-anchor class="docs-anchor" items='${jsonAttr(anchorVm)}'></oas-anchor>
  `
      : ''

  const pagerItem = (item: PagerLink | null, direction: 'prev' | 'next'): string => {
    if (!item) return '<span class="docs-pager-spacer"></span>'
    const label = direction === 'prev' ? '上一页' : '下一页'
    return `<a class="docs-pager-item docs-pager-${direction}" href="${escapeHtml(item.link)}"><span class="docs-pager-label">${label}</span><strong>${escapeHtml(item.text)}</strong></a>`
  }

  return `<!doctype html>
<html lang="${lang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(pageTitle)}</title>
  ${input.description ? `<meta name="description" content="${escapeHtml(input.description)}">` : ''}
  ${stylesHtml}
  <script>${THEME_BOOT}</script>
  <script type="speculationrules">{"prefetch":[{"where":{"href_matches":"/*"},"eagerness":"moderate"}]}</script>
  ${scriptsHtml}
</head>
<body>
  <oas-app-bar class="docs-topbar" heading="${escapeHtml(config.title)}" position="fixed">
    ${navHtml}
    <oas-switch id="docs-theme-switch" size="small" slot="trailing">深色模式</oas-switch>
  </oas-app-bar>
  <div class="docs-shell">
    <aside class="docs-sidebar-col">
      <oas-sidebar class="docs-sidebar" items='${jsonAttr(sidebarVm)}' active="${escapeHtml(route)}"></oas-sidebar>
    </aside>
    <main class="docs-content" id="docs-main" tabindex="-1">
${input.bodyHtml}
    </main>
    <aside class="docs-toc">${tocHtml}
    </aside>
  </div>
  <nav class="docs-pager">
    ${pagerItem(input.pager.prev, 'prev')}
    ${pagerItem(input.pager.next, 'next')}
  </nav>
</body>
</html>
`
}
