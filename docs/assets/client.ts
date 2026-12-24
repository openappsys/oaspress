/**
 * 站点客户端入口：注册 oas-ui 组件、载入主题 token 与站点样式，
 * 接上壳层交互（主题切换、语言切换、侧栏导航）与客户端路由（SPA 式换页）。
 * 零框架，仅原生自定义元素。
 */

// 按需子路径引入：只注册本站点用到的组件，避免全量入口打进整包
import '@oas-ui/icons/register'
import '@oas-ui/ui/basic/button'
import '@oas-ui/ui/feedback/alert'
import '@oas-ui/ui/navigation/tabs'
import '@oas-ui/ui/navigation/app-bar'
import '@oas-ui/ui/navigation/anchor'
import '@oas-ui/ui/navigation/breadcrumb'
import '@oas-ui/ui/navigation/back-top'
import '@oas-ui/ui/navigation/command'
import '@oas-ui/ui/navigation/dropdown'
import '@oas-ui/ui/layout/sidebar'
import '@oas-ui/ui/form/select'
import '@oas-ui/ui/data/code'
import '@oas-ui/ui/data/collapsible'
import '@oas-ui/theme'
import './site.css'
import { defineDocsDemoElement } from './demo-element.js'
import { bootRouter, localeKeyFromPathname, navigateTo, refreshCurrentPageAsync } from './router.js'
import { bootSearch, resetSearchIndex } from './search.js'

defineDocsDemoElement()

/* ── 主题三态（跟随系统 auto / 浅色 light / 深色 dark）────────────
 *
 * - 持久化 localStorage `oaspress:theme`（值 auto | light | dark；历史
 *   'dark' / 'light' 存储值与三态值一致，自然兼容）；无存储或非法值视为 auto。
 * - dark 类应用：dark 恒加、light 恒去、auto 按系统偏好
 *   matchMedia('(prefers-color-scheme: dark)')；首帧由 layout 内联 THEME_BOOT
 *   防闪烁，客户端启动后接管。
 * - 仅 auto 态响应系统偏好变化（监听常驻，回调按当前存储值判定）。
 */

type ThemeMode = 'auto' | 'light' | 'dark'

const THEME_KEY = 'oaspress:theme'
const THEME_MODES: readonly ThemeMode[] = ['auto', 'light', 'dark']

function themeMode(): ThemeMode {
  try {
    const raw = localStorage.getItem(THEME_KEY)
    return THEME_MODES.includes(raw as ThemeMode) ? (raw as ThemeMode) : 'auto'
  } catch {
    // 存储不可用时回退 auto（仅本次会话跟随系统）
    return 'auto'
  }
}

const darkQuery = window.matchMedia('(prefers-color-scheme: dark)')

function applyDarkClass(mode: ThemeMode): void {
  document.documentElement.classList.toggle('dark', mode === 'dark' || (mode === 'auto' && darkQuery.matches))
}

function applyThemeMode(mode: ThemeMode): void {
  applyDarkClass(mode)
  try {
    localStorage.setItem(THEME_KEY, mode)
  } catch {
    // 存储不可用时静默降级（仅本次会话生效）
  }
}

/** 顶栏主题控件回填当前模式（客户端启动与 SPA 换页后调用；构建期 HTML 只给缺省值）。 */
function syncThemeControl(): void {
  document.getElementById('docs-theme-select')?.setAttribute('value', themeMode())
}

/** 当前 html lang → 界面文案（与框架 layout 词表口径一致；未知语言回落英文）。 */
interface ClientStrings {
  copy: string
  copied: string
  copyFailed: string
}

const CLIENT_STRINGS: Record<string, ClientStrings> = {
  zh: { copy: '复制', copied: '已复制', copyFailed: '复制失败' },
  en: { copy: 'Copy', copied: 'Copied', copyFailed: 'Copy failed' },
}

function clientStrings(): ClientStrings {
  const lang = document.documentElement.lang.trim()
  if (lang in CLIENT_STRINGS) return CLIENT_STRINGS[lang]!
  const base = lang.split('-')[0] ?? ''
  if (base in CLIENT_STRINGS) return CLIENT_STRINGS[base]!
  return CLIENT_STRINGS.en!
}

/** 语言切换：目标语言存在当前页的翻译则前缀互换 SPA 换页，否则跳目标语言首页。 */
function switchLocale(targetKey: string): void {
  const select = document.getElementById('docs-lang-switch')
  let routes: Record<string, string[]> = {}
  try {
    routes = JSON.parse(select?.getAttribute('data-routes') ?? '{}') as Record<string, string[]>
  } catch {
    routes = {}
  }
  const keys = Object.keys(routes)
  const currentKey = localeKeyFromPathname(location.pathname, keys)
  if (targetKey === currentKey) return

  // 去掉当前语言前缀得到语言内路由（root 无前缀；/en → /）
  const prefix = currentKey === 'root' ? '' : `/${currentKey}`
  const inner =
    location.pathname === prefix
      ? '/'
      : location.pathname.startsWith(prefix + '/')
        ? location.pathname.slice(prefix.length)
        : location.pathname

  const list = routes[targetKey] ?? []
  let target = targetKey === 'root' ? inner : `/${targetKey}${inner === '/' ? '' : inner}`
  if (!list.includes(target)) {
    // 目标语言没有该页的翻译 → 跳目标语言首页
    target = targetKey === 'root' ? '/' : `/${targetKey}`
  }
  navigateTo(target)
}

/**
 * 顶栏控件（主题三态 / 语言切换）走 document 级事件委托：
 * 跨语言 SPA 换页会整体替换顶栏子节点，直接绑定会随旧元素一起失效。
 * oas-change 为 composed 事件，按 target id 分发。
 */
function bootShellControls(): void {
  document.addEventListener('oas-change', (event) => {
    const target = event.target
    if (!(target instanceof Element)) return
    if (target.id === 'docs-theme-select') {
      const detail = (event as CustomEvent<{ value?: unknown }>).detail
      const mode = detail?.value
      if (mode === 'auto' || mode === 'light' || mode === 'dark') applyThemeMode(mode)
    } else if (target.id === 'docs-lang-switch') {
      const detail = (event as CustomEvent<{ value?: unknown }>).detail
      const key = typeof detail?.value === 'string' ? detail.value : ''
      if (key !== '') switchLocale(key)
    }
  })
  // 初始主题模式回填（静态 HTML 不预知客户端主题偏好）
  syncThemeControl()
  // auto 态跟随系统偏好变化（dark / light 固定态不响应）；监听常驻，回调按当前存储值判定
  darkQuery.addEventListener('change', () => {
    if (themeMode() === 'auto') applyDarkClass('auto')
  })
}

function bootSidebarNav(): void {
  for (const sidebar of document.querySelectorAll('oas-sidebar')) {
    sidebar.addEventListener('oas-select', (event) => {
      const detail = (event as CustomEvent<{ value?: unknown }>).detail
      const target = typeof detail?.value === 'string' ? detail.value : ''
      // 分组父项的 value 以 __group_ 开头，仅路由值（以 / 开头）参与导航
      if (!target.startsWith('/') || target === location.pathname) return
      // SPA 换页：只替换内容区；路由不可用时由 navigateTo 回退整页跳转
      navigateTo(target)
    })
  }
}

/* ── 桌面折叠 rail 分组徽章 ─────────────────────────────────
 *
 * 本站侧栏顶层是纯文本分组（buildSidebarVm 不产出 icon/avatar），而组件折叠态
 * 只保留有图标的项（无图标项整体隐藏）并只为「有图标的树形父项」启用 flyout
 * 子菜单——直接折叠会得到一条只剩底部折叠钮的空 rail。折叠时给顶层分组注入
 * avatarText（分组 label 首字符：拉丁字母取大写，其它文字取首字）恢复导航语义
 * （圆角字母徽章 + 悬停/点击分组钮打开单层 flyout 子菜单），展开态还原
 * 原始 items，保证展开态视觉不变。
 *
 * 徽章只在「桌面折叠」注入：断点内（移动抽屉）面板恒按展开态渲染，不该出现
 * 徽章——断点状态不在 attribute 上，经 matchMedia 变化补一次同步。
 *
 * 注解 / 还原都是幂等纯函数（按 label 派生、结果稳定）：MutationObserver 统一
 * 收口 collapsed 变化（折叠钮 / Ctrl+B 快捷键）与 items 重写（SPA 换页 / 语言
 * 切换由路由整体替换 items 属性）两个入口，二次触发自然收敛，无重入风险。
 */
type SidebarItemRecord = Record<string, unknown>

/** 分组徽章字符：label 首字符（拉丁字母取大写；中文等取首字）。 */
function railBadgeChar(label: unknown): string {
  const first = [...String(label ?? '').trim()][0] ?? ''
  return /^[a-z]$/i.test(first) ? first.toUpperCase() : first
}

function railBadgeSync(itemsJson: string, collapsed: boolean): string {
  let items: unknown
  try {
    items = JSON.parse(itemsJson)
  } catch {
    return itemsJson
  }
  if (!Array.isArray(items)) return itemsJson
  return JSON.stringify(
    items.map((item) => {
      if (item === null || typeof item !== 'object' || Array.isArray(item)) return item
      const record = item as SidebarItemRecord
      if (record.type === 'divider') return item
      const next = { ...record }
      if (collapsed) next.avatarText = railBadgeChar(record.label)
      else delete next.avatarText
      return next
    }),
  )
}

function bootSidebarCollapsedRail(): void {
  const sidebar = document.getElementById('docs-sidebar')
  if (!sidebar) return
  const breakpoint = Number(sidebar.getAttribute('mobile-breakpoint') ?? '768') || 768
  const mobileMq = window.matchMedia(`(max-width: ${breakpoint}px)`)
  const sync = (): void => {
    const items = sidebar.getAttribute('items') ?? '[]'
    const desktopCollapsed = sidebar.hasAttribute('collapsed') && !mobileMq.matches
    const next = railBadgeSync(items, desktopCollapsed)
    if (next !== items) sidebar.setAttribute('items', next)
  }
  const mo = new MutationObserver(() => {
    sync()
    // 折叠 flyout 面板经 portal 渲染到 body 级宿主 shadow（组件样式随宿主注入，
    // 站点皮肤需另注一份）：开合边沿（data-flyout-open 变化）时宿主已就位，补注
    if (sidebar.hasAttribute('data-flyout-open')) {
      const host = document.querySelector('[data-oas-sidebar-flyout-portal]')
      if (host?.shadowRoot !== null && host?.shadowRoot !== undefined) {
        injectSidebarSkin(host.shadowRoot, SIDEBAR_SKIN_COLLAPSED)
      }
    }
  })
  mo.observe(sidebar, {
    attributes: true,
    attributeFilter: ['collapsed', 'items', 'data-flyout-open'],
  })
  mobileMq.addEventListener('change', sync)
  sync()
}

/* ── 侧栏站点皮肤（shadow 注入） ───────────────────────────
 *
 * 组件默认视觉偏「工具面板」，站点侧需要文档导航的排版层级。这里对
 * #docs-sidebar 的开放 shadowRoot 幂等注入一段皮肤 <style>（只注一次），
 * 在组件默认规则之上做站点级精修；全部颜色引用主题 token（含暗色变体），
 * 间距/缩进用逻辑属性（RTL 自动镜像）。
 *
 * - 展开态（桌面展开）：分组头小号加粗、子项紧凑圆角行、当前页单高亮
 *   （激活后代的父分组只做文字/箭头指示，不再整行铺色）、子菜单导引线
 *   缩进、底部折叠钮幽灵化。
 * - 折叠 rail：分组字母徽章放大为圆角徽章、激活后代徽章转主色、折叠钮
 *   同款幽灵化；flyout 子项与展开态子项同档排版。
 *
 * 作用域守卫：展开规则带 `:host(:not([collapsed]))`、折叠规则带
 * `:host(:not([data-mobile])[collapsed])`，两态互不污染。
 *
 * 注入位置有两类（组件浮层经 portal 渲染到 body 级宿主 shadow，组件 shadow
 * 里的皮肤够不着）：
 * - 组件 shadowRoot：桌面展开态 + 折叠 rail（本函数注入）；
 * - portal 宿主 shadow：移动抽屉面板（无守卫展开态版，宿主 shadow 内只有
 *   抽屉面板，注入即生效——时机见 bootMobileDrawer）与折叠 flyout 面板
 *   （折叠版，时机见 bootSidebarCollapsedRail 的 data-flyout-open 边沿）。
 */

/** 皮肤 <style> 的标记属性（幂等判据）。 */
const SIDEBAR_SKIN_ATTR = 'data-docs-sidebar-skin'

/**
 * 展开态皮肤规则。scope 是每条规则的作用域前缀：组件 shadow 注入传
 * `:host(:not([collapsed]))`（排除折叠 rail），portal 宿主注入传空串。
 */
const expandedSkinRules = (scope: string): string => `
${scope} .nav {
  padding: 8px 10px 6px;
  gap: 2px;
}
/* 子项：紧凑圆角行，次级文字色，hover 提亮 */
${scope} .item {
  min-height: 34px;
  height: 34px;
  padding-inline: 10px;
  gap: 8px;
  border-radius: 8px;
  font-size: 13.5px;
  color: var(--oas-color-text-secondary);
  transition: background-color 0.15s, color 0.15s;
}
/* 粗指针（触屏）保持组件 48px 触控目标，不随桌面紧凑档缩小 */
@media (pointer: coarse) {
${scope} .item {
    height: auto;
    min-height: var(--oas-control-height-xl, 48px);
  }
}
${scope} .item:hover {
  background: var(--oas-color-bg-hover);
  color: var(--oas-color-text-primary);
}
/* 键盘焦点环：主色实线内缩，圆角行内不裁不溢 */
${scope} .item:focus-visible {
  outline: 2px solid var(--oas-color-primary);
  outline-offset: -2px;
}
/* 分组头（树形父项）：小号加粗次级色，与子项拉开层级 */
${scope} .item[aria-expanded] {
  height: 32px;
  min-height: 32px;
  margin-top: 8px;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--oas-color-text-secondary);
}
${scope} .nav > :first-child .item[aria-expanded] {
  margin-top: 0;
}
${scope} .item[aria-expanded]:hover {
  background: transparent;
  color: var(--oas-color-text-primary);
}
${scope} .item[aria-expanded] .chevron svg {
  width: 14px;
  height: 14px;
}
${scope} .item[aria-expanded] .chevron {
  color: var(--oas-color-text-disabled);
}
/* 激活后代：父分组不再整行铺色，只以文字/箭头主色指示 */
${scope} .item.child-selected {
  background: transparent;
  color: var(--oas-color-text-primary);
}
${scope} .item.child-selected:hover {
  background: transparent;
  color: var(--oas-color-text-primary);
}
${scope} .item[aria-expanded].child-selected .chevron {
  color: var(--oas-color-primary-text);
}
/* 当前页：主色浅调底 + 主色文字（hover 加深一档） */
${scope} .item.active {
  background: color-mix(in srgb, var(--oas-color-primary) 12%, transparent);
  color: var(--oas-color-primary-text);
  font-weight: 500;
}
${scope} .item.active:hover {
  background: color-mix(in srgb, var(--oas-color-primary) 18%, transparent);
  color: var(--oas-color-primary-text);
}
/* 子菜单：收掉组件默认深缩进，导引线移到内层容器（贴子项、不悬空） */
${scope} .submenu {
  margin-inline-start: 0;
  padding-inline-start: 0;
  border-inline-start: 0;
}
${scope} .submenu-inner {
  margin-inline-start: 10px;
  padding-inline-start: 10px;
  border-inline-start: 1px solid var(--oas-color-border);
  gap: 2px;
}
/* 无图标子项去掉空图标占位（缩进由导引线容器承担） */
${scope} .item.sub .icon:empty {
  display: none;
}
${scope} .item.sub {
  padding-inline-start: 10px;
}
/* 底部：内缩分隔线替代通栏线 */
${scope} .foot {
  padding: 0;
  margin: 10px 10px 2px;
  border-top: 1px solid var(--oas-color-border);
  background: transparent;
}
/* 折叠钮：紧凑居中幽灵图标钮（36×32，与折叠态同档；键盘焦点环只包住
   小钮，不再通栏得像输入框大框） */
${scope} [part='toggle'] {
  margin: 6px auto 8px;
  width: 36px;
  height: 32px;
  border-top: 0;
  border-radius: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 14px;
}
`

/** 折叠钮 hover / 焦点环（展开与折叠共用；两处注入都带上）。 */
const SIDEBAR_SKIN_TOGGLE_STATES = `
[part='toggle']:hover {
  background: var(--oas-color-bg-hover);
  color: var(--oas-color-text-primary);
}
[part='toggle']:focus-visible {
  outline: 2px solid var(--oas-color-primary);
  outline-offset: -2px;
}
`

/** 折叠 rail 皮肤规则（带折叠守卫；组件 shadow / flyout portal 宿主两处注入）。 */
const SIDEBAR_SKIN_COLLAPSED = `
/* 分组徽章：首字符徽章放大到 rail 图标档（圆角方形）。
   底色中性化（灰底灰环次级字）：组件缺省主色淡底会让普通分组与激活后代
   分组同样泛蓝，rail 下激活态失去辨识度 */
:host(:not([data-mobile])[collapsed]) .item-avatar {
  inline-size: 26px;
  block-size: 26px;
  border-radius: 8px;
  font-size: 12px;
  font-weight: 600;
  background: color-mix(in srgb, var(--oas-color-text-primary) 8%, var(--oas-color-bg-elevated));
  box-shadow: inset 0 0 0 1px var(--oas-color-border);
  color: var(--oas-color-text-secondary);
}
/* 激活后代的分组徽章：转主色底/环/字（rail 下子项隐身，激活态经父项保留） */
:host(:not([data-mobile])[collapsed]) .item.child-selected .item-avatar {
  background: color-mix(in srgb, var(--oas-color-primary) 14%, var(--oas-color-bg-elevated));
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--oas-color-primary) 55%, transparent);
  color: var(--oas-color-primary-text);
}
/* 折叠 rail 折叠钮：紧凑居中图标钮（36px 小钮，键盘焦点环只包住它，
   不再通栏得像输入框大框） */
:host(:not([data-mobile])[collapsed]) [part='toggle'] {
  margin: 6px auto 8px;
  width: 36px;
  height: 32px;
  border-top: 0;
  border-radius: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
}
/* flyout 子项：与展开态子项同档紧凑排版 */
:host(:not([data-mobile])[collapsed]) .flyout .item {
  height: auto;
  min-height: 34px;
  padding: 0 10px;
  border-radius: 8px;
  font-size: 13.5px;
  color: var(--oas-color-text-secondary);
  transition: background-color 0.15s, color 0.15s;
}
:host(:not([data-mobile])[collapsed]) .flyout .item:hover {
  background: var(--oas-color-bg-hover);
  color: var(--oas-color-text-primary);
}
:host(:not([data-mobile])[collapsed]) .flyout .item:focus-visible {
  outline: 2px solid var(--oas-color-primary);
  outline-offset: -2px;
}
/* flyout 当前页：主色浅调胶囊（与展开态 active 同档；放在 hover 规则之后，
   避免 flyout hover 背景盖掉激活态） */
:host(:not([data-mobile])[collapsed]) .flyout .item.active {
  background: color-mix(in srgb, var(--oas-color-primary) 12%, transparent);
  color: var(--oas-color-primary-text);
  font-weight: 500;
}
:host(:not([data-mobile])[collapsed]) .flyout .item.active:hover {
  background: color-mix(in srgb, var(--oas-color-primary) 18%, transparent);
  color: var(--oas-color-primary-text);
}
`

/** 组件 shadowRoot 注入版：桌面展开态 + 折叠 rail + 折叠钮状态。
 *  展开态作用域排除 data-mobile：移动端抽屉面板在 portal 宿主 shadow
 *  （由 SIDEBAR_SKIN_DRAWER 负责）；组件 shadow 里的展开规则若不排除
 *  data-mobile，其中 [part='toggle'] 的 display:flex 会盖掉组件
 *  :host([data-mobile]) [part='toggle'] 的 display:none，流内漏出「«」。 */
const SIDEBAR_SKIN =
  expandedSkinRules(':host(:not([collapsed]):not([data-mobile]))') +
  SIDEBAR_SKIN_TOGGLE_STATES +
  SIDEBAR_SKIN_COLLAPSED

/** 移动抽屉 portal 宿主注入版：无守卫展开态（宿主 shadow 内只有抽屉面板）。 */
const SIDEBAR_SKIN_DRAWER = expandedSkinRules('') + SIDEBAR_SKIN_TOGGLE_STATES

/** 幂等注入一份皮肤到指定 shadowRoot。
 * 组件的浮层 portal 宿主把组件样式表挂在 adoptedStyleSheets（Chromium 级联序
 * 在普通 <style> 元素之后，后注的 <style> 会被压住）——皮肤同样走 adopted 并
 * 追加到列表末尾保证生效；环境不支持时回退 <style> 元素（WeakSet + DOM 标记
 * 双保险幂等；portal 宿主关闭即销毁，WeakSet 引用随 GC 回收，重开自动重注）。 */
const skinInjectedRoots = new WeakSet<ShadowRoot>()

function injectSidebarSkin(root: ShadowRoot, css: string): void {
  if (skinInjectedRoots.has(root)) return
  skinInjectedRoots.add(root)
  const canAdopt =
    typeof CSSStyleSheet !== 'undefined' &&
    'replaceSync' in CSSStyleSheet.prototype &&
    'adoptedStyleSheets' in root
  if (canAdopt) {
    const sheet = new CSSStyleSheet()
    sheet.replaceSync(css)
    root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet]
    return
  }
  if (root.querySelector(`style[${SIDEBAR_SKIN_ATTR}]`) !== null) return
  const style = document.createElement('style')
  style.setAttribute(SIDEBAR_SKIN_ATTR, '')
  style.textContent = css
  root.appendChild(style)
}

/** 给侧栏组件 shadowRoot 注入站点皮肤（boot 时组件已完成首连渲染；极端时序
 * （升级晚于 boot）下 shadowRoot 未就绪，rAF 重试兜底）。 */
function bootSidebarSkin(): void {
  const sidebar = document.getElementById('docs-sidebar')
  if (!sidebar) return
  let tries = 0
  const injectHost = (): void => {
    const root = sidebar.shadowRoot
    if (root !== null) {
      injectSidebarSkin(root, SIDEBAR_SKIN)
      // boot 前抽屉已打开的边缘时序：宿主已存在则一并补注
      const drawerHost = document.querySelector('[data-oas-sidebar-drawer-portal]')
      if (drawerHost?.shadowRoot) injectSidebarSkin(drawerHost.shadowRoot, SIDEBAR_SKIN_DRAWER)
      return
    }
    if (tries++ < 30) requestAnimationFrame(injectHost)
  }
  injectHost()
}

/**
 * 移动端抽屉（≤768px）：顶栏汉堡钮（oas-menu-toggle）切换 oas-sidebar 的
 * `drawer-open` 属性（组件 ≤768px 自动转 fixed 抽屉 + 遮罩，Esc / 遮罩点击由
 * 组件自行移除该属性）。宿主职责：
 * - 汉堡钮点击 → toggleAttribute('drawer-open')
 * - `menu-open` 回写同步汉堡钮 aria-expanded：抽屉打开与组件自动关闭都经
 *   MutationObserver 观察同一属性，单一数据源不双写
 * - 侧栏选中导航 / SPA 换页前主动收起抽屉（换页后新内容不该被浮层盖住）
 * 侧栏宿主元素跨 SPA 换页常驻（路由只改 items / active 属性），观察一次即可。
 */
function bootMobileDrawer(): void {
  const sidebar = () => document.getElementById('docs-sidebar')
  const appbar = () => document.querySelector('.docs-topbar')

  const syncMenuOpen = (): void => {
    appbar()?.toggleAttribute('menu-open', sidebar()?.hasAttribute('drawer-open') ?? false)
    // 抽屉面板经 portal 渲染到 body 级宿主 shadow（组件样式随宿主注入，站点皮肤
    // 够不着）：开合边沿宿主已就位，补注一份无守卫展开态皮肤（幂等）
    const drawerHost = document.querySelector('[data-oas-sidebar-drawer-portal]')
    if (drawerHost?.shadowRoot) injectSidebarSkin(drawerHost.shadowRoot, SIDEBAR_SKIN_DRAWER)
  }
  const closeDrawer = (): void => {
    sidebar()?.removeAttribute('drawer-open')
    syncMenuOpen()
  }

  document.addEventListener('oas-menu-toggle', () => {
    const sb = sidebar()
    if (!sb) return
    sb.toggleAttribute('drawer-open')
    syncMenuOpen()
  })
  // 组件在 Esc / 遮罩点击 / 断点回桌面时自移除 drawer-open → 回写 menu-open
  const mo = new MutationObserver(syncMenuOpen)
  const sb = sidebar()
  if (sb) mo.observe(sb, { attributes: true, attributeFilter: ['drawer-open'] })
  // 侧栏条目点选导航后收起抽屉（选中值即当前路由的分支不动抽屉，仅导航分支收起）
  sidebar()?.addEventListener('oas-select', () => {
    if (sidebar()?.hasAttribute('drawer-open')) closeDrawer()
  })
  // SPA 换页（含程序化导航兜底）前收起抽屉
  document.addEventListener('oaspress:before-leave', closeDrawer)
}

/** 写剪贴板：优先 async clipboard，非安全上下文降级 execCommand。 */
async function copyText(text: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // 权限 / 非安全上下文 → 走降级
    }
  }
  try {
    const textarea = document.createElement('textarea')
    textarea.value = text
    textarea.setAttribute('readonly', '')
    textarea.style.position = 'fixed'
    textarea.style.opacity = '0'
    document.body.append(textarea)
    textarea.select()
    const ok = document.execCommand('copy')
    textarea.remove()
    return ok
  } catch {
    return false
  }
}

/** 复制按钮可见反馈：文案切换（复制 → 已复制 / 复制失败），1.6s 后还原。 */
const COPY_FEEDBACK_MS = 1600

async function copyCodeBlock(button: HTMLButtonElement): Promise<void> {
  const pending = Number(button.dataset.copyTimer ?? '')
  if (Number.isInteger(pending)) window.clearTimeout(pending)

  const strings = clientStrings()
  const code = button.closest('.docs-code-block')?.querySelector('pre code')
  const ok = await copyText(code?.textContent ?? '')
  button.textContent = ok ? strings.copied : strings.copyFailed
  button.classList.toggle('copied', ok)
  button.dataset.copyTimer = String(
    window.setTimeout(() => {
      button.textContent = strings.copy
      button.classList.remove('copied')
      delete button.dataset.copyTimer
    }, COPY_FEEDBACK_MS),
  )
}

/**
 * 代码块复制：document 级事件委托，SPA 换页后对新内容同样生效
 * （按钮是构建期写进静态 HTML 的原生 button，无组件升级时序问题）。
 */
function bootCodeCopy(): void {
  document.addEventListener('click', (event) => {
    const target = event.target
    if (!(target instanceof Element)) return
    const button = target.closest('.docs-code-copy')
    if (!(button instanceof HTMLButtonElement)) return
    void copyCodeBlock(button)
  })
}

function boot(): void {
  bootRouter()
  bootShellControls()
  bootSidebarNav()
  bootSidebarCollapsedRail()
  bootSidebarSkin()
  bootMobileDrawer()
  bootCodeCopy()
  bootSearch()
  bootNavDropdowns()
  bootDevContentHotReload()
}

/* ── 顶栏导航分组下拉（oas-dropdown） ───────────────────────────
 *
 * 布局期用 items JSON 渲染分组菜单（子项 kind=action：站内项带 href 渲染为
 * role=menuitem 的 <a>，外链项不带 href）。菜单项选中经组件 oas-select
 * （composed）冒泡到 document，在此统一处理导航：
 * - 站内（/ 开头）→ navigateTo 走 SPA（鼠标点击时原生 <a> 的 click 已被路由
 *   捕获拦截为 SPA，两路汇合同一目标，竞态守卫保证只换一次内容）；
 * - 外链（http/https）→ window.open 新窗口（键盘 Enter 也能触发；外链项不带
 *   href 正是为了避免「锚点默认行为 + 此处再开一次」的双开标签）。
 * aria-current 同步：顶栏子节点被 SPA 换页整体替换后，重扫各分组的 items，
 * 当前页在组内则给触发器标注 aria-current="page"，并把面板内匹配路由的菜单
 * <a> 一并标注（面板在组件 shadow / portal 宿主 shadow 中，open shadow 可查）。
 */

/** 读取单个分组下拉的菜单项清单（items JSON）。 */
function navDropdownItems(dropdown: Element): Array<{ link: string; external: boolean }> {
  let parsed: unknown
  try {
    parsed = JSON.parse(dropdown.getAttribute('items') ?? '[]')
  } catch {
    return []
  }
  if (!Array.isArray(parsed)) return []
  const out: Array<{ link: string; external: boolean }> = []
  for (const entry of parsed) {
    if (entry === null || typeof entry !== 'object') continue
    const record = entry as { value?: unknown }
    if (typeof record.value !== 'string' || record.value === '') continue
    out.push({ link: record.value, external: /^https?:/i.test(record.value) })
  }
  return out
}

/**
 * 收集下拉面板里的菜单链接锚点：菜单项 <a> 渲染在内层 oas-menu 的 shadow 里
 * （querySelectorAll 不跨 shadow 边界），需要逐层进入 oas-menu 的 shadowRoot。
 * root 可以是 oas-dropdown 的 shadow（未 portal）或 portal 宿主的 shadow（展开后
 * 整个面板迁移到 [data-oas-dropdown-portal] 宿主）。
 */
function menuAnchorsIn(root: ParentNode): HTMLAnchorElement[] {
  const out: HTMLAnchorElement[] = []
  for (const menu of root.querySelectorAll('oas-menu')) {
    if (menu.shadowRoot !== null) {
      out.push(...menu.shadowRoot.querySelectorAll<HTMLAnchorElement>('a.item[href]'))
    }
  }
  return out
}

/**
 * 键盘 / 程序化打开下拉时，焦点落在 oas-menu 的面板 ul（part=menu）上，UA 默认
 * outline 按 focus-visible 启发式画成直角黑框（rgb(16,16,16)），与圆角面板不协调。
 * 面板在 portal 宿主 shadow 内，外链样式够不着，这里内联接管焦点环：
 * focus/blur 时按 :focus-visible 启发式门控写主色圆角环（键盘开 → 有环；
 * 鼠标点开 → 面板虽被组件移入焦点但非 focus-visible → 无环，视觉保持原样）。
 * 颜色走主题 token，经 portal 宿主变量转发随明暗切换；只作用于导航分组下拉
 * 内的菜单，不碰搜索弹层与侧栏菜单。
 */
function armMenuFocusRing(root: ParentNode): void {
  for (const menu of root.querySelectorAll('oas-menu')) {
    const part = menu.shadowRoot?.querySelector<HTMLElement>('[part="menu"]')
    if (!part || part.dataset.docsFocusRing === '1') continue
    part.dataset.docsFocusRing = '1'
    const syncRing = (): void => {
      // focus-visible 启发式在焦点落地时已按最近输入模态定好，事件内同步判定即可
      const visible = part.matches(':focus-visible')
      part.style.outline = visible ? '2px solid var(--oas-color-primary)' : ''
      part.style.outlineOffset = visible ? '2px' : ''
      part.style.borderRadius = visible ? 'var(--oas-radius-md, 8px)' : ''
    }
    part.addEventListener('focus', syncRing)
    part.addEventListener('blur', syncRing)
    syncRing()
  }
}

/** 把面板内与当前路由一致的菜单链接标注 aria-current="page"（展开后尽力同步）。 */
function syncDropdownPanelCurrent(dropdown: Element): void {
  const links = navDropdownItems(dropdown)
  const current = location.pathname + location.search
  const roots: Array<ParentNode> = []
  if (dropdown.shadowRoot !== null) roots.push(dropdown.shadowRoot)
  // portal 宿主按 owner 归属匹配（多个下拉各有宿主，避免互相覆盖 aria-current）
  for (const host of document.querySelectorAll('[data-oas-dropdown-portal]')) {
    const owner = (host as unknown as { __overlayPortalOwner?: Element }).__overlayPortalOwner
    if (owner !== dropdown || host.shadowRoot === null) continue
    roots.push(host.shadowRoot)
  }
  for (const root of roots) {
    armMenuFocusRing(root)
    for (const anchor of menuAnchorsIn(root)) {
      const target = anchor.pathname + anchor.search
      const isExternal = /^https?:/i.test(anchor.getAttribute('href') ?? '')
      if (!isExternal && target === current) anchor.setAttribute('aria-current', 'page')
      else anchor.removeAttribute('aria-current')
    }
  }
  if (links.length === 0) return
}

/** 顶栏导航 aria-current 同步：触发器按组内是否含当前页标注，面板内链接尽力同步。 */
function syncNavCurrent(): void {
  const current = location.pathname + location.search
  for (const dropdown of document.querySelectorAll('oas-dropdown.docs-nav-dropdown')) {
    const links = navDropdownItems(dropdown)
    const trigger = dropdown.querySelector('button')
    if (trigger !== null) {
      if (links.some((item) => item.link === current)) trigger.setAttribute('aria-current', 'page')
      else trigger.removeAttribute('aria-current')
    }
    syncDropdownPanelCurrent(dropdown)
  }
}

/** 启动导航分组交互（幂等，document 级事件委托——SPA 换页替换宿主元素后依旧生效）。 */
function bootNavDropdowns(): void {
  document.addEventListener('oas-select', (event) => {
    const target = event.target
    if (!(target instanceof Element) || !target.matches('oas-dropdown.docs-nav-dropdown')) return
    const detail = (event as CustomEvent<{ value?: unknown }>).detail
    const link = typeof detail?.value === 'string' ? detail.value : ''
    if (link === '') return
    if (link.startsWith('/')) {
      navigateTo(link)
    } else if (/^https?:/i.test(link)) {
      window.open(link, '_blank', 'noopener,noreferrer')
    }
  })
  // 面板展开后（菜单迁移到 portal 宿主）重放 aria-current；触发器状态随换页同步
  document.addEventListener('oas-open-change', (event) => {
    const target = event.target
    if (!(target instanceof Element) || !target.matches('oas-dropdown.docs-nav-dropdown')) return
    const detail = (event as CustomEvent<{ open?: boolean }>).detail
    if (detail?.open) window.setTimeout(() => syncDropdownPanelCurrent(target), 50)
  })
  // SPA 换页（含语言切换）整体替换顶栏子节点 → 重扫触发器与面板
  const topbar = document.querySelector('.docs-topbar')
  if (topbar !== null) {
    new MutationObserver(() => syncNavCurrent()).observe(topbar, { childList: true })
  }
  syncNavCurrent()
}

/* ── dev 内容热更新（仅 dev 生效；构建产物中 import.meta.hot 被 Vite 静态
 *    替换为 undefined，整块代码消除，无产物副作用） ────────────────── */
function bootDevContentHotReload(): void {
  if (import.meta.hot === undefined) return
  import.meta.hot.on('oaspress:content-changed', () => {
    refreshCurrentPageAsync()
    // 索引随内容变更在 dev 侧重建：丢弃当前实例，下次检索拉新索引
    resetSearchIndex()
  })
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot)
} else {
  boot()
}
