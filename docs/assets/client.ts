/**
 * 站点客户端入口：注册 oas-ui 组件、载入主题 token 与站点样式，
 * 接上壳层交互（主题切换、语言切换、侧栏导航）与客户端路由（SPA 式换页）。
 * 零框架，仅原生自定义元素。
 */

// 按需子路径引入：只注册本站点用到的组件，避免全量入口打进整包
import '@oas-ui/icons/register'
import '@oas-ui/ui/basic/button'
import '@oas-ui/ui/feedback/alert'
import '@oas-ui/ui/feedback/drawer'
import '@oas-ui/ui/navigation/tabs'
import '@oas-ui/ui/navigation/app-bar'
import '@oas-ui/ui/navigation/anchor'
import '@oas-ui/ui/navigation/breadcrumb'
import '@oas-ui/ui/navigation/back-top'
import '@oas-ui/ui/navigation/command'
import '@oas-ui/ui/navigation/dropdown'
import '@oas-ui/ui/navigation/menu'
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

/* ── 侧栏导航（oas-menu 原生驱动） ─────────────────────────
 *
 * 桌面 #docs-nav-menu（inline 内嵌树）与抽屉内 .docs-nav-menu 共用一套接线：
 * - 叶子项渲染真实 <a>（带 href）：鼠标点击由 router 的捕获监听拦截做 SPA；
 *   键盘 Enter 不产生原生锚点点击 → oas-select 兜底导航。捕获期标记区分
 *   两条路径（本监听先于路由注册，capture 序 = 注册序），避免双导航。
 * - oas-expand-change 回写 expanded 属性：属性始终反映最新展开集合，router
 *   换页可直接读写（同值写回无 attribute 变更；不同值触发组件 syncExpandedAttr
 *   幂等同步，无回路）；桌面菜单的展开集合变化同时重刷底部总开关文案。
 * - 底部按钮：分组总开关（全收起 ↔ 全展开，见下方专段），不持久化偏好。
 */

/** 捕获期标记：最近一次 click 是否落在侧栏菜单的锚点上（已由路由接管或原生新窗口）。 */
let navAnchorClick = false

/** 事件路径是否命中侧栏菜单内的锚点（菜单项 <a> 在组件 shadow 内，沿 composedPath 找）。 */
function anchorInNavMenu(event: Event): boolean {
  let inside = false
  let anchor: HTMLAnchorElement | null = null
  for (const node of event.composedPath()) {
    if (!(node instanceof Element)) continue
    if (node.closest('.docs-nav-menu') !== null) inside = true
    if (anchor === null) {
      const found = node.closest('a[href]')
      if (found instanceof HTMLAnchorElement) anchor = found
    }
  }
  return inside && anchor !== null
}

/**
 * 捕获期点击标记（必须先于 bootRouter 注册——同为 document 捕获监听，
 * 触发序 = 注册序；路由的 preventDefault 不得影响本标记判定）。
 * 修饰键 / 中键点击的锚点走原生新窗口，同样置位以抑制 oas-select 兜底导航。
 * click 任务结束（微任务）即复位：分组点击等不派发 oas-select 的路径不留
 * 滞留标记，紧随其后的键盘 Enter 选中不被误抑制。
 */
function armNavAnchorTracker(): void {
  document.addEventListener(
    'click',
    (event) => {
      navAnchorClick = !event.defaultPrevented && anchorInNavMenu(event)
      queueMicrotask(() => {
        navAnchorClick = false
      })
    },
    true,
  )
}

/** 侧栏菜单导航分发：锚点未接管的路径（键盘 Enter / 程序化选中）在此兜底。 */
function bootNavMenus(): void {
  document.addEventListener('oas-select', (event) => {
    const target = event.target
    if (!(target instanceof Element) || !target.matches('.docs-nav-menu')) return
    const byAnchor = navAnchorClick
    navAnchorClick = false
    if (byAnchor) return
    const detail = (event as CustomEvent<{ value?: unknown }>).detail
    const link = typeof detail?.value === 'string' ? detail.value : ''
    if (link === '') return
    if (link.startsWith('/')) {
      navigateTo(link)
    } else if (/^https?:/i.test(link)) {
      window.open(link, '_blank', 'noopener,noreferrer')
    }
  })
  // 展开集合回写（桌面菜单与抽屉菜单各自维护自己的属性）；桌面菜单回写后
  // 重刷底部总开关文案（抽屉菜单不驱动桌面按钮）
  document.addEventListener('oas-expand-change', (event) => {
    const target = event.target
    if (!(target instanceof Element) || !target.matches('.docs-nav-menu')) return
    const detail = (event as CustomEvent<{ expanded?: unknown }>).detail
    if (!Array.isArray(detail?.expanded)) return
    const expanded = (detail.expanded as unknown[]).filter((v): v is string => typeof v === 'string')
    target.setAttribute('expanded', JSON.stringify(expanded))
    if (target.id === 'docs-nav-menu') {
      const button = document.getElementById('docs-sidebar-collapse')
      if (button !== null) syncCollapseButton(button, target)
    }
  })
}

/* ── 桌面侧栏底部总开关（收起全部分组 ↔ 展开全部分组） ─────────
 *
 * 桌面侧栏恒为 inline 全宽文字树（永不设 collapsed / 不切 mode）：分组原地
 * 展开/收起，叶子 <a href> 由 router 接管 SPA。底部按钮是分组总开关：
 * - 全部分组已展开 → 点击写 expanded='[]'（全部收起），文案「收起分组」；
 * - 有分组未展开 → 点击写 expanded=<全部分组 key>（全部展开），文案「展开分组」。
 * 文案即可见文字（不写 aria-label，避免可访问名与可见文本不一致）；i18n 文案
 * 经 layout 注入的 data-label-* 属性随换页同步。不持久化任何偏好（历史
 * localStorage 键在启动时顺手清除）。
 */

/** 读取 expanded 属性里的 JSON 字符串数组（容错，非法 JSON 返回空数组）。 */
function readExpandedAttr(raw: string | null | undefined): string[] {
  try {
    const parsed: unknown = JSON.parse(raw ?? '[]')
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : []
  } catch {
    return []
  }
}

/** items JSON 顶层分组父项 key（有非空 children 的 item.value，形如 __g_0）。 */
function allGroupKeys(menu: Element): string[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(menu.getAttribute('items') ?? '[]')
  } catch {
    return []
  }
  if (!Array.isArray(parsed)) return []
  const keys: string[] = []
  for (const entry of parsed) {
    if (entry === null || typeof entry !== 'object') continue
    const group = entry as { value?: unknown; children?: unknown }
    if (typeof group.value !== 'string' || !Array.isArray(group.children) || group.children.length === 0) continue
    keys.push(group.value)
  }
  return keys
}

/** 分组是否已全部展开（无分组时视为未全开 → 按钮显示「展开分组」）。 */
function allGroupsExpanded(menu: Element): boolean {
  const all = allGroupKeys(menu)
  if (all.length === 0) return false
  const current = readExpandedAttr(menu.getAttribute('expanded'))
  return all.every((key) => current.includes(key))
}

/** 按钮可见文案与状态同步：文案 = data-label-*（layout 注入，随语言切换同步）。 */
function syncCollapseButton(button: HTMLElement, menu: Element): void {
  button.textContent = allGroupsExpanded(menu)
    ? button.getAttribute('data-label-collapse') ?? 'Collapse groups'
    : button.getAttribute('data-label-expand') ?? 'Expand groups'
}

/** 总开关点击：全开 → 收起全部（expanded='[]'）；否则 → 展开全部。 */
function toggleAllGroups(button: HTMLElement): void {
  const menu = document.getElementById('docs-nav-menu')
  if (menu === null) return
  const all = allGroupKeys(menu)
  if (all.length === 0) return
  menu.setAttribute('expanded', JSON.stringify(allGroupsExpanded(menu) ? [] : all))
  syncCollapseButton(button, menu)
}

function bootSidebarCollapse(): void {
  const button = document.getElementById('docs-sidebar-collapse')
  const menu = document.getElementById('docs-nav-menu')
  if (button === null || menu === null) return
  // 宽度折叠旧方向的历史键不再使用，启动即清（存储不可用时静默忽略）
  try {
    localStorage.removeItem('oaspress:sidebar-collapsed')
  } catch {
    // 忽略
  }
  button.setAttribute('aria-controls', 'docs-nav-menu')
  button.addEventListener('click', () => toggleAllGroups(button))
  syncCollapseButton(button, menu)
  // 语言切换 / 换页同步 i18n 文案后（router 拷贝 data-label-*），按当前展开集合重刷文案
  document.addEventListener('oaspress:after-swap', () => {
    const current = document.getElementById('docs-nav-menu')
    if (current !== null) syncCollapseButton(button, current)
  })
}

/* ── 移动端抽屉（≤768px） ─────────────────────────────────
 *
 * 桌面侧栏列整体隐藏（site.css），导航由 body 末尾的 oas-drawer 单例承担：
 * - 顶栏汉堡钮（oas-menu-toggle）开合 visible 属性；
 * - 抽屉 visible 属性变化（组件内 Esc / 遮罩 / ✕ 关闭自动移除）→ 回写顶栏
 *   menu-open（单一数据源：开与关都经 MutationObserver 观察同一属性）；
 * - SPA 换页前（router 派发 oaspress:before-leave）收起抽屉。
 * 抽屉是 body 级单例（SPA 换页不替换），观察一次即可。
 */
function bootMobileDrawer(): void {
  const drawer = () => document.getElementById('docs-nav-drawer')
  const appbar = () => document.querySelector('.docs-topbar')

  const syncMenuOpen = (): void => {
    appbar()?.toggleAttribute('menu-open', drawer()?.hasAttribute('visible') ?? false)
  }
  const closeDrawer = (): void => {
    drawer()?.removeAttribute('visible')
  }

  document.addEventListener('oas-menu-toggle', () => {
    const d = drawer()
    if (d === null) return
    if (d.hasAttribute('visible')) d.removeAttribute('visible')
    else d.setAttribute('visible', '')
  })
  // 组件在 Esc / 遮罩点击 / ✕ 自移除 visible → 回写顶栏 menu-open
  const d = drawer()
  if (d !== null) {
    new MutationObserver(syncMenuOpen).observe(d, { attributes: true, attributeFilter: ['visible'] })
  }
  // SPA 换页前收起抽屉（换页后新内容不被浮层盖住）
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
  // 捕获期锚点标记先于路由注册（capture 序 = 注册序）
  armNavAnchorTracker()
  bootRouter()
  bootShellControls()
  bootNavMenus()
  bootSidebarCollapse()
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
