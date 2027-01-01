/**
 * 客户端组件按需加载（首屏减重）与壳层内置图标按需注册。
 *
 * 分包纪律：
 * - 首屏静态依赖只保留壳层视觉必需件（主题 token / app-bar / sidenav / anchor /
 *   breadcrumb）——SSR 直出 DOM 与首帧绘制依赖它们，缺位即视觉抖动；
 * - 其余组件一律走共享去重的 `ensureXxx(): Promise<void>` 动态 import：首次调用
 *   发起模块加载并缓存 Promise，重复调用不重复加载；所有动态 import() 写静态
 *   字符串子路径（不加 @vite-ignore），让打包器正常拆 chunk；
 * - 内容组件（tabs / code / alert / collapsible / button / dropdown / select）
 *   由 `ensureContentComponents` 按 DOM 实际出现情况升级，SPA 换页与 dev 内容
 *   热更新后对新内容重扫（见 entry 的 `oaspress:after-swap` 接线）；正文图片
 *   点击预览（image-preview.ts）同走这条扫描接线，且只在实际存在合格图片时
 *   才动态加载 image 组件（无图页面零额外 JS 下载）。
 */

import { registerIcon } from '@oas-ui/icons/runtime'
import { enhanceContentImages } from './image-preview.js'
import { chevronDownPath } from '@oas-ui/icons/icons/chevron-down'
import { searchPath } from '@oas-ui/icons/icons/search'
import { copyPath } from '@oas-ui/icons/icons/copy'
import { checkPath } from '@oas-ui/icons/icons/check'
import { closePath } from '@oas-ui/icons/icons/close'
import { arrowUpPath } from '@oas-ui/icons/icons/arrow-up'

/** 壳层与内置组件运行期查表（lookupIcon）用到的最小图标集：
 * 单文件导入 path 片段后经 registerIcon 注册（自定义注册优先于内置集，与全量
 * 注册入口互不冲突）——即使依赖链不再携带全量图标集，这些名字也始终可查，
 * 不出现空白裂图。 */
export function registerShellIcons(): void {
  registerIcon('chevron-down', chevronDownPath)
  registerIcon('search', searchPath)
  registerIcon('copy', copyPath)
  registerIcon('check', checkPath)
  registerIcon('close', closePath)
  registerIcon('arrow-up', arrowUpPath)
}

/* ── 共享去重 Promise：同一组件模块整个会话只加载一次 ────────────────── */

let buttonPromise: Promise<void> | null = null
/** `<oas-button>`：正文直接使用 / 自定义页按钮（示例块开关按钮由对应官方插件自管加载）。 */
export function ensureButton(): Promise<void> {
  buttonPromise ??= import('@oas-ui/ui/basic/button').then(() => undefined)
  return buttonPromise
}

let alertPromise: Promise<void> | null = null
/** `<oas-alert>`：markdown `:::` 提示容器。 */
export function ensureAlert(): Promise<void> {
  alertPromise ??= import('@oas-ui/ui/feedback/alert').then(() => undefined)
  return alertPromise
}

let drawerPromise: Promise<void> | null = null
/** `<oas-drawer>`：移动端导航抽屉。 */
export function ensureDrawer(): Promise<void> {
  drawerPromise ??= import('@oas-ui/ui/feedback/drawer').then(() => undefined)
  return drawerPromise
}

let tabsPromise: Promise<void> | null = null
/** `<oas-tabs>`：正文标签页。 */
export function ensureTabs(): Promise<void> {
  tabsPromise ??= import('@oas-ui/ui/navigation/tabs').then(() => undefined)
  return tabsPromise
}

let backTopPromise: Promise<void> | null = null
/** `<oas-back-top>`：回到顶部按钮。 */
export function ensureBackTop(): Promise<void> {
  backTopPromise ??= import('@oas-ui/ui/navigation/back-top').then(() => undefined)
  return backTopPromise
}

let commandPromise: Promise<void> | null = null
/** `<oas-command>`：搜索弹层。打开弹层前必须先 await，再写 open 属性。 */
export function ensureCommand(): Promise<void> {
  commandPromise ??= import('@oas-ui/ui/navigation/command').then(() => undefined)
  return commandPromise
}

let dropdownPromise: Promise<void> | null = null
/** `<oas-dropdown>`：顶栏导航分组下拉与语言 / 主题图标下拉。 */
export function ensureDropdown(): Promise<void> {
  dropdownPromise ??= import('@oas-ui/ui/navigation/dropdown').then(() => undefined)
  return dropdownPromise
}

let selectPromise: Promise<void> | null = null
/** `<oas-select>`：语言 / 主题文字下拉（`langSwitch` / `themeSwitch` 为 'dropdown' 外观）。 */
export function ensureSelect(): Promise<void> {
  selectPromise ??= import('@oas-ui/ui/form/select').then(() => undefined)
  return selectPromise
}

let codePromise: Promise<void> | null = null
/** `<oas-code>`：正文代码组件（示例块源码面板的代码组件由对应官方插件自管加载）。 */
export function ensureCode(): Promise<void> {
  codePromise ??= import('@oas-ui/ui/data/code').then(() => undefined)
  return codePromise
}

let collapsiblePromise: Promise<void> | null = null
/** `<oas-collapsible>`：markdown `:::` 折叠容器。 */
export function ensureCollapsible(): Promise<void> {
  collapsiblePromise ??= import('@oas-ui/ui/data/collapsible').then(() => undefined)
  return collapsiblePromise
}

let chartPromise: Promise<void> | null = null
/** `<oas-chart>`：```chart 围栏经 plugin-chart 输出的数据图表（自研 SVG 组件）。 */
export function ensureChart(): Promise<void> {
  chartPromise ??= import('@oas-ui/ui/data/chart').then(() => undefined)
  return chartPromise
}

/* ── 内容组件按 DOM 扫描升级 ──────────────────────────────────────────── */

/**
 * 扫描 root（通常为整个 document 或换页后的新内容容器），按标签出现情况加载
 * 对应组件模块；壳层配置级组件（select 外观 / dropdown）按 body data 属性与
 * 全文档判定；正文图片按存在情况渐进增强为点击预览（image-preview.ts）。
 * 重复调用安全：各 ensureXxx 内部去重，图片入队走 WeakSet 防重。完成后全部
 * Promise 落定。
 */
export function ensureContentComponents(root: ParentNode): Promise<void> {
  const tasks: Array<Promise<void>> = []
  if (root.querySelector('oas-tabs') !== null) tasks.push(ensureTabs())
  if (root.querySelector('oas-code') !== null) tasks.push(ensureCode())
  if (root.querySelector('oas-alert') !== null) tasks.push(ensureAlert())
  if (root.querySelector('oas-collapsible') !== null) tasks.push(ensureCollapsible())
  if (root.querySelector('oas-button') !== null) tasks.push(ensureButton())
  // oas-chart：```chart 围栏元素（plugin-chart 适配层输出），SPA 插入即升级
  if (root.querySelector('oas-chart') !== null) tasks.push(ensureChart())
  // dropdown / select 是壳层级组件（顶栏控件与导航分组），按全文档判定；
  // select 额外按壳层外观配置（body data 属性）判定
  if (document.querySelector('oas-dropdown') !== null) tasks.push(ensureDropdown())
  const switchMode =
    document.body.dataset.langSwitch === 'dropdown' || document.body.dataset.themeSwitch === 'dropdown'
  if (switchMode || document.querySelector('oas-select') !== null) tasks.push(ensureSelect())
  // 正文图片渐进增强（Markdown / 自定义 HTML 页正文图 → oas-image 点击预览）：
  // 内部无合格图片时零开销 resolve、不发起 image 组件模块加载
  tasks.push(enhanceContentImages(root))
  if (tasks.length === 0) return Promise.resolve()
  return Promise.all(tasks).then(() => undefined)
}

/* ── 场景化加载策略 ───────────────────────────────────────────────────── */

/** 移动断点（与基线样式的 @media 断点一致）：窄屏时桌面侧栏列隐藏、导航由抽屉承担。 */
const MOBILE_DRAWER_QUERY = '(max-width: 768px)'

let drawerViewportHooked = false
/**
 * 视口断点驱动的抽屉预加载：初始窄屏立即加载；桌面缩放到移动端（matchMedia
 * change 命中）时补加载。桌面态不加载（抽屉在桌面不可达）。汉堡钮点击处理
 * 另有 `await ensureDrawer()` 兜底，保证首次点击即使预加载未完成也不漏开。
 */
export function preloadDrawerForViewport(): void {
  if (drawerViewportHooked) return
  drawerViewportHooked = true
  const query = window.matchMedia(MOBILE_DRAWER_QUERY)
  if (query.matches) void ensureDrawer()
  query.addEventListener('change', (event) => {
    if (event.matches) void ensureDrawer()
  })
}

/** 窗口 load 后空闲执行（requestIdleCallback 优先，setTimeout 兜底）。 */
export function idleAfterLoad(task: () => void): void {
  const schedule = (): void => {
    if (typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(() => task())
    } else {
      window.setTimeout(task, 1200)
    }
  }
  if (document.readyState === 'complete') schedule()
  else window.addEventListener('load', schedule, { once: true })
}

let backTopStarted = false
/**
 * 回到顶部按钮按需加载：首次滚动（用户产生回到顶部诉求）立即加载；否则窗口
 * load 后空闲预取。加载完成由组件自身按当前 scrollY 同步显隐（连接时读取）。
 */
export function loadBackTopOnDemand(): void {
  if (backTopStarted) return
  backTopStarted = true
  const start = (): void => {
    void ensureBackTop()
  }
  window.addEventListener('scroll', start, { passive: true, once: true })
  idleAfterLoad(start)
}

let commandPrefetched = false
/** 空闲预取搜索弹层组件（只预取升级组件，不打开弹层）：首次点击 / 快捷键零等待。 */
export function prefetchCommandOnIdle(): void {
  if (commandPrefetched) return
  commandPrefetched = true
  idleAfterLoad(() => {
    void ensureCommand()
  })
}
